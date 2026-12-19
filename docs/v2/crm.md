# CRM: fields, request inbox, groups, farmer profile

App `backend/crm`, pages `InboxPage`, `FarmerDetailPage` (`/farmers/:id`), components `src/components/crm/`, API `src/services/crm.js`.
All demo data is synthetic (`python manage.py seed_crm`, run after `seed_demo`, safe to repeat).

## What it does
- **Fields** (`/fields/`): a farmer's saved fields. Stores the area as the farmer said it (`original_area` + `original_unit`) and a snapshot
  `conversion_factor_used` and `declared_acres` computed in `crm.services.snapshot_field_area` (Decimal). Editing `LandUnit.acres_per_unit`
  later never changes stored fields, bookings or invoices; the snapshot is rewritten only if the area/unit/village of that field is edited.
  `DistrictLandUnit(district, unit, acres_per_unit)` overrides the factor when the field's village is in that district
  (`GET /fields/convert/?area=&unit=&village=` previews it). Crop history: `/crop-records/` (unique per field/season/year).
  `geometry` is accepted as optional GeoJSON; map drawing and `mapped_acres` belong to the `geo` app (read-only here).
- **Request inbox** (`/requests/`): `BookingRequest` with source (phone/missed call/WhatsApp/walk-in/village rep/group), status
  new/follow_up/contacted/converted/closed, optional farmer (a known 10-digit phone auto-links). Missed calls need only a phone.
  `RequestEvent` is the timeline (created, status changes, notes, conversion). `GET /requests/counts/` gives per-status counts and open missed calls.
  `POST /requests/{id}/convert/` creates the booking through `bookings.services.create_booking` (no retyping; creates the farmer from
  name+phone+village if unknown; "8 bigha" for an acre-billed service converts with the district-aware factor). A request converts once:
  a second call returns 409 `already_converted`. Filter `?open=true` = still needs action.
- **Farmer groups** (`/farmer-groups/`): members, representative, `GroupRate` (agreed unit price per service, valid from/to).
  `POST /farmer-groups/{id}/book/` creates one booking per member quantity; the group's rate valid on that date is copied onto each
  booking as `agreed_rate` (same snapshot rule as list prices, never retroactive). Group requests convert through the same service.
- **Confirmation message** `GET /bookings/{id}/confirmation-message/?lang=hi|en`: text rendered from the booking (reference, farmer, service,
  scheduled/requested date, estimated cost) plus a `wa.me/91<phone>` link. It is always a draft (`sent: false`, "Draft - not sent");
  the UI offers Copy and Open in WhatsApp. Nothing is sent by the server.
- **Farmer profile** `GET /farmers/{id}/profile/`: fields, bookings, payments, dues, group memberships, requests and a timeline from real rows.

## Permissions
Requests, groups, district units, profile and messages are manager-only (403 for operators). Fields/crop records are read-only for operators and
limited to fields of jobs assigned to them (queryset filter).

## Shared-file edits
`bookings/services.py::create_booking` gained optional `agreed_rate=None, field=None` (backward compatible).
`components/bookings/BookingFormDialog.jsx` gained optional `initialFarmerId`. `FarmersPage.jsx` rows now open `/farmers/:id`.

## Demo
Seed gives coordinates for the 10 villages, fields for about 70% of farmers (1-3 each, soybean/wheat/gram) with crop history, 3 groups
(Sanwer group has a 10% season rate), 12 requests in all statuses incl. 3 missed calls. Try: Inbox > Convert on the Seed Drill request
(8 bigha becomes 2 acres), then Message > Hindi; Groups > Book for group; open a farmer profile.

## Limitations
- No message is sent anywhere (no WhatsApp API); phone is normalised to India +91 only.
- Group-rate windows are not checked for overlap (latest `valid_from` wins).
- Quantity-unit conversion from caller words only recognises configured land units (acre, bigha, hectare); other text is taken as the service unit.
- The Khata tab is a link slot to `/khata?farmer=<id>`; ledger content belongs to the finance module.
- Breadcrumb title of `/farmers/:id` still reads "Farmers" (constants.js not edited).
