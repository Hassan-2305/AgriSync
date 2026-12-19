# Phase 2 Roadmap (deliberately NOT implemented in Phase 1)

Live weather API and rainfall-triggered scheduling · advanced breakdown recovery and farmer re-notification · offline PWA
sync for operators · GPS field-boundary measurement · voice-assisted booking · WhatsApp / SMS integration (incl. Hindi booking
confirmations) · group / sarpanch bookings and group rates · detailed spare-parts inventory · full preventive-maintenance
workflow · diesel/fuel expense tracking per job · operator payroll · subsidy (40% harvester) tracking · machine profitability
analytics and EMI tracking · small-tool deposit, check-in/out condition and late-fee workflow · harvest-based credit agreements ·
route optimisation and village travel time (`Village.distance_km` is stored but unused) · external payment gateways ·
native mobile apps · multi-day jobs · fully automatic (no-approval) straw-reaper booking after harvest.

Phase 1 schema notes for extension: `Booking.needed_by` already acts as a hard deadline; `Reservation` is resource-agnostic
(add a `vehicle`/`tool` FK later); `Service.required_categories` / `operator_skill` drive allocation without code changes.
