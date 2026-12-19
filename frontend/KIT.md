# KrishiFlow frontend

## Frontend kit (for page builders)

Replace ONLY your page file in `src/pages/` (default export). Routes, nav entries and placeholders already exist. Import UI from the barrel: `import { Button, Dialog, ... } from '../components/ui'`.
Dev: `cd frontend && npm install && npm run dev -- --port 5180` (proxies `/api` to http://localhost:8010). Login: `manager` / `Krishi@123`.

### Components (`src/components/ui`)
- `Button` props: `variant` primary|accent|secondary|ghost|danger|link, `size` sm|md|lg|icon, `loading`, `icon` (node). Icon-only buttons need `aria-label`. `buttonVariants({variant,size})` gives the class string for `<Link>`.
- `Field` `{label, error, hint, required}` wraps ONE control (`Input`/`Select`/`Textarea`) and injects id/aria; shows the error text in red.
- `Input`, `Textarea`, `Select` (native): all take `error` (bool, set by Field). Select takes `options=[{value,label}]` + `placeholder` or `<option>` children. `Label` standalone.
- `Badge` `{tone: neutral|brand|success|warning|danger|info, dot}`; `StatusBadge` `{kind: 'booking'|'invoice'|'equipment', status}` (labels/colours from `utils/constants.js`).
- `Dialog` `{open, onOpenChange, title, description, size: sm|md|lg|xl, footer}` modal with scrolling body. `Drawer` `{open, onOpenChange, title, description, width: md|lg|xl, actions}` right slide-over. `ConfirmDialog` `{open, onOpenChange, title, description, confirmLabel, tone: danger|primary, loading, onConfirm}`.
- `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent {align}`, `DropdownMenuItem {onSelect, danger, icon}`, `DropdownMenuLabel`, `DropdownMenuSeparator` (radix). Trigger needs `aria-label` when icon-only.
- `Tabs` `{tabs:[{value,label,count?}], value, onChange}` underline tabs; you render the panel.
- `Table`(scroll wrapper), `THead`, `TBody`, `Tr {onClick}`, `Th {sortKey, sort:{key,dir}, onSort, align}`, `Td {numeric|align="right"}`. Hide the table on mobile and render cards when it has many columns (`hidden md:block` / `md:hidden`).
- `Pagination` `{page, count, pageSize, onPageChange}` (server-side; `count` = API `count`).
- `Panel` `{title, caption, action, flush}` the standard bordered white surface (`flush` removes padding, use for tables). `PageHeader` `{title, description, actions, eyebrow}`. `KpiStat` `{label, value, hint, tone: danger|warning|success, loading, size: md|lg}`.
- `Skeleton {className}`, `SkeletonRows {rows}`, `Spinner`, `EmptyState {icon, title, description, action}`, `ErrorState {message, onRetry}`, `Furrow` (decorative SVG motif; parent must be `relative overflow-hidden`; colour via text-* class).
- Toasts: `import { toast } from 'sonner'` then `toast.success('Saved')`, `toast.error(errorMessage(err))`. `<Toaster/>` is already mounted.

### Hooks (`src/hooks`)
- `useAsync(fetcher, deps, {enabled})` -> `{data, loading, error, reload}`. `reload({silent:true})` refetches without the skeleton. Pass changing params in `deps`, e.g. `useAsync(() => listBookings(params), [JSON.stringify(params)])`. Alias `useApi`.
- `useDebounce(value, ms=300)`, `useLocalStorage(key, initial)`, `useMediaQuery(query)`, `useIsDesktop()`.
- `useAuth()` (from `services/auth`) -> `{user, role, isManager, login, logout}`. Operators (`isManager === false`) are read-only: hide create/edit buttons for them.

### Utils (`src/utils`)
- `cn(...classes)`. `format.js`: `formatINR(n)`, `formatNumber`, `formatDate(iso)` "19 Dec 2026", `formatTime(iso)` "14:30" (Asia/Kolkata), `formatDateTime`, `formatClock('06:00:00')`, `formatRelative`, `todayISO()`, `hourOfDay(iso)`, `initials(name)`, `pluralize(n,'job')`.
- `errors.js`: `errorMessage(err)` (API message), `errorCode(err)` (e.g. 'no_capacity', 'overpayment', 'invalid_transition'), `fieldErrors(err)` -> `{field: msg, _form: msg}` for validation errors.
- `constants.js`: `BOOKING_STATUS`, `INVOICE_STATUS`, `EQUIPMENT_STATUS` (`{key: {label, tone}}`), `EQUIPMENT_CATEGORIES` (key -> label), `BILLING_UNITS`, `PAYMENT_METHODS`, `CHART_COLORS`, `NAV_GROUPS`, `PAGE_TITLES`.

### Services (`src/services`) - all return plain data (response body); errors throw axios errors
- `farmers.js`: listFarmers(params) [paginated], getFarmer, createFarmer, updateFarmer(id,data), deactivateFarmer, reactivateFarmer
- `villages.js`: listVillages(), listLandUnits()   (arrays)
- `equipment.js`: listEquipment(params), getEquipment, createEquipment, updateEquipment(id,data)   (array)
- `operators.js`: listOperators, getOperator, createOperator, updateOperator   (array)
- `serviceCatalog.js`: listServices(), updateService(id,data)   (array)
- `bookings.js`: listBookings(params) [paginated], getBooking, createBooking, updateBooking, estimateBooking(serviceId, quantity), scheduleBooking(id, startISO?), startBooking(id,{meter_start}), completeBooking(id,data), cancelBooking(id)
- `scheduling.js`: listReservations({date_from,date_to,equipment,operator,booking}) (array), autoAllocate(bookingIds?)
- `invoices.js`: listInvoices(params) [paginated], getInvoice, invoiceSummary(), recordPayment(id,{amount,method,reference?,paid_at?})
- `dashboard.js`: getDashboard()
- `api.js`: axios instance (`baseURL /api/v1`, bearer token + single-flight refresh on 401). Use it directly only if a service is missing.

### Example: form in a dialog with API error mapping
```jsx
import { useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../components/ui'
import { createFarmer } from '../services/farmers'
import { errorMessage, fieldErrors } from '../utils/errors'

function AddDialog({ open, onOpenChange, onSaved }) {
  const [form, setForm] = useState({ name: '', phone: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    try {
      await createFarmer(form)
      toast.success('Farmer added')
      onOpenChange(false); onSaved()               // parent calls reload()
    } catch (err) {
      const fe = fieldErrors(err)                  // {name: '...', _form: '...'}
      setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add farmer"
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
               <Button type="submit" form="farmer-form" loading={saving}>Save</Button></>}>
      <form id="farmer-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" error={errors.name} required><Input value={form.name} onChange={set('name')} /></Field>
        <Field label="Phone" error={errors.phone}><Input value={form.phone} onChange={set('phone')} inputMode="tel" /></Field>
      </form>
    </Dialog>
  )
}
```
Complete real examples: `src/pages/FarmersPage.jsx`, `src/components/farmers/FarmerFormDialog.jsx`, `FarmerDrawer.jsx`.

### Design rules
- Palette (Tailwind): `forest` (brand, sidebar, primary buttons), `leaf`, `canvas` (page bg `bg-canvas`), `harvest` (amber accent, focus ring), `ink` (+`ink-soft`, `ink-muted`, `ink-faint`), `stone-*` (warm greys, borders `border-stone-200`), semantic `success|warning|danger|info` each with `-soft` bg and `-border`. Small text uses `text-ink-muted` or darker; never `leaf` for small text.
- Type: Manrope = `font-display` (headings, KPI numbers via `font-kpi`), Inter = body. Money and quantities: `num` (tabular-nums) or `Td numeric`. Section captions: `micro-label` (uppercase, tracked).
- Radius 6-8px (`rounded`, `rounded-md`); surfaces = `Panel` (1px border, no shadow). Shadows only on floating layers (dialogs, menus). Spacing: page padding handled by the shell; use `space-y-6` between sections, `gap-4` in grids, `p-4` inside panels, `px-4 py-3` table cells.
- Touch targets >= 40px (`h-10`). Icons: lucide, monochrome, `h-4 w-4`. Animations <= 200ms, already reduced-motion safe. Layout must not overflow at 390px: use `min-w-0`, wrap tables in `Table`, stack on mobile (`grid-cols-1 md:grid-cols-2`).
- Money: ALWAYS `formatINR`. Dates: `formatDate`/`formatTime` (never `toLocaleString` directly).
