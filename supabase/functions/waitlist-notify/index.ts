import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Fired by a Postgres trigger (see migration) whenever a row is inserted
// into public.signups. Sends:
//   1. A confirmation email to the person who signed up
//   2. A notification email to the Intro team
// via the Resend API.
//
// Required secrets (set in Supabase Dashboard -> Edge Functions -> Secrets):
//   RESEND_API_KEY   - your Resend API key
//   NOTIFY_EMAIL     - where internal "someone signed up" alerts go
//   FROM_EMAIL       - verified sender, e.g. hello@bgpstudios.com
//                      (falls back to onboarding@resend.dev for testing --
//                      that address can only deliver to your own Resend
//                      account email until a sending domain is verified)
//   WEBHOOK_SECRET   - shared secret checked against the trigger's header,
//                      so this endpoint can't be spammed by outsiders

function escapeHtml(input: unknown): string {
  const str = String(input ?? "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendEmail(apiKey: string, payload: Record<string, unknown>) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await res.text();
  return { ok: res.ok, status: res.status, body };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405 });
  }

  const expectedSecret = Deno.env.get("WEBHOOK_SECRET");
  const providedSecret = req.headers.get("x-webhook-secret");
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "invalid json" }), { status: 400 });
  }

  const email = typeof payload.email === "string" ? payload.email : null;
  const name = payload.name ?? null;
  const experience = payload.experience ?? null;

  if (!email) {
    return new Response(JSON.stringify({ error: "missing email" }), { status: 400 });
  }

  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  const NOTIFY_EMAIL = Deno.env.get("NOTIFY_EMAIL");
  const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "onboarding@resend.dev";

  if (!RESEND_API_KEY) {
    console.error("RESEND_API_KEY is not set");
    return new Response(JSON.stringify({ error: "email service not configured" }), { status: 500 });
  }

  const results: Record<string, unknown> = {};

  // 1. Confirmation email to the person who signed up
  try {
    const confirm = await sendEmail(RESEND_API_KEY, {
      from: `Intro <${FROM_EMAIL}>`,
      to: [email],
      subject: "You're on the list",
      html: `
        <div style="font-family: Georgia, 'Times New Roman', serif; max-width:480px; margin:0 auto; padding:28px; color:#2B2622; line-height:1.6;">
          <p style="font-size:12px; letter-spacing:2px; text-transform:uppercase; color:#8C7BA6; margin-bottom:24px;">INTRO</p>
          <p style="font-size:19px; font-style:italic;">You don't have to perform to be seen.</p>
          <p>You're on the list. No spam, no countdown, no pressure — just one email when we're ready to open the door.</p>
          <p style="color:#5A5450; font-size:13px; margin-top:32px;">— The Intro Team<br>A BGP Studios project</p>
        </div>
      `,
    });
    results.confirmation = confirm;
  } catch (err) {
    console.error("confirmation email failed", err);
    results.confirmation = { ok: false, error: String(err) };
  }

  // 2. Internal notification email
  if (NOTIFY_EMAIL) {
    try {
      const notify = await sendEmail(RESEND_API_KEY, {
        from: `Intro Waitlist <${FROM_EMAIL}>`,
        to: [NOTIFY_EMAIL],
        subject: `New waitlist signup: ${email}`,
        html: `
          <div style="font-family: -apple-system, sans-serif; max-width:520px;">
            <p><strong>Email:</strong> ${escapeHtml(email)}</p>
            ${name ? `<p><strong>Name:</strong> ${escapeHtml(name)}</p>` : ""}
            ${experience ? `<p><strong>Answer:</strong> ${escapeHtml(experience)}</p>` : "<p><em>No answer provided.</em></p>"}
          </div>
        `,
      });
      results.notification = notify;
    } catch (err) {
      console.error("notification email failed", err);
      results.notification = { ok: false, error: String(err) };
    }
  } else {
    results.notification = { ok: false, error: "NOTIFY_EMAIL not set" };
  }

  return new Response(JSON.stringify({ ok: true, results }), {
    headers: { "Content-Type": "application/json" },
  });
});
