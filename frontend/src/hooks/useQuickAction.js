import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Lets the command palette open a page's own dialog: navigate to `/page?do=<name>`. The page calls
 *   useQuickAction('new', () => setOpen(true), { when: dataReady })
 * and the param is removed straight away (replace) so a refresh does not re-open it. `when` delays until the page can act.
 */
export function useQuickAction(name, run, { when = true } = {}) {
  const [params, setParams] = useSearchParams()
  const runRef = useRef(run)
  runRef.current = run
  const wanted = params.get('do') === name
  useEffect(() => {
    if (!wanted || !when) return
    runRef.current()
    setParams((p) => { const n = new URLSearchParams(p); n.delete('do'); return n }, { replace: true })
  }, [wanted, when, setParams])
}
