const everyDay = [0, 1, 2, 3, 4, 5, 6]

export function demoRestaurant() {
  return {
    id: 'demo',
    slug: 'chez-demo',
    name: 'Chez Démo',
    address: '12 rue de la Paix, 75002 Paris',
    settings: { marginMin: 2, chargePerOrders: 3, defaultCapacity: 30, onsiteReservePct: 15, searchWindowMin: 60 },
    // Démo : ouvert toute la journée pour pouvoir tester à toute heure.
    openingHours: [{ weekdays: everyDay, fromMin: 0, toMin: 23 * 60 + 59 }],
    capacityRules: [],
    closedSlots: [],
    cashRegister: 'manual',
    menu: [
      { id: 'burger', name: 'Burger maison', category: 'Plats', priceCents: 1350, prepMin: 9, units: 2, allergens: ['gluten', 'lait', 'oeufs', 'moutarde', 'sesame'], meatOrigin: 'Bœuf né, élevé et abattu en France', available: true },
      { id: 'veggie', name: 'Burger végétarien', category: 'Plats', priceCents: 1250, prepMin: 8, units: 2, allergens: ['gluten', 'lait', 'soja', 'sesame'], meatOrigin: '', available: true },
      { id: 'salade', name: 'Salade César', category: 'Plats', priceCents: 1100, prepMin: 5, units: 1, allergens: ['gluten', 'lait', 'oeufs', 'poissons', 'moutarde'], meatOrigin: 'Poulet né, élevé et abattu en France', available: true },
      { id: 'frites', name: 'Frites fraîches', category: 'Accompagnements', priceCents: 400, prepMin: 6, units: 1, allergens: [], meatOrigin: '', available: true },
      { id: 'cookie', name: 'Cookie chocolat', category: 'Desserts', priceCents: 350, prepMin: 0, units: 0, allergens: ['gluten', 'lait', 'oeufs', 'fruits_coque'], meatOrigin: '', available: true },
      { id: 'limonade', name: 'Limonade artisanale', category: 'Boissons', priceCents: 350, prepMin: 0, units: 0, allergens: [], meatOrigin: '', available: true },
    ],
  }
}

const DAY = 24 * 3600e3

// Entreprises voisines fictives pour la démonstration.
export function demoCompanies(restaurantId) {
  return [
    { id: 'co-atelier', restaurantId, name: 'Atelier Opéra (fictif)', code: 'OPERA10', discountPct: 10, active: true, createdAt: Date.now() - 30 * DAY },
    { id: 'co-cabinet', restaurantId, name: 'Cabinet Paix & Associés (fictif)', code: 'PAIX-15', discountPct: 15, active: true, createdAt: Date.now() - 12 * DAY },
  ]
}

// Clients fidèles fictifs : de quoi voir la tour de contrôle vivre dès l'ouverture de la démo.
export function demoCards(restaurantId) {
  const now = Date.now()
  const card = (firstName, visits, stamps, lastDaysAgo, createdDaysAgo, reminderOptIn = false) => ({
    id: `card-${firstName.toLowerCase()}`,
    token: crypto.randomUUID(),
    restaurantId,
    firstName,
    email: reminderOptIn ? `${firstName.toLowerCase()}@exemple.test` : null,
    reminderOptIn,
    stamps,
    stampsExpireAt: now - lastDaysAgo * DAY + 180 * DAY,
    visits,
    rewardsUsed: Math.floor((visits - stamps) / 6),
    lastVisitAt: now - lastDaysAgo * DAY,
    createdAt: now - createdDaysAgo * DAY,
  })
  return [
    card('Inès', 14, 2, 1, 60, true),
    card('Karim', 9, 3, 2, 45, true),
    card('Léa', 6, 6, 3, 40),
    card('Thomas', 5, 5, 16, 70, true),
    card('Aïcha', 2, 2, 4, 5),
    card('Hugo', 1, 1, 0, 0),
  ]
}
