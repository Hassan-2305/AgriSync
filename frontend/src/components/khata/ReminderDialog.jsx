import { useState } from 'react'
import { toast } from 'sonner'
import { Copy, MessageCircle } from 'lucide-react'
import { Button, Dialog, ErrorState, Skeleton, Tabs } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getReminderDraft, logReminderSent } from '../../services/finance'
import { errorMessage } from '../../utils/errors'

/** Draft text from the farmer's real balance. NOTHING is sent from here - staff copy it or open WhatsApp themselves. */
export function ReminderDialog({ open, onOpenChange, farmer, onLogged }) {
  const [lang, setLang] = useState('hindi')
  const [saving, setSaving] = useState(false)
  const { data, loading, error, reload } = useAsync(() => getReminderDraft(farmer.id), [farmer?.id, open], { enabled: open && !!farmer })
  const draft = data?.[lang]

  const copy = async () => {
    try { await navigator.clipboard.writeText(draft.text); toast.success('Copied') } catch { toast.error('Copy failed - select the text and copy it manually.') }
  }
  const markSent = async () => {
    setSaving(true)
    try { await logReminderSent(farmer.id, lang === 'hindi' ? 'hi' : 'en'); toast.success('Logged: reminder sent manually'); onLogged(); onOpenChange(false) }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md" title="Payment reminder" description={farmer?.name}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button>
        <Button variant="secondary" loading={saving} onClick={markSent} disabled={!draft}>I sent this myself</Button></>}>
      {loading && !data ? <Skeleton className="h-48" /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <div className="space-y-3">
          <p className="rounded border border-harvest-200 bg-harvest-50 px-3 py-2 text-xs font-semibold text-ink-soft">Draft - not sent. KrishiFlow does not send messages. Copy the text or open WhatsApp, then tap "I sent this myself" to keep a log.</p>
          <Tabs tabs={[{ value: 'hindi', label: 'हिन्दी' }, { value: 'english', label: 'English' }]} value={lang} onChange={setLang} />
          <textarea readOnly aria-label="Reminder text" value={draft.text} rows={11} className="w-full resize-y rounded border border-stone-300 bg-stone-50 p-3 text-sm leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-forest" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={copy}>Copy</Button>
            {draft.wa_link
              ? <a href={draft.wa_link} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded border border-stone-300 bg-white px-4 text-sm font-semibold text-forest transition-colors duration-150 hover:bg-forest-50"><MessageCircle className="h-4 w-4" aria-hidden />Open in WhatsApp</a>
              : <span className="text-xs text-ink-muted">No valid phone number for a WhatsApp link.</span>}
          </div>
        </div>
      )}
    </Dialog>
  )
}
