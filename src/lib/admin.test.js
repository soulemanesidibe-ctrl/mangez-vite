import { describe, expect, it } from 'vitest'
import {
  DAY, codeState, effectiveStatus, filterRows, generateCode, isValidCode, monthlyRecurring, redeem,
  healthSignals, statusCounts, todoQueue, validateCodeDraft,
} from './admin.js'

const NOW = Date.UTC(2026, 11, 17, 12)
const trialCode = { kind: 'trial', trialDays: 30, active: true, redeemedCount: 0, maxRedemptions: 2 }
const discountCode = { kind: 'discount', discountPct: 50, discountMonths: 3, active: true, redeemedCount: 0 }

describe('statut effectif', () => {
  it('un essai dépassé devient « essai terminé »', () => {
    expect(effectiveStatus({ status: 'trial', trialEndsAt: NOW - 1 }, NOW)).toBe('trial_expired')
    expect(effectiveStatus({ status: 'trial', trialEndsAt: NOW + DAY }, NOW)).toBe('trial')
    expect(effectiveStatus({ status: 'active', trialEndsAt: NOW - DAY }, NOW)).toBe('active')
  })
})

describe('codes', () => {
  it('génère un code valide, sans caractère ambigu', () => {
    for (let i = 0; i < 50; i++) {
      const c = generateCode('pilote 2027')
      expect(isValidCode(c)).toBe(true)
      expect(c).toMatch(/^PILOTE2027-[^01OIL]{6}$/)
    }
  })
  it('valide le brouillon selon le type', () => {
    expect(validateCodeDraft({ code: 'OK-CODE', kind: 'trial', trialDays: 30 })).toEqual({})
    expect(Object.keys(validateCodeDraft({ code: 'a!', kind: 'discount', discountPct: 0, discountMonths: 40 }))).toEqual([
      'code', 'discountPct', 'discountMonths',
    ])
  })
  it('état : désactivé, expiré, épuisé, utilisable', () => {
    expect(codeState({ ...trialCode, active: false }, NOW)).toBe('disabled')
    expect(codeState({ ...trialCode, expiresAt: NOW - 1 }, NOW)).toBe('expired')
    expect(codeState({ ...trialCode, redeemedCount: 2 }, NOW)).toBe('exhausted')
    expect(codeState(trialCode, NOW)).toBe('usable')
  })
})

describe('application d’un code', () => {
  const trialSub = { status: 'trial', trialEndsAt: NOW + 10 * DAY }

  it('un code d’essai prolonge l’essai à partir de sa fin', () => {
    const r = redeem({ subscription: trialSub, code: trialCode, now: NOW })
    expect(r.ok).toBe(true)
    expect(r.subscription.trialEndsAt).toBe(NOW + 40 * DAY)
  })
  it('un essai déjà terminé repart d’aujourd’hui', () => {
    const r = redeem({ subscription: { status: 'trial', trialEndsAt: NOW - 5 * DAY }, code: trialCode, now: NOW })
    expect(r.subscription.trialEndsAt).toBe(NOW + 30 * DAY)
  })
  it('refuse un code d’essai hors essai, un code épuisé, expiré ou déjà utilisé', () => {
    expect(redeem({ subscription: { status: 'active' }, code: trialCode, now: NOW }).reason).toBe('not_in_trial')
    expect(redeem({ subscription: trialSub, code: { ...trialCode, redeemedCount: 2 }, now: NOW }).reason).toBe('exhausted')
    expect(redeem({ subscription: trialSub, code: { ...trialCode, expiresAt: NOW - 1 }, now: NOW }).reason).toBe('expired')
    expect(redeem({ subscription: trialSub, code: trialCode, alreadyUsed: true, now: NOW }).reason).toBe('already_used')
    expect(redeem({ subscription: trialSub, code: null, now: NOW }).reason).toBe('unknown')
  })
  it('une remise s’applique pendant N mois, jamais à un restaurant suspendu', () => {
    const r = redeem({ subscription: { status: 'active' }, code: discountCode, now: NOW })
    expect(r.subscription.discountPct).toBe(50)
    expect(new Date(r.subscription.discountUntil).getUTCMonth()).toBe(2)
    expect(redeem({ subscription: { status: 'suspended' }, code: discountCode, now: NOW }).reason).toBe('not_active')
  })
})

describe('tableau de bord', () => {
  const rows = [
    { name: 'Chez Démo', slug: 'chez-demo', status: 'active', monthlyPriceCents: 4900, discountPct: 50, discountUntil: NOW + DAY, codes: ['REMISE-50'] },
    { name: 'Le Zinc', slug: 'le-zinc', status: 'active', monthlyPriceCents: 9900 },
    { name: 'Pho 13', slug: 'pho-13', status: 'trial', trialEndsAt: NOW - DAY },
    { name: 'Bao', slug: 'bao', status: 'suspended' },
  ]
  it('compte par statut effectif', () => {
    expect(statusCounts(rows, NOW)).toEqual({ all: 4, active: 2, trial_expired: 1, suspended: 1 })
  })
  it('filtre par statut et par recherche (nom, code utilisé)', () => {
    expect(filterRows(rows, { status: 'trial_expired' }, NOW).map((r) => r.slug)).toEqual(['pho-13'])
    expect(filterRows(rows, { query: 'remise' }, NOW).map((r) => r.slug)).toEqual(['chez-demo'])
  })
  it('revenu mensuel : payants seulement, remise en cours déduite', () => {
    expect(monthlyRecurring(rows, NOW)).toBe(2450 + 9900)
  })
})

describe('tour de contrôle', () => {
  it('impayé : relance, puis décision après le délai de grâce', () => {
    const s1 = healthSignals({ status: 'past_due', pastDueSince: NOW - 3 * DAY, menuReady: 4 }, NOW)
    expect(s1.map((s) => s.code)).toEqual(['past_due'])
    const s2 = healthSignals({ status: 'past_due', pastDueSince: NOW - 20 * DAY, menuReady: 4 }, NOW)
    expect(s2.map((s) => s.code)).toEqual(['grace_over'])
  })
  it('fin d’essai proche : urgent si aucune commande, à surveiller sinon', () => {
    expect(healthSignals({ status: 'trial', trialEndsAt: NOW + 3 * DAY, menuReady: 3 }, NOW)[0].code).toBe('trial_ending_idle')
    expect(healthSignals({ status: 'trial', trialEndsAt: NOW + 3 * DAY, menuReady: 3, orders30d: 12, lastOrderAt: NOW }, NOW)[0].code).toBe('trial_ending')
  })
  it('client payant inactif ou en baisse, carte vide', () => {
    const codes = healthSignals({ status: 'active', menuReady: 0, orders30d: 4, ordersPrev30d: 40, lastOrderAt: NOW - 9 * DAY }, NOW).map((s) => s.code)
    expect(codes).toEqual(['no_menu', 'idle', 'drop'])
  })
  it('rien à signaler pour un client sain ou résilié', () => {
    expect(healthSignals({ status: 'active', menuReady: 8, orders30d: 120, ordersPrev30d: 100, lastOrderAt: NOW }, NOW)).toEqual([])
    expect(healthSignals({ status: 'cancelled' }, NOW)).toEqual([])
  })
  it('les urgences passent en tête', () => {
    const q = todoQueue([
      { slug: 'a', status: 'active', menuReady: 0 },
      { slug: 'b', status: 'past_due', pastDueSince: NOW, menuReady: 2 },
      { slug: 'c', status: 'active', menuReady: 5, orders30d: 50, lastOrderAt: NOW },
    ], NOW)
    expect(q.map((x) => x.row.slug)).toEqual(['b', 'a'])
  })
})
