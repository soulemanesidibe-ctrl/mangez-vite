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
