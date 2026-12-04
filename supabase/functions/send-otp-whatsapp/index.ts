// Supabase "Send SMS" auth hook: delivers the customer login code on WhatsApp
// through Meta's WhatsApp Cloud API instead of an SMS provider.
//
// Secrets (Edge Functions > Secrets):
//   SEND_SMS_HOOK_SECRET      the secret Supabase shows when you create the hook (v1,whsec_...)
//   WHATSAPP_TOKEN            Meta access token (permanent System User token in production)
//   WHATSAPP_PHONE_NUMBER_ID  "Phone number ID" from WhatsApp > API Setup
//   WHATSAPP_TEMPLATE         name of the approved Authentication template (default: login_code)
//   WHATSAPP_LANG             template language code (default: ar)
//   GRAPH_API_VERSION         optional, default v23.0
//
// Deploy with "Verify JWT" turned OFF: Supabase Auth signs the request with the
// hook secret (Standard Webhooks), not with a user JWT.
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return fail(405, "Method not allowed");

  const secret = (Deno.env.get("SEND_SMS_HOOK_SECRET") ?? "").replace("v1,whsec_", "");
  const token = Deno.env.get("WHATSAPP_TOKEN");
  const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!secret || !token || !phoneId) return fail(500, "WhatsApp OTP hook is not configured");

  const body = await req.text();
  let user: { phone?: string };
  let sms: { otp?: string };
  try {
    ({ user, sms } = new Webhook(secret).verify(body, Object.fromEntries(req.headers)) as {
      user: { phone?: string };
      sms: { otp?: string };
    });
  } catch {
    return fail(401, "Invalid hook signature");
  }

  const to = (user?.phone ?? "").replace(/\D/g, "");
  const otp = sms?.otp ?? "";
  if (!to || !otp) return fail(400, "Missing phone or code");

  const version = Deno.env.get("GRAPH_API_VERSION") ?? "v23.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: Deno.env.get("WHATSAPP_TEMPLATE") ?? "login_code",
        language: { code: Deno.env.get("WHATSAPP_LANG") ?? "ar" },
        components: [
          { type: "body", parameters: [{ type: "text", text: otp }] },
          // Authentication templates carry a "copy code" button that needs the code too.
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: otp }] },
        ],
      },
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    console.error("WhatsApp send failed", res.status, detail);
    return fail(502, "تعذر إرسال الكود على واتساب، حاول مرة أخرى");
  }
  return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
});
