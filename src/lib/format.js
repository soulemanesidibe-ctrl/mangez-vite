const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' })
const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })

export const fmtTime = (ms) => time.format(ms).replace(':', ' h ')
export const fmtDay = (ms) => day.format(ms)
export const fmtPrice = (cents) => eur.format(cents / 100)
export const minutesUntil = (ms, now) => Math.round((ms - now) / 60000)
export const shortId = (id) => id.slice(-4).toUpperCase()
