import { Badge, KpiStat, Panel, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { formatDate, formatINR, formatNumber, formatTime } from '../../utils/format'
import { cn } from '../../utils/cn'
import { dt, ExpandList, fmtHours, fmtMin, KV, Reasons } from './shared'

const num = (v) => Number(v) || 0
const slot = (s, e) => (s ? `${formatDate(s)} ${formatTime(s)}${e ? `-${formatTime(e)}` : ''}` : '-')

/* ------------------------------------------------------------------ shared: mini schedule comparison */
function ScheduleCol({ rows, title, compare }) {
  return (
    <div className="min-w-0">
      <p className="micro-label mb-2">{title}</p>
      <ul className="space-y-1.5">
        {(rows || []).map((r) => {
          const old = compare?.get(r.reference)
          const changed = compare && (!old || old.start !== r.start || old.operator !== r.operator || old.machines.join() !== r.machines.join())
          return (
            <li key={r.reference} className={cn('rounded border px-2.5 py-1.5 text-sm', changed ? 'border-harvest bg-[#FBF1DC]/60' : 'border-stone-200')}>
              <span className="font-medium">{r.reference}</span> <span className="num text-ink-muted">{slot(r.start, r.end)}</span>
              <span className="block break-words text-xs text-ink-muted">{r.machines.join(' + ') || 'no machine'} · {r.operator || 'no operator'}</span>
            </li>
          )
        })}
        {!rows?.length && <li className="text-sm text-ink-muted">Nothing scheduled.</li>}
      </ul>
    </div>
  )
}

function ScheduleCompare({ before, after, labels = ['Before', 'After'] }) {
  const prior = new Map((before || []).map((r) => [r.reference, r]))
  return (
    <Panel title="Schedule comparison" caption="Highlighted = changed by the re-plan">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ScheduleCol rows={before} title={labels[0]} />
        <ScheduleCol rows={after} title={labels[1]} compare={prior} />
      </div>
    </Panel>
  )
}

/* ------------------------------------------------------------------ 1. monsoon */
export function MonsoonResult({ r }) {
  const q = r.queue || []
  const c = r.cousin
  const cap = r.capacity
  const cf = r.counterfactuals
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Panel><KpiStat label="Demand" value={`${r.demand.requests} jobs`} hint={`${formatNumber(r.demand.acres)} acres, ${formatNumber(r.demand.machine_hours)} machine-hours`} /></Panel>
        <Panel><KpiStat label="Crew-hour ceiling" value={fmtHours(cap.crew_hours_upper_bound)} hint={`${cap.seed_drills_usable} drills, ${cap.tractors_usable} tractors, ${cap.operators_seed_drill_skilled - cap.operators_on_leave} operators free`} /></Panel>
        <Panel><KpiStat label="Placed" value={`${q.filter((x) => x.scheduled).length} of ${q.length}`} tone={r.unresolved.length ? 'warning' : 'success'} hint="by the real engine" /></Panel>
        <Panel><KpiStat label="Mean wait" value={fmtHours(r.waiting.mean_hours)} hint={`longest ${fmtHours(r.waiting.max_hours)}`} /></Panel>
      </div>

      <Panel title="Weather gate" caption="SIMULATED rainfall, real rule">
        <p className="text-sm text-ink-soft">Rule: {r.weather.rule.crop || 'none'} at {r.weather.rule.threshold_mm} mm over {r.weather.rule.days} days. A rainfall figure alone never opens dispatch; the manager confirmation does.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {r.weather.before_confirmation.map((b, i) => (
            <div key={b.village} className="min-w-0 rounded border border-stone-200 p-2.5 text-sm">
              <span className="font-medium">{b.village}</span> <span className="num text-ink-muted">{b.accumulated_mm} mm</span>
              <p className="text-xs text-ink-muted">{b.status_label} <span aria-hidden>→</span> {r.weather.after_confirmation[i]?.status_label}</p>
            </div>
          ))}
        </div>
      </Panel>

      {c && (
        <Panel title="The critical request without justification" caption="Fairness check">
          <p className="text-sm text-ink-soft">{c.reference} arrived last (#{c.fair_position}) as critical urgency with no written justification.</p>
          <KV className="mt-3" rows={[
            ['Rank with urgency enabled', `#${c.position_with_urgency}`],
            ['Rank with strict first-come-first-served', `#${c.position_strict_fcfs}`],
            ['Starts', c.scheduled ? slot(c.start) : 'not placed'],
            ['Starts under strict first-come-first-served', c.start_if_strict_fcfs ? slot(c.start_if_strict_fcfs) : 'not placed'],
            ['Urgency switched on in live settings', c.urgency_enabled_in_live_config ? 'yes' : 'no'],
            ['Earlier requests pushed back', c.others_pushed_back.length]]} />
          <p className="mt-3 rounded bg-[#FBF1DC]/60 p-3 text-sm text-ink">{c.finding}</p>
          {c.others_pushed_back.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-ink-muted">
              {c.others_pushed_back.map((o) => <li key={o.reference}>{o.reference} {o.farmer}: starts {Number(o.delay_hours).toFixed(1)} h later{o.now_unscheduled ? ' and no longer fits' : ''}</li>)}
            </ul>
          )}
        </Panel>
      )}

      <Panel title="Fair queue and assignments" caption="Open a row for the engine's reasons" flush>
        <div className="px-3 pb-3 sm:px-4">
          <ExpandList title="Queue" rows={q} rowKey={(x) => x.booking}
            columns={[
              { key: 'position', label: '#', numeric: true },
              { key: 'reference', label: 'Request', render: (x) => <span><span className="font-medium">{x.reference}</span><span className="block text-xs text-ink-muted">{x.farmer}, {x.village}</span></span> },
              { key: 'acres', label: 'Acres', numeric: true },
              { key: 'role', label: 'Priority', render: (x) => <Badge tone={x.urgency ? (x.role === 'justified_urgent' ? 'warning' : 'danger') : 'neutral'}>{x.urgency ? (x.role === 'justified_urgent' ? 'Urgent (justified)' : 'Urgent (no reason)') : 'Standard'}</Badge> },
              { key: 'start', label: 'Result', render: (x) => (x.scheduled ? <span>{slot(x.start, x.end)}</span> : <Badge tone="danger">Unresolved</Badge>) },
              { key: 'crew', label: 'Crew', render: (x) => (x.scheduled ? <span className="text-xs">{x.tractor} + {x.drill}<br />{x.operator}</span> : '-') },
            ]}
            expanded={(x) => (
              <div className="grid gap-3 md:grid-cols-2">
                <Reasons title="Queue position" items={[x.queue_reason, x.aged ? 'Waited long enough that the aging rule applies.' : null].filter(Boolean)} />
                <Reasons title={x.scheduled ? 'Why this crew and time' : 'Why it could not be placed'} items={x.scheduled ? [x.explanation.summary, ...(x.explanation.reasons_selected || [])] : [x.unresolved_reason || x.explanation.summary]} />
                {x.explanation.warnings?.length > 0 && <Reasons title="Warnings" items={x.explanation.warnings} />}
                {x.explanation.earlier_slot_note && <Reasons title="Earlier slot" items={[x.explanation.earlier_slot_note]} />}
                <Reasons title="Counterfactuals" items={[
                  `Strict first-come-first-served: ${x.scheduled_if_strict_fcfs ? `starts ${slot(x.start_if_strict_fcfs)}` : 'not placed'}`,
                  `With nobody on leave: ${x.scheduled_if_nobody_on_leave ? 'placed' : 'not placed'}`]} />
                {x.explanation.travel && <Reasons title="Travel" items={[x.explanation.travel.note]} />}
              </div>
            )} />
        </div>
      </Panel>

      <Panel title="What-if on the same data" caption="Re-run through the real engine">
        <KV rows={[
          ['Live settings (with leave)', `${cf.with_live_settings.scheduled} placed, ${cf.with_live_settings.unscheduled} unplaced`],
          ['Strict first-come-first-served', `${cf.strict_fcfs.scheduled} placed, ${cf.strict_fcfs.unscheduled} unplaced`],
          ['Nobody on leave', `${cf.nobody_on_leave.scheduled} placed, ${cf.nobody_on_leave.unscheduled} unplaced`]]} />
        <p className="mt-3 text-xs text-ink-muted">The manual baseline (left side of the before/after panel) handles the same requests first-come-first-served by hand: first free machine, no travel or load balancing. Hops shorter than the estimated travel time are counted as infeasible. Travel is a straight-line estimate.</p>
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ 2. breakdown */
export function BreakdownResult({ r }) {
  const tone = { recoverable: 'success', unresolved: 'danger' }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Panel><KpiStat label="Machine" value={r.machine.code} hint={`${r.machine.status_before} → ${r.machine.status_after}`} tone="danger" /></Panel>
        <Panel><KpiStat label="Affected" value={r.summary.affected} hint={`${r.summary.active} running, ${r.summary.upcoming} upcoming`} /></Panel>
        <Panel><KpiStat label="Recoverable" value={r.summary.recoverable} tone="success" hint={`${r.summary.unresolved} unresolved`} /></Panel>
        <Panel><KpiStat label="Total delay" value={fmtMin(r.summary.total_delay_minutes)} hint={`worst ${fmtMin(r.summary.max_delay_minutes)}`} /></Panel>
      </div>
      <Panel title="Affected bookings and replacement options" caption={`Incident ${r.incident.reference} · ${r.incident.description}`} flush>
        <div className="px-3 pb-3 sm:px-4">
          <ExpandList title="Affected bookings" rows={r.items} rowKey={(x) => x.booking}
            columns={[
              { key: 'reference', label: 'Booking', render: (x) => <span><span className="font-medium">{x.reference}</span><span className="block text-xs text-ink-muted">{x.farmer}, {x.village}</span></span> },
              { key: 'phase', label: 'State', render: (x) => <Badge tone={x.phase === 'active' ? 'warning' : 'neutral'}>{x.phase === 'active' ? 'In progress' : 'Upcoming'}</Badge> },
              { key: 'outcome', label: 'Outcome', render: (x) => <Badge tone={tone[x.outcome] || 'neutral'}>{x.outcome}</Badge> },
              { key: 'before', label: 'Was', render: (x) => <span className="text-xs">{x.original ? slot(x.original.start, x.original.end) : '-'}<br />{x.before_assignment}</span> },
              { key: 'after', label: 'Revised', render: (x) => <span className="text-xs">{x.after_start ? slot(x.after_start) : '-'}<br />{x.after_assignment || 'no replacement'}</span> },
              { key: 'delay', label: 'Delay', numeric: true, render: (x) => fmtMin(x.delay_minutes) },
            ]}
            expanded={(x) => (
              <div className="grid gap-3 md:grid-cols-2">
                <Reasons title="Recovery engine reasoning" items={x.reasons} />
                <div className="min-w-0 space-y-2">
                  {x.done_quantity !== null && x.done_quantity !== undefined && (
                    <KV rows={[['Counted as done', `${x.done_quantity} of ${x.quantity} ${x.service_unit}`], ['Remaining', x.remaining_quantity], ['Basis', x.done_source], ['Continuation booking', x.continuation || 'none']]} />
                  )}
                  <p className="text-sm"><span className="font-medium">Apply result:</span> {x.apply_status}. {x.apply_message}</p>
                  <p className="rounded bg-white p-2 text-xs text-ink-muted"><span className="font-semibold">Farmer message (draft, not sent):</span> {x.draft_message}</p>
                </div>
              </div>
            )} />
        </div>
      </Panel>
      {r.invoices?.length > 0 && (
        <Panel title="Billing for work already done" caption="Real completion path">
          <KV rows={r.invoices.map((i) => [`${i.reference} (${i.booking})`, `${formatINR(i.total)} for ${i.quantity} acres`])} />
        </Panel>
      )}
      <ScheduleCompare before={r.schedule_before} after={r.schedule_after} labels={['Before the breakdown', 'After approved recovery']} />
    </div>
  )
}

/* ------------------------------------------------------------------ 3. operators */
export function OperatorsResult({ r }) {
  const names = [...new Set([...Object.keys(r.operators.before_hours), ...Object.keys(r.operators.after_hours)])]
  return (
    <div className="space-y-6">
      <Panel title="Affected assignments and recommended replacements" caption={`Unavailable: ${r.operators.unavailable.join(', ')}`} flush>
        <div className="px-3 pb-3 sm:px-4">
          <ExpandList title="Affected assignments" rows={r.affected} rowKey={(x) => x.booking} empty="No scheduled job depended on those operators."
            columns={[
              { key: 'reference', label: 'Booking', render: (x) => <span><span className="font-medium">{x.reference}</span><span className="block text-xs text-ink-muted">{x.service} · {x.farmer}, {x.village}</span></span> },
              { key: 'was', label: 'Was', render: (x) => <span className="text-xs">{slot(x.original_start, x.original_end)}<br />{x.original_operator}</span> },
              { key: 'now', label: 'Recommended', render: (x) => (x.outcome === 'recovered' ? <span className="text-xs">{slot(x.new_start, x.new_end)}<br />{x.new_operator}</span> : <Badge tone="danger">No feasible replacement</Badge>) },
              { key: 'strategy', label: 'How' },
              { key: 'delay', label: 'Delay', numeric: true, render: (x) => fmtMin(x.delay_minutes) },
            ]}
            expanded={(x) => (
              <div className="grid gap-3 md:grid-cols-2">
                <Reasons title="Why affected" items={[x.why_affected]} />
                <Reasons title="Why this replacement" items={x.reasons} />
                <Reasons title="Operators ruled out" items={x.blocked_operators} />
                {x.apply_error && <Reasons title="Apply error" items={[x.apply_error]} />}
              </div>
            )} />
        </div>
      </Panel>
      <Panel title="Operator hours" caption="Scheduled hours per operator, before and after">
        <Table>
          <THead><tr><Th>Operator</Th><Th align="right">Before</Th><Th align="right">After</Th></tr></THead>
          <TBody>{names.map((n) => (
            <Tr key={n}><Td>{n}{r.operators.unavailable.includes(n) && <Badge tone="danger" className="ml-2">unavailable</Badge>}</Td><Td numeric>{fmtHours(r.operators.before_hours[n] || 0)}</Td><Td numeric>{fmtHours(r.operators.after_hours[n] || 0)}</Td></Tr>
          ))}</TBody>
        </Table>
      </Panel>
      <ScheduleCompare before={r.schedule_before} after={r.schedule_after} labels={['Before the shortage', 'After the re-plan']} />
    </div>
  )
}

/* ------------------------------------------------------------------ 4. tool settlement */
export function ToolResult({ r }) {
  const s = r.settlement
  const f = r.timeline_facts
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Panel><KpiStat label="Total charges" value={formatINR(s.total_charges)} /></Panel>
        <Panel><KpiStat label="Deposit applied" value={formatINR(s.deposit_applied)} hint={`of ${formatINR(s.deposit_held)} held`} /></Panel>
        <Panel><KpiStat label="Refund due" value={formatINR(s.refund_due)} tone={s.refund_due > 0 ? 'success' : undefined} /></Panel>
        <Panel><KpiStat label="Farmer still owes" value={formatINR(s.outstanding)} tone={s.outstanding > 0 ? 'danger' : 'success'} /></Panel>
      </div>
      <Panel title="Settlement receipt" caption={`${r.tool.name} · ${r.tool.code}`}>
        <KV rows={[['Checked out', dt(f.checkout_at)], ['Promised back', formatDate(f.expected_return_date)], ['Due from', dt(f.due_at)], ['Returned', dt(f.returned_at)], ['Late days', f.late_days], ['Daily rate (live service price)', formatINR(r.policy.daily_rate)]]} />
        <div className="mt-4">
          <Table>
            <THead><tr><Th>Line</Th><Th>Basis</Th><Th align="right">Amount</Th></tr></THead>
            <TBody>
              {s.lines.map((l) => <Tr key={l.code}><Td className="font-medium">{l.label}</Td><Td className="text-ink-muted">{l.note}</Td><Td numeric>{formatINR(l.amount)}</Td></Tr>)}
              <Tr><Td className="font-bold" colSpan={2}>Total charges</Td><Td numeric className="font-bold">{formatINR(s.total_charges)}</Td></Tr>
              <Tr><Td colSpan={2}>Deposit applied</Td><Td numeric>- {formatINR(s.deposit_applied)}</Td></Tr>
              <Tr><Td colSpan={2}>Refund to farmer</Td><Td numeric>{formatINR(s.refund_due)}</Td></Tr>
              <Tr><Td colSpan={2} className="font-bold">Outstanding</Td><Td numeric className="font-bold">{formatINR(s.outstanding)}</Td></Tr>
            </TBody>
          </Table>
        </div>
        <div className="mt-4"><Reasons title="How it was calculated" items={s.explanation} /></div>
        <p className="mt-3 text-xs text-ink-muted">Policy in force: deposit {formatINR(r.policy.deposit_amount)}, late rate x{r.policy.late_rate_multiplier}, grace {r.policy.grace_hours} h. Revenue recognised from rental and late charges: {formatINR(s.revenue_recognised)}; a deposit is a liability until it is applied.</p>
      </Panel>
      <Panel title="Deposit ledger" caption="Real deposit entries for this rental">
        <Table>
          <THead><tr><Th>Entry</Th><Th>Note</Th><Th align="right">Amount</Th></tr></THead>
          <TBody>{r.ledger.map((e, i) => <Tr key={i}><Td>{e.label}</Td><Td className="text-ink-muted">{e.note}</Td><Td numeric>{formatINR(e.amount)}</Td></Tr>)}</TBody>
        </Table>
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ 5. dispute */
function InvoiceCard({ inv }) {
  const ex = inv.execution
  return (
    <Panel title={`${inv.service} · ${inv.booking}`} caption={`Invoice ${inv.invoice}`}>
      <Table>
        <THead><tr><Th>Item</Th><Th align="right">Quantity</Th><Th align="right">Rate</Th><Th align="right">Amount</Th></tr></THead>
        <TBody>
          <Tr><Td>{inv.service} ({inv.unit})</Td><Td numeric>{inv.quantity}</Td><Td numeric>{formatINR(inv.rate)}</Td><Td numeric>{formatINR(inv.base_amount)}</Td></Tr>
          {num(inv.tax_amount) > 0 && <Tr><Td colSpan={3}>Tax</Td><Td numeric>{formatINR(inv.tax_amount)}</Td></Tr>}
          <Tr><Td colSpan={3} className="font-bold">Invoice total</Td><Td numeric className="font-bold">{formatINR(inv.total)}</Td></Tr>
        </TBody>
      </Table>
      <KV className="mt-3" rows={[['Recorded acres', ex.actual_acres], ['Reference acres', ex.reference_acres], ['Meter hours', fmtHours(ex.engine_hours)], ['Downtime', fmtHours(ex.downtime_hours)], ['Billable hours', fmtHours(ex.billable_hours)], ['Farmer confirmed', ex.farmer_confirmed ? `yes (${ex.confirmed_by_name})` : 'no']]} />
    </Panel>
  )
}

export function DisputeResult({ r }) {
  const l = r.land
  const a = r.jobs.area_dispute
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Panel><KpiStat label="Declared" value={`${l.declared_acres} ac`} hint={`${l.declared_bigha} bigha x ${l.factor_acres_per_bigha} (${l.factor_source})`} /></Panel>
        <Panel><KpiStat label="Mapped" value={`${l.mapped_acres} ac`} hint="from the drawn boundary" /></Panel>
        <Panel><KpiStat label="Recorded" value={`${l.recorded_acres} ac`} hint={`${l.difference_vs_mapped_pct}% off mapped (limit ${l.allowed_difference_pct}%)`} tone={a.before_verification.needs_review ? 'warning' : 'success'} /></Panel>
        <Panel><KpiStat label="Verified and billed" value={`${l.verified_acres} ac`} hint={`${l.approve_basis} basis`} /></Panel>
      </div>
      <Panel title="What the system did with the dispute" caption="Real field-work rules">
        <KV rows={[['Status after the operator finished', a.before_verification.status], ['Held for manager review', a.before_verification.needs_review ? 'yes' : 'no'], ['Invoice before verification', a.invoice_existed_before_verification ? 'existed' : 'none'], ['Status after manager verification', a.after_verification.status]]} />
        {a.before_verification.review_reason && <p className="mt-3 rounded bg-[#FBF1DC]/60 p-3 text-sm">{a.before_verification.review_reason}</p>}
      </Panel>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{r.invoices.map((inv) => <InvoiceCard key={inv.invoice} inv={inv} />)}</div>
      <Panel title="What was excluded and why" caption={`Total invoiced ${formatINR(r.total_invoiced)}`}>
        {r.excluded.length ? (
          <ul className="space-y-2">{r.excluded.map((x, i) => (
            <li key={i} className="rounded border border-stone-200 p-3 text-sm"><span className="font-medium">{x.item}</span> <span className="num text-ink-muted">({formatINR(x.amount)} not billed)</span><br /><span className="text-ink-muted">{x.reason}</span></li>
          ))}</ul>
        ) : <p className="text-sm text-ink-muted">Nothing was excluded on these inputs.</p>}
      </Panel>
    </div>
  )
}

/* ------------------------------------------------------------------ 6. payments */
export function PaymentsResult({ r }) {
  const t = r.totals
  const pill = { paid: 'success', partial: 'warning', unpaid: 'danger' }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Panel><KpiStat label="Billed" value={formatINR(t.billed)} hint={`${t.jobs} jobs`} /></Panel>
        <Panel><KpiStat label="Collected" value={formatINR(t.collected)} tone="success" hint={`cash ${formatINR(t.methods.cash)} · UPI ${formatINR(t.methods.upi)}`} /></Panel>
        <Panel><KpiStat label="Outstanding" value={formatINR(t.outstanding)} tone={t.outstanding > 0 ? 'danger' : 'success'} /></Panel>
        <Panel><KpiStat label="Farmers" value={r.farmers.length} hint={`in ${r.inputs.villages.length} villages`} /></Panel>
      </div>
      <Panel title="Farmer ledgers" caption="Open a row for the ledger" flush>
        <div className="px-3 pb-3 sm:px-4">
          <ExpandList title="Farmers" rows={r.farmers} rowKey={(x) => x.farmer}
            columns={[
              { key: 'farmer', label: 'Farmer', render: (x) => <span><span className="font-medium">{x.farmer}</span><span className="block text-xs text-ink-muted">{x.village}</span></span> },
              { key: 'billed', label: 'Billed', numeric: true, render: (x) => formatINR(x.billed) },
              { key: 'paid', label: 'Paid', numeric: true, render: (x) => formatINR(x.paid) },
              { key: 'outstanding', label: 'Remaining', numeric: true, render: (x) => formatINR(x.outstanding) },
              { key: 'status', label: 'Status', render: (x) => <Badge tone={pill[x.status]}>{x.status}</Badge> },
              { key: 'def', label: 'Promise', render: (x) => (x.deferred_until_harvest ? `after harvest${x.expected_payment_date ? ` (${formatDate(x.expected_payment_date)})` : ''}` : '-') },
            ]}
            expanded={(x) => (
              <Table>
                <THead><tr><Th>Date</Th><Th>Entry</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></THead>
                <TBody>{x.ledger.map((e, i) => <Tr key={i}><Td>{formatDate(e.date)}</Td><Td>{e.description} <span className="text-ink-muted">{e.ref}</span></Td><Td numeric>{e.debit ? formatINR(e.debit) : ''}</Td><Td numeric>{e.credit ? formatINR(e.credit) : ''}</Td><Td numeric>{formatINR(e.balance)}</Td></Tr>)}</TBody>
              </Table>
            )} />
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Village-wise dues" caption="Remaining after payments (this run only)">
          <Table>
            <THead><tr><Th>Village</Th><Th align="right">Farmers</Th><Th align="right">Outstanding</Th></tr></THead>
            <TBody>{r.village_dues_after_payments.map((v) => <Tr key={v.village_id}><Td>{v.village}</Td><Td numeric>{v.farmers}</Td><Td numeric>{formatINR(v.outstanding)}</Td></Tr>)}</TBody>
          </Table>
        </Panel>
        <Panel title="Machine contribution" caption="Revenue split, not profit">
          <Table>
            <THead><tr><Th>Machine</Th><Th align="right">Jobs</Th><Th align="right">Hours</Th><Th align="right">Collected</Th></tr></THead>
            <TBody>{r.machine_contribution.rows.map((m) => <Tr key={m.machine}><Td>{m.machine}</Td><Td numeric>{m.jobs}</Td><Td numeric>{m.hours}</Td><Td numeric>{formatINR(m.collected)}</Td></Tr>)}</TBody>
          </Table>
          <p className="mt-3 text-xs text-ink-muted">{r.machine_contribution.method}</p>
        </Panel>
      </div>
      <p className="text-xs text-ink-muted">{r.note}</p>
    </div>
  )
}

export const RESULT_VIEWS = {
  monsoon_surge: { View: MonsoonResult, before: 'Manual first-come-first-served baseline', after: 'KrishiFlow scheduling engine' },
  machine_breakdown: { View: BreakdownResult, before: 'Before the breakdown', after: 'After approved recovery' },
  operator_shortage: { View: OperatorsResult, before: 'Before operators left', after: 'After the re-plan' },
  damaged_overdue_tool: { View: ToolResult, before: 'At return', after: 'After settlement' },
  field_work_dispute: { View: DisputeResult, before: 'Declared, mapped, recorded', after: 'Verified and invoiced' },
  harvest_payments: { View: PaymentsResult, before: 'Just billed', after: 'After collection' },
}
