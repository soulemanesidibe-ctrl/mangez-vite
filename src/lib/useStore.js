import { useEffect, useState, useSyncExternalStore } from 'react'
import { getState, subscribe } from './store.js'

export const useStoreState = () => useSyncExternalStore(subscribe, getState)

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
