import { CloudUpload, MapPin, Navigation, Phone, Tractor } from 'lucide-react'
import { cn } from '../../utils/cn'
import { formatTime } from '../../utils/format'
import { STAGE_LABEL, STEPS, jobStage, stageIndex, unitLabel } from './jobState'
import { mapsUrl } from './common'

const STAGE_TONE = { start: 'bg-stone-200 text-ink', work: 'bg-harvest text-ink', confirm: 'bg-info-soft text-info', done: 'bg-success-soft text-success' }

export function Progress({ stage }) {
  const at = stageIndex(stage)
  return (
    <ol className="flex items-center gap-1.5" aria-label={`Progress: ${STAGE_LABEL[stage]}`}>
      {STEPS.map((s, i) => (
        <li key={s.key} className={cn('h-2 flex-1 rounded-full', i <= at ? 'bg-forest' : 'bg-stone-300')} title={s.en} />
      ))}
    </ol>
  )
}

export function JobCard({ job, pending = 0, onOpen, compact }) {
  const stage = jobStage(job)
  const machine = job.execution?.equipment || job.equipment[0]
  return (
    <article className="rounded-2xl border-2 border-stone-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={onOpen} className="block w-full text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-harvest/60 rounded-lg">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="num text-sm font-bold text-ink-muted">{formatTime(job.scheduled_start)} - {formatTime(job.scheduled_end)} · {job.reference}</p>
            <h3 className="mt-0.5 truncate font-display text-xl font-extrabold tracking-tight text-ink">{job.farmer.name}</h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-base font-semibold text-ink-soft"><MapPin className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">{job.field ? `${job.field.name}, ` : ''}{job.farmer.village}</span></p>
          </div>
          <span className={cn('shrink-0 rounded-full px-3 py-1 text-sm font-extrabold', STAGE_TONE[stage])}>{STAGE_LABEL[stage]}</span>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-base text-ink-soft"><Tractor className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate"><b className="text-ink">{job.service.name}</b> · {Number(job.quantity)} {unitLabel(job.service.unit)}{machine ? ` · ${machine.code}` : ''}</span></p>
        {!compact && <div className="mt-3"><Progress stage={stage} /></div>}
      </button>
      {pending > 0 && <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-warning"><CloudUpload className="h-4 w-4" aria-hidden />{pending} saved on this phone, waiting to sync</p>}
      {!compact && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={`tel:${job.farmer.phone}`} className="press flex min-h-[3rem] items-center justify-center gap-2 rounded-xl border-2 border-stone-300 bg-white text-base font-bold text-ink active:bg-stone-100"><Phone className="h-5 w-5" aria-hidden />Call / कॉल</a>
          <a href={mapsUrl(job)} target="_blank" rel="noreferrer" className="press flex min-h-[3rem] items-center justify-center gap-2 rounded-xl border-2 border-stone-300 bg-white text-base font-bold text-ink active:bg-stone-100"><Navigation className="h-5 w-5" aria-hidden />Map / नक्शा</a>
        </div>
      )}
    </article>
  )
}
