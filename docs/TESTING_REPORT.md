# Testing report (2026-12-04)

Environment: local Supabase stack (Postgres 17, GoTrue, Realtime, PostgREST via Docker) with the same migrations as production, Next.js production build (`next build && next start`), headless Chrome (Playwright). Demo data from `scripts/seed-demo.mjs`.

## Results
| Suite | What it covers | Result |
|---|---|---|
| `tests/isolation.test.mjs` (node:test, real API, real users) | 15 tests: pharmacy A cannot read/write pharmacy B inventory, staff, subscriptions, inventory log; pending pharmacies hidden; comparison never exposes quantity; admin-only columns guarded; audit log admin-only; full order flow incl. state machine, history, notifications, payments, review; rejection → alternatives; cancel needs reason; inventory timestamp is server-set and logged; offers policy (no Rx); profile privilege escalation blocked | **15 / 15 pass** |
| `tests/e2e/customer.e2e.mjs` | home → area → search → comparison & sorting → add to cart → phone OTP login → checkout (cash) → order pending → pharmacy accepts → customer sees it **live without reload** → cancel with reason → offers tab (sponsored label) → notifications | **pass** (3 runs; the first run right after a database restart failed once while Realtime was still starting, the next runs passed) |
| `tests/e2e/pharmacy.e2e.mjs` | email login → dashboard → new order appears live → mark 1 item unavailable, accept → preparing → ready → customer reports InstaPay transfer → pharmacy confirms money → delivered (DB checked) → inventory price edit (change logged) → settings save → reports → create staff login | **pass** |
| `tests/nearby.test.mjs` (node:test, real API) | Request from the nearest pharmacy: request reaches every nearby pharmacy without customer name/phone; pharmacies cannot read the table directly; other customers cannot see it; first pharmacy to confirm holds it and a second one is refused; customer cannot confirm a pharmacy other than the one shown; customer says no → goes to the remaining pharmacies; pharmacy "not available" and withdraw; max total → automatic confirmation; cancel | **4 / 4 pass** |
| `tests/e2e/nearby.e2e.mjs` | product → "اطلبه من أقرب صيدلية متاحة" → OTP login → send request → pharmacy sees it in «طلبات قريبة» (no customer phone shown) → confirms → customer sees pharmacy name + total → approves → accepted order at that pharmacy with full customer details | **pass** |
| `tests/e2e/admin.e2e.mjs` | pharmacy account refused at admin login → dashboard → approve pending pharmacy (status + trial subscription checked in DB) → suspend without reason refused → record subscription payment → orders, customers, complaints, catalog, promotions, analytics, areas, audit pages load → audit shows the change | **pass** |
| TypeScript (`tsc --noEmit`), ESLint | whole `src/` | clean |
| Database setup script | `supabase-setup.sql` run on an empty database | applies with no errors; also confirmed on the production project (run by the owner in SQL Editor) |

## Not tested / could not be tested here
- **Real SMS delivery**: tested with Supabase test OTP numbers only. Needs an SMS provider configured on the production project.
- **The production Supabase project from this environment**: the build environment cannot reach `*.supabase.co`; the schema was applied by the owner, and the app has not yet been run against it.
- **Barcode scanning with a camera** (BarcodeDetector API): code path written, not exercised in headless Chrome. Manual barcode entry in search is tested indirectly (search by text).
- **Installing the PWA / offline page on a real phone**, push notifications to a closed browser (not implemented: in-app + realtime + browser notifications while the dashboard is open).
- **Load / performance testing** and real Egyptian mobile networks.
- **Password-reset email** (needs SMTP on the production project; Supabase's default mailer is rate-limited).
