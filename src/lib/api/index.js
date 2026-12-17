import * as local from './local.js'
import * as supabase from './supabase.js'

// Avec VITE_SUPABASE_URL : vraie base. Sans : démo dans le navigateur.
export const api = import.meta.env.VITE_SUPABASE_URL ? supabase : local
