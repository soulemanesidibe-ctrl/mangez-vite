import { describe, expect, it } from 'vitest'
import { mealVoucherCents } from './payment.js'

describe('mealVoucherCents', () => {
  it('lit la virgule française', () => expect(mealVoucherCents('12,50', 3000)).toBe(1250))
  it('plafonne à 25 € par jour', () => expect(mealVoucherCents('40', 6000)).toBe(2500))
  it('ne dépasse jamais le total de la commande', () => expect(mealVoucherCents('25', 1800)).toBe(1800))
  it('ignore une saisie vide ou négative', () => {
    expect(mealVoucherCents('', 1800)).toBe(0)
    expect(mealVoucherCents('-3', 1800)).toBe(0)
    expect(mealVoucherCents('abc', 1800)).toBe(0)
  })
  it('arrondit au centime', () => expect(mealVoucherCents('10.005', 3000)).toBe(1001))
})
