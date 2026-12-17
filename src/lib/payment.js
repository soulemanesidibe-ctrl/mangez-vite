// Titres-restaurant : 25 € maximum par jour et par salarié (art. R3262-10 du code du travail).
export const MEAL_VOUCHER_DAILY_CAP_CENTS = 2500

// Montant saisi par le client (« 12,50 ») → part titre-restaurant en centimes, plafonnée.
export function mealVoucherCents(input, totalCents) {
  const euros = parseFloat(String(input ?? '').trim().replace(',', '.'))
  if (!Number.isFinite(euros) || euros <= 0) return 0
  return Math.min(MEAL_VOUCHER_DAILY_CAP_CENTS, totalCents, Math.round(euros * 100))
}
