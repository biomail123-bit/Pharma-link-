# Known limitations of the MVP

- **Payments** are recorded, not processed: cash on delivery, InstaPay and wallet go directly to the pharmacy; the pharmacy confirms receipt by hand. No gateway, no refunds in-app, no automatic verification of transfers.
- **Delivery** is done by the pharmacy (own staff or a contracted company). No driver app, no live GPS tracking; the customer sees status updates and the pharmacy's phone number.
- **Inventory** is manual (per-product edit and "confirm unchanged"); no POS integration and no Excel bulk upload yet (offered, not approved). Customers always see last-update time, and availability is only confirmed when the pharmacy accepts.
- **Notifications**: in-app list + realtime updates + sound/browser notification while the pharmacy dashboard is open. No web push when the app is closed, no WhatsApp/SMS order notifications.
- **Customer login** needs an SMS provider on Supabase (cost per SMS). Staff use email + password.
- **Prescriptions** are never uploaded or stored; the pharmacist checks the original at hand-over. No promotions on prescription/controlled products (enforced in the database).
- **Reports** use calendar dates in UTC inside the database; around midnight Cairo time a few orders can fall on the neighbouring day.
- **Subscriptions**: invoices are not generated; payments are recorded manually and extend the period one month. Status refresh (trial ended / past due) is a button, not a scheduled job (can be scheduled later with Supabase Cron).
- **Distance sorting** uses straight-line distance from the browser's location and pharmacies that have coordinates; pharmacies without coordinates sort last.
- **Search** is trigram/substring on Arabic + English names, ingredient, brand and barcode; no spelling correction across Arabic letter variants beyond what trigram similarity gives.
- **Legal texts** (terms, privacy) are a starting draft and must be reviewed by a lawyer before public launch.
- Account deletion is by request to support (no self-service button yet).
