import { Copy, MessageCircle, Phone } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Dialog, ErrorState, Skeleton, Textarea } from '../ui'
import { chaseDraft } from '../../services/tools'
import { useAsync } from '../../hooks/useAsync'
import { buttonVariants } from '../ui'
import { dayWord } from './toolStatus'

const copy = async (text) => {
  try { await navigator.clipboard.writeText(text); toast.success('Reminder copied') } catch { toast.error('Could not copy - select the text and copy it manually.') }
}

/** Draft reminder text in Hindi + English, with tap-to-call / WhatsApp. The app never sends anything itself. */
export function ChaseDialog({ open, onOpenChange, rental }) {
  const { data, loading, error, reload } = useAsync(() => chaseDraft(rental.id), [rental?.id, open], { enabled: open && !!rental })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" title={rental ? `Chase ${rental.farmer_name}` : 'Chase'}
      description="A draft reminder. Nothing is sent from here: copy it, or open WhatsApp / the dialler yourself.">
      {error ? <ErrorState message={error} onRetry={reload} /> : loading || !data ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div> : (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">{rental.tool_code} is {dayWord(data.days_overdue)} overdue. Phone: <span className="num font-semibold">{data.phone}</span></p>
          {[['Hindi', 'hindi'], ['English', 'english']].map(([label, key]) => (
            <div key={key}>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-sm font-semibold">{label} <span className="ml-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-ink-muted">draft</span></p>
                <Button size="sm" variant="secondary" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(data[key])}>Copy</Button>
              </div>
              <Textarea readOnly rows={6} value={data[key]} lang={key === 'hindi' ? 'hi' : 'en'} aria-label={`${label} reminder text`} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <a href={data.tel_link} className={buttonVariants({ variant: 'primary', size: 'md' })}><Phone className="h-4 w-4" aria-hidden />Call</a>
            <a href={data.whatsapp_link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary', size: 'md' })}><MessageCircle className="h-4 w-4" aria-hidden />Open WhatsApp (Hindi text)</a>
          </div>
        </div>
      )}
    </Dialog>
  )
}
