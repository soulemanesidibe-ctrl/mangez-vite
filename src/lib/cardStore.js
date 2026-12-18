// Jetons secrets gardés dans le navigateur du client : carte de fidélité (par restaurant)
// et place dans une commande groupée. Rien d'autre n'est stocké.
const get = (k) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const set = (k, v) => {
  try {
    if (v) localStorage.setItem(k, v)
    else localStorage.removeItem(k)
  } catch {
    /* navigation privée : la carte reste accessible par son lien */
  }
}

export const getCardToken = (slug) => get(`mv-card-${slug}`)
export const setCardToken = (slug, token) => set(`mv-card-${slug}`, token)
export const getMemberToken = (groupToken) => get(`mv-group-${groupToken}`)
export const setMemberToken = (groupToken, token) => set(`mv-group-${groupToken}`, token)
