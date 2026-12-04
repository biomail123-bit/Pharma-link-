# فارما لينك — Pharma Link

Marketplace MVP for independent Egyptian pharmacies: customers compare price, availability and inventory freshness across nearby pharmacies and order for delivery or pickup; pharmacies manage orders and inventory; the platform team manages pharmacies, subscriptions, catalog, offers and complaints.

Three interfaces, one Next.js app, one Supabase (PostgreSQL) database:

| Interface | Path | Login |
|---|---|---|
| Customer PWA (Arabic, RTL, mobile first) | `/` | phone number + SMS code |
| Pharmacy dashboard | `/pharmacy` | email + password |
| Platform admin | `/admin` | email + password |

Security is enforced in the database (Row Level Security + `SECURITY DEFINER` functions), not only in the UI: a pharmacy can never read another pharmacy's inventory, orders or staff.

## Stack
Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · Supabase (Postgres, Auth, Realtime) · TypeScript.

## Quick start (local)
```bash
npm install
npx supabase start                         # needs Docker
cp .env.example .env.local                 # fill with the values `supabase start` prints
set -a; . ./.env.local; set +a
CONFIRM_DEMO=yes node scripts/seed-demo.mjs   # optional demo data (clearly labelled)
npm run dev
```

## Database
`supabase/migrations/` holds the full schema, policies and functions; `supabase/seed.sql` holds base data (governorates, categories, plans).

## Tests
```bash
set -a; . ./.env.local; set +a
node --test tests/*.test.mjs                       # 15 API-level security & order-flow tests
CHROME=/path/to/chrome node tests/e2e/customer.e2e.mjs   # browser end-to-end (app must be running)
CHROME=/path/to/chrome node tests/e2e/pharmacy.e2e.mjs
CHROME=/path/to/chrome node tests/e2e/admin.e2e.mjs
```

Deployment, admin setup and the pharmacy onboarding guide are in `docs/`.

## Two ways to order
1. **Choose a pharmacy yourself**: compare prices on the product page, add to cart, checkout (`place_order`).
2. **Request from the nearest available pharmacy** (`/request`, migration 07): the request goes to every active pharmacy that serves the area and accepts the payment method, without the customer's name, phone or address. The first pharmacy to confirm availability and prices holds it (`offer_on_request`, row lock). The customer sees that pharmacy's name and the final total and approves with one tap (`respond_to_request_offer`), which creates an already-accepted order. Saying no, or a pharmacy saying "not available" (`decline_request`), passes it to the remaining pharmacies. An optional maximum total confirms automatically when every item is available and the total is within it. Requests expire after 2 hours. Pharmacies see these under **طلبات قريبة**.

Existing production database: run `supabase/migrations/20261204000007_nearby_requests.sql` once in the SQL Editor.
