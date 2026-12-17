import { describe, expect, it } from 'vitest'
import {
  MIN,
  chargeMinutes,
  counterProposal,
  evaluate,
  launchAt,
  orderUnits,
  parisParts,
  prepMinutes,
  recompute,
  slotCapacity,
  slotStart,
} from './engine.js'

// 12 h 00 à Paris le mardi 12 janvier 2027 (UTC+1).
const noon = Date.parse('2027-01-12T11:00:00Z')
const at = (h, m) => noon + ((h - 12) * 60 + m) * MIN

const menu = [
  { id: 'burger', prepMin: 9, units: 2 },
  { id: 'frites', prepMin: 6, units: 1 },
  { id: 'boisson', prepMin: 0, units: 0 },
]

const restaurant = {
  menu,
  settings: { marginMin: 2, defaultCapacity: 30, onsiteReservePct: 15 },
  openingHours: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], fromMin: 11 * 60, toMin: 14 * 60 + 30 }],
  capacityRules: [],
  closedSlots: [],
}

describe('heure de lancement (exemples du cahier des charges)', () => {
  const base = { prepMin: 9, chargeMin: 2, marginMin: 2, nowMs: at(12, 10) }

  it('sans géolocalisation, arrivée annoncée 12 h 30 → lancement 12 h 17', () => {
    expect(launchAt({ ...base, nowMs: at(12, 0), etaMs: at(12, 30) })).toBe(at(12, 17))
  })

  it('géolocalisation, client à 25 min à 12 h 10 → lancement 12 h 22', () => {
    expect(launchAt({ ...base, etaMs: at(12, 35) })).toBe(at(12, 22))
  })

  it('géolocalisation, client à 12 min à 12 h 10 → lancement immédiat', () => {
    expect(launchAt({ ...base, etaMs: at(12, 22) })).toBe(at(12, 10))
  })
})

describe('préparation, poids et charge', () => {
  const lines = [
    { itemId: 'burger', qty: 2 },
    { itemId: 'frites', qty: 1 },
    { itemId: 'boisson', qty: 2 },
  ]
  it('prend le plat le plus long (préparation en parallèle)', () => {
    expect(prepMinutes(lines, menu)).toBe(9)
  })
  it('additionne les unités', () => {
    expect(orderUnits(lines, menu)).toBe(5)
  })
  it('ajoute 1 min par tranche de 3 commandes en préparation', () => {
    expect(chargeMinutes(2)).toBe(0)
    expect(chargeMinutes(6)).toBe(2)
  })
})

describe('capacité par créneau', () => {
  it('garde 15 % pour le comptoir', () => {
    expect(slotCapacity(restaurant, slotStart(at(12, 0)))).toBe(25)
  })
  it('un créneau fermé en urgence a une capacité nulle', () => {
    const r = { ...restaurant, closedSlots: [slotStart(at(12, 15))] }
    expect(slotCapacity(r, slotStart(at(12, 15)))).toBe(0)
  })
  it('impute la commande au créneau de lancement', () => {
    const ev = evaluate({
      restaurant,
      orders: [],
      lines: [{ itemId: 'burger', qty: 1 }],
      readyMs: at(12, 30),
      nowMs: at(12, 0),
    })
    expect(ev.ok).toBe(true)
    expect(ev.slot).toBe(slotStart(at(12, 19)))
  })
})

describe('contre-proposition', () => {
  const lines = [{ itemId: 'burger', qty: 5 }] // 10 unités
  const full = (launchMs, id) => ({ id, status: 'scheduled', launchAt: launchMs, units: 20 })

  it('refuse un créneau plein et propose le premier libre avant et après', () => {
    const orders = [full(at(12, 19), 'a')]
    const ev = evaluate({ restaurant, orders, lines, readyMs: at(12, 30), nowMs: at(11, 0) })
    expect(ev.ok).toBe(false)
    expect(ev.reason).toBe('full')
    const cp = counterProposal({ restaurant, orders, lines, readyMs: at(12, 30), nowMs: at(11, 0) })
    expect(cp.before).toBe(at(12, 15))
    expect(cp.after).toBe(at(12, 45))
  })

  it("n'affiche rien hors des horaires d'ouverture", () => {
    const ev = evaluate({ restaurant, orders: [], lines, readyMs: at(16, 0), nowMs: at(11, 0) })
    expect(ev.reason).toBe('closed')
  })
})

describe('recalcul', () => {
  const order = { id: 'o', status: 'scheduled', readyMs: at(12, 30), prepMin: 9, launchAt: at(12, 19) }
  it("passe « à lancer » à l'heure de lancement", () => {
    expect(recompute(order, restaurant, [], at(12, 19)).status).toBe('to_launch')
  })
  it("suit l'heure d'arrivée annoncée par le client", () => {
    const later = recompute({ ...order, etaMs: at(12, 40) }, restaurant, [], at(12, 0))
    expect(later.launchAt).toBe(at(12, 29))
    expect(later.status).toBe('scheduled')
  })
  it("ne recalcule jamais une commande lancée", () => {
    const launched = { ...order, status: 'preparing', etaMs: at(13, 0) }
    expect(recompute(launched, restaurant, [], at(12, 0))).toBe(launched)
  })
})

describe('fuseau Europe/Paris', () => {
  it("lit l'heure locale en hiver et en été", () => {
    expect(parisParts(Date.parse('2027-01-12T11:00:00Z')).minutes).toBe(12 * 60)
    expect(parisParts(Date.parse('2027-07-12T10:00:00Z')).minutes).toBe(12 * 60)
  })
})
