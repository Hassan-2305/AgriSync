import { formatDate, formatINR, formatNumber } from '../../utils/format'

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const CSS = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { font: 13px/1.45 Inter, Arial, sans-serif; color: #202923; margin: 0; }
h1,h2,h3 { font-family: Manrope, Arial, sans-serif; margin: 0; }
.head { display: flex; justify-content: space-between; align-items: flex-start; background: #173D2D; color: #fff; padding: 14px 18px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.head h1 { font-size: 20px; } .head small { color: #cfe1c4; display:block; }
.gold { height: 4px; background: linear-gradient(90deg,#D6A354,#729B50); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 16px 0; }
.lbl { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: #667; font-weight: 700; }
table { width: 100%; border-collapse: collapse; margin-top: 8px; }
th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #667; border-bottom: 1.5px solid #202923; padding: 6px 4px; }
td { padding: 6px 4px; border-bottom: 1px solid #ddd; vertical-align: top; }
.r { text-align: right; font-variant-numeric: tabular-nums; }
.tot { margin-left: auto; width: 260px; margin-top: 10px; }
.tot div { display: flex; justify-content: space-between; padding: 3px 0; }
.tot .big { border-top: 2px solid #202923; margin-top: 4px; padding-top: 8px; font-weight: 800; font-size: 15px; }
.note { font-size: 11px; color: #555; margin-top: 12px; }
.neg { color: #B4432F; } .pos { color: #2E6B3F; }
tr { page-break-inside: avoid; }
`

const shell = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`
const head = (label, ref) => `<div class="head"><div><h1>Dharti Agri Rentals</h1><small>Indore, Madhya Pradesh - billed with KrishiFlow</small></div><div style="text-align:right"><div class="lbl" style="color:#E3BC76">${label}</div><b>${esc(ref)}</b></div></div><div class="gold"></div>`

export function invoiceHtml(inv) {
  const w = inv.work || {}
  const ex = w.execution
  const rows = [
    `<tr><td><b>${esc(inv.service_name)}</b><br><small>Job ${esc(inv.booking_reference)}${w.job_date ? ` on ${esc(formatDate(w.job_date))}` : ''}<br>
      Actual ${formatNumber(inv.quantity)} ${esc(inv.billing_unit)} at agreed rate ${formatINR(inv.rate)}${w.hours_on_job ? `; ${formatNumber(w.hours_on_job)} h on job` : ''}
      ${w.meter_start != null && w.meter_end != null ? `<br>Hour meter ${esc(w.meter_start)} to ${esc(w.meter_end)}` : ''}
      ${ex ? `<br>Field record: ${Object.entries(ex).map(([k, v]) => `${esc(k.replace(/_/g, ' '))} ${esc(v)}`).join(', ')}` : ''}</small></td><td class="r">${formatINR(inv.base_amount)}</td></tr>`,
    ...(inv.lines || []).map((l) => `<tr><td>${esc(l.description)} <small>(${l.kind === 'discount' ? 'discount' : 'additional charge'} - ${esc(l.reason)}; authorised by ${esc(l.authorised_by_name)})</small></td><td class="r">${l.kind === 'discount' ? '-' : ''}${formatINR(l.amount)}</td></tr>`),
  ].join('')
  const pays = (inv.payments || []).map((p) => `<tr><td>${esc(formatDate(p.paid_at))} - ${p.method === 'upi' ? 'UPI (recorded)' : 'Cash'}${p.reference ? ` - ref ${esc(p.reference)}` : ''}</td><td class="r pos">${formatINR(p.amount)}</td></tr>`).join('')
  const cns = (inv.credit_notes || []).map((c) => `<tr><td>${esc(c.reference)} - ${esc(c.reason)}</td><td class="r">-${formatINR(c.amount)}</td></tr>`).join('')
  return shell(`Invoice ${inv.reference}`, `${head('Invoice', inv.reference)}
  <div class="grid"><div><div class="lbl">Billed to</div><h3>${esc(inv.farmer_name)}</h3>${esc(inv.village_name)}</div>
  <div><div class="lbl">Invoice date</div>${esc(formatDate(inv.created_at))}<div class="lbl" style="margin-top:6px">Due date</div>${esc(inv.due_date ? formatDate(inv.due_date) : '-')}${inv.deferred_until_harvest ? '<br><small>Payment promised after harvest/sale</small>' : ''}</div></div>
  <table><thead><tr><th>Description</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="tot">
    <div><span>Subtotal</span><span>${formatINR(Number(inv.base_amount) + Number(inv.extra_charges) - Number(inv.discount_amount))}</span></div>
    <div><span>Tax (${formatNumber(inv.tax_rate)}%)</span><span>${formatINR(inv.tax_amount)}</span></div>
    ${Number(inv.credited_amount) ? `<div><span>Credit notes</span><span>-${formatINR(inv.credited_amount)}</span></div>` : ''}
    <div><span>Total</span><span>${formatINR(inv.total_amount)}</span></div>
    <div class="pos"><span>Received</span><span>${formatINR(inv.amount_paid)}</span></div>
    <div class="big ${inv.outstanding > 0 ? 'neg' : 'pos'}"><span>Balance due</span><span>${formatINR(inv.outstanding)}</span></div></div>
  ${cns ? `<h3 style="margin-top:16px;font-size:12px">Credit notes</h3><table><tbody>${cns}</tbody></table>` : ''}
  ${pays ? `<h3 style="margin-top:16px;font-size:12px">Payments received</h3><table><tbody>${pays}</tbody></table>` : ''}
  <p class="note">${esc(inv.tax_note || 'Agricultural machine hire for farming - no GST applied (default configuration).')}<br>UPI payments are noted from the reference given at payment time.</p>`)
}

export function statementHtml(st) {
  const led = st.ledger
  const jobs = st.jobs.map((j) => `<tr><td>${esc(formatDate(j.date))}<br><small>${esc(j.invoice)}</small></td><td>${esc(j.service)}<br><small>${esc(j.booking)}${j.hours_on_job ? ` - ${formatNumber(j.hours_on_job)} h on job` : ''}${j.meter_start != null && j.meter_end != null ? ` - meter ${esc(j.meter_start)} to ${esc(j.meter_end)}` : ''}</small></td>
    <td class="r">${formatNumber(j.quantity)} ${esc(j.billing_unit)}<br><small>@ ${formatINR(j.rate)}</small></td><td class="r">${formatINR(j.total)}</td><td class="r">${formatINR(j.paid)}</td><td class="r ${j.outstanding > 0 ? 'neg' : ''}">${formatINR(j.outstanding)}</td></tr>`).join('')
  const entries = led.entries.map((e) => `<tr><td>${esc(formatDate(e.date))}</td><td>${esc(e.ref)} - ${esc(e.description)}</td><td class="r">${Number(e.debit) ? formatINR(e.debit) : ''}</td><td class="r">${Number(e.credit) ? formatINR(e.credit) : ''}</td><td class="r">${formatINR(e.balance)}</td></tr>`).join('')
  const range = st.date_from || st.date_to ? `${st.date_from ? formatDate(st.date_from) : 'start'} to ${st.date_to ? formatDate(st.date_to) : 'today'}` : 'All dates'
  return shell(`Statement - ${st.farmer.name}`, `${head('Statement of account', range)}
  <div class="grid"><div><div class="lbl">Farmer</div><h3>${esc(st.farmer.name)}</h3>${esc(st.farmer.village)}${st.farmer.phone ? ` - ${esc(st.farmer.phone)}` : ''}</div>
  <div style="text-align:right"><div class="lbl">Closing balance</div><h2 class="${led.closing_balance > 0 ? 'neg' : 'pos'}">${formatINR(led.closing_balance)}</h2><small>Generated ${esc(formatDate(st.generated_at))}</small></div></div>
  <h3 style="font-size:12px">Jobs billed</h3>
  <table><thead><tr><th>Date</th><th>Job</th><th class="r">Quantity</th><th class="r">Billed</th><th class="r">Paid</th><th class="r">Due</th></tr></thead><tbody>${jobs || '<tr><td colspan="6">No jobs in this period.</td></tr>'}</tbody></table>
  <h3 style="margin-top:18px;font-size:12px">Ledger</h3>
  <table><thead><tr><th>Date</th><th>Entry</th><th class="r">Debit</th><th class="r">Credit</th><th class="r">Balance</th></tr></thead><tbody>
  <tr><td colspan="4"><i>Opening balance</i></td><td class="r">${formatINR(led.opening_balance)}</td></tr>${entries}</tbody></table>
  <p class="note">${esc(st.tax_note)}<br>${esc(st.upi_note)}</p>`)
}

/** Print through a hidden iframe so the page chrome never leaks into the printout ("Save as PDF" in the print dialog). */
export function printHtml(html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(frame)
  const doc = frame.contentWindow.document
  doc.open(); doc.write(html); doc.close()
  const go = () => { frame.contentWindow.focus(); frame.contentWindow.print(); setTimeout(() => frame.remove(), 1500) }
  if (doc.readyState === 'complete') setTimeout(go, 100); else frame.onload = go
}
