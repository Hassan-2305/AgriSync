import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../utils/errors'

/**
 * Run an async fetcher and track loading / error / data.
 *   const { data, loading, error, reload } = useAsync(() => listFarmers(params), [JSON.stringify(params)])
 * Stale responses are ignored. `reload({ silent: true })` refreshes without flashing the skeleton.
 */
export function useAsync(fetcher, deps = [], { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: enabled, error: null })
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const requestId = useRef(0)

  const run = useCallback(async ({ silent = false } = {}) => {
    const id = ++requestId.current
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const data = await fetcherRef.current()
      if (id === requestId.current) setState({ data, loading: false, error: null })
    } catch (err) {
      if (id === requestId.current) setState((s) => ({ data: silent ? s.data : null, loading: false, error: errorMessage(err) }))
    }
  }, [])

  useEffect(() => {
    if (enabled) run()
    return () => { requestId.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, run, ...deps])

  return { ...state, reload: run }
}

export { useAsync as useApi }
