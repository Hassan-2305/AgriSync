import { useState } from 'react'
import { toast } from 'sonner'
import { Copy, MessageCircle } from 'lucide-react'
import { Badge, Button, Dialog, ErrorState, Skeleton, buttonVariants } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getConfirmationMessage } from '../../services/crm'
import { cn } from '../../utils/cn'

/** Draft confirmation (Hindi / English) rendered by the backend from the real booking. Nothing is ever sent from here. */
export function ConfirmationMessageDialog({ bookingId, open, onOpenChange }) {
  const [lang, setLang] = useState('hi')
  const { data, loading, error, reload } = useAsync(() => getConfirmationMessage(bookingId, lang), [bookingId, lang], { enabled: open && !!bookingId })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.text)
      toast.success('Message copied')
    } catch {
      toast.error('Copy failed. Select the text and copy it manually.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Booking confirmation message" description="A draft built from the booking. Nothing has been sent."
      footer={<>
        <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={copy} disabled={!data}>Copy</Button>
        {data?.whatsapp_url
          ? <a href={data.whatsapp_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'primary' })}><MessageCircle className="h-4 w-4" aria-hidden />Open in WhatsApp</a>
          : <Button disabled icon={<MessageCircle className="h-4 w-4" />}>No valid phone</Button>}
      </>}>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div role="group" aria-label="Language" className="flex rounded-md border border-stone-300 bg-stone-100 p-0.5">
            {[['hi', 'हिन्दी'], ['en', 'English']].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={lang === v} onClick={() => setLang(v)}
                className={cn('h-9 rounded px-4 text-sm font-semibold transition-colors', lang === v ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>{l}</button>
            ))}
          </div>
          <Badge tone="warning">Draft - not sent</Badge>
        </div>
        {loading || !data && !error ? <Skeleton className="h-40" /> : error ? <ErrorState message={error} onRetry={reload} /> : (
          <>
            <pre className="whitespace-pre-wrap rounded-md border border-stone-200 bg-canvas p-4 font-sans text-sm leading-relaxed text-ink" lang={lang}>{data.text}</pre>
            <p className="text-xs text-ink-muted">Opening WhatsApp only pre-fills this text for {data.phone ? `+91 ${data.phone}` : 'the farmer'}. You press send there.</p>
          </>
        )}
      </div>
    </Dialog>
  )
}
