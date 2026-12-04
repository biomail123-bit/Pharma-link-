# Deployment

Pharma Link is one Next.js app (all three interfaces) + one Supabase project.

## 1. Supabase
1. Create a project (region: closest to Egypt, e.g. Frankfurt `eu-central-1`).
2. **Database:** open *SQL Editor → New query*, paste `supabase-setup.sql` (all files of `supabase/migrations/` in order, then `supabase/seed.sql`, wrapped in one transaction) and run it once on the empty project.
   Later changes: add a new numbered file to `supabase/migrations/` and run only that file (or use `npx supabase link` + `npx supabase db push`).
3. **API keys** (*Project Settings → API Keys*): copy the project URL, the **publishable** key and the **secret** key.
4. **Auth → URL configuration:** Site URL = your production URL (e.g. `https://pharmalink.example`), add `https://pharmalink.example/reset-password` to *Redirect URLs*.
5. **Auth → Sign In / Providers:**
   - **Email:** enabled (pharmacy & admin staff). Keep *Confirm email* ON in production.
   - **Phone:** enabled (customers). Choose an SMS provider: Twilio, MessageBird, Vonage or Textlocal are built in; any Egyptian SMS gateway can be plugged in with a *Send SMS Auth Hook*. Without a provider, customers cannot log in.
   - Optional while testing: *Test phone numbers & OTPs* lets you log in with a fixed code without sending SMS.
6. **Realtime:** nothing to do. The setup script already adds `orders` and `notifications` to the realtime publication.

## 2. Hosting (Vercel recommended, free tier is enough for the pilot)
1. Import the GitHub repository in Vercel (framework is detected as Next.js).
2. Environment variables (Production + Preview), see `.env.example`:

| Variable | Where it comes from | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → API | no |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | publishable (or legacy anon) key | no (RLS protects data) |
| `SUPABASE_SERVICE_ROLE_KEY` | secret (or legacy service_role) key | **yes, server only** |
| `NEXT_PUBLIC_DEMO_MODE` | `true` shows the demo-data banner | no |

3. Deploy. Add your domain under *Settings → Domains* and set the same domain as Supabase Site URL.

Any Node 20+ host works (`npm ci && npm run build && npm start`).

## 3. After the first deploy
Follow `docs/ADMIN_SETUP.md` to create the first platform admin, then onboard pharmacies (`docs/PHARMACY_ONBOARDING.md`).

## Demo data
`scripts/seed-demo.mjs` creates clearly labelled demo pharmacies, products, customers and orders (`is_demo = true`, names end with "(تجريبية)"). It refuses to run without `CONFIRM_DEMO=yes`. **Do not run it on the production project** unless you want a demo environment; use a separate Supabase project for demos.
