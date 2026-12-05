# Customer login code on WhatsApp

Customers sign in with their phone number. Supabase Auth generates the code and,
through the **Send SMS hook**, hands it to `supabase/functions/send-otp-whatsapp`,
which sends it as a WhatsApp Authentication template via Meta's WhatsApp Cloud API.
The app code (`signInWithOtp` / `verifyOtp`) is unchanged.

Why: an SMS to an Egyptian number costs about $0.40 on Twilio, a WhatsApp
authentication message about $0.0036 (Meta rates from 2026-10-01).

## Meta
1. Create an app at developers.facebook.com/apps with the WhatsApp use case.
2. WhatsApp > API Setup: note the **Phone number ID** and a token. The test number
   can message up to 5 verified recipients; add your own number there to test.
   For production add a real number (a SIM never used on WhatsApp) and create a
   permanent System User token with `whatsapp_business_messaging`.
3. WhatsApp Manager > Message templates: create an **Authentication** template
   named `login_code`, language Arabic (`ar`), with a "Copy code" button.

## Supabase
1. Authentication > Sign In / Providers > Phone: enable.
2. Edge Functions > Deploy new function > Via editor: name `send-otp-whatsapp`,
   paste `index.ts`, deploy, then turn **Verify JWT off** for it.
3. Authentication > Hooks > Send SMS hook > HTTPS:
   `https://<project-ref>.supabase.co/functions/v1/send-otp-whatsapp`, generate the secret.
4. Edge Functions > Secrets: `SEND_SMS_HOOK_SECRET`, `WHATSAPP_TOKEN`,
   `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` (`login_code`), optional `WHATSAPP_LANG` (`ar`).

Failures are logged in the function's Logs tab with Meta's error message.
Later: add a local Egyptian SMS gateway as fallback for numbers without WhatsApp
(needs NTRA sender ID registration).
