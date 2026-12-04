# Platform admin setup

## Create the first super admin
1. Supabase → *Authentication → Users → Add user → Create new user*: email + strong password, tick *Auto Confirm User*.
2. *SQL Editor*, run (replace the email):
```sql
insert into public.platform_admins (user_id, role)
select id, 'super_admin' from auth.users where email = 'you@example.com';
update public.profiles set full_name = 'اسمك' where email = 'you@example.com';
```
3. Log in at `/admin/login`.

Roles:
- `super_admin`: everything (approve/suspend pharmacies, subscriptions, catalog, offers, areas, cancel orders).
- `support`: read-only on the network plus handling complaints. Add with the same SQL using `'support'`.

## First-day checklist
1. **Areas** (`/admin/areas`): add the pilot city and its areas (the 27 governorates are preloaded). Only *active* areas are shown to customers and pharmacies.
2. **Plans** (`/admin/subscriptions`): Basic 199, Professional 349, Premium 499 EGP / month, 30-day trial. Adjust prices if needed.
3. **Catalog** (`/admin/catalog`): add the most common products (Arabic + English name, strength, form, pack, barcode, regulatory class). Pharmacies can also suggest products; they appear to customers only after you approve them.
4. **Pharmacies**: approve registrations from `/pharmacy/register` or create them yourself (*+ إضافة صيدلية يدويًا*). Check the license before approving. The first approval starts a free trial.
5. Set `NEXT_PUBLIC_DEMO_MODE=false` once real pharmacies are live.

## Routine
- Daily: pending pharmacies, open complaints, draft offers (badges in the sidebar), pending products.
- Monthly: record subscription payments (each payment extends the period one month); click *تحديث الحالات* to move ended trials / unpaid periods to past-due or expired.
- Every sensitive change is in `/admin/audit` (written by database triggers, not editable).
