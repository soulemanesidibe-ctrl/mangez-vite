import { useCallback, useEffect, useRef, useState } from 'react'

// Charge une donnée asynchrone, la recharge sur événement (watch) ou à intervalle (poll).
export function useData(fetcher, deps, { watch, poll } = {}) {
  const [state, setState] = useState({ data: undefined, error: null, loading: true })
  const alive = useRef(true)
  const reload = useCallback(async () => {
    try {
      const data = await fetcher()
      if (alive.current) setState({ data, error: null, loading: false })
    } catch (error) {
      if (alive.current) setState((s) => ({ ...s, error, loading: false }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    alive.current = true
    reload()
    const unwatch = watch ? watch(reload) : null
    const t = poll ? setInterval(reload, poll) : null
    return () => {
      alive.current = false
      unwatch?.()
      if (t) clearInterval(t)
    }
  }, [reload])

  return { ...state, reload }
}
