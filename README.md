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
