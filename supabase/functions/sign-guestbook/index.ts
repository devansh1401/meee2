// sign-guestbook — the only way a note gets into the guestbook.
//
// The base table refuses inserts from the public key (see schema.sql), so every
// signature has to come through here. This verifies the visitor's Cloudflare
// Turnstile token first, which is what keeps bots out now that there's no
// sign-in, then writes the row with the service role.
//
// Deploy:  npx supabase functions deploy sign-guestbook
// Secrets: npx supabase secrets set TURNSTILE_SECRET_KEY=...
//          (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the
//           platform automatically.)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.48.1";

const MAX_MESSAGE = 280;
const MAX_NAME = 60;
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// The site is served from another origin, so the browser preflights this.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  let payload: { name?: unknown; message?: unknown; token?: unknown };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }

  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  const name = typeof payload.name === "string" ? payload.name.trim().slice(0, MAX_NAME) : "";
  const token = typeof payload.token === "string" ? payload.token : "";

  if (!message || message.length > MAX_MESSAGE) {
    return json({ error: "message must be 1–280 characters" }, 400);
  }
  if (!token) return json({ error: "missing verification" }, 400);

  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) {
    console.error("TURNSTILE_SECRET_KEY is not set");
    return json({ error: "server misconfigured" }, 500);
  }

  // Ask Cloudflare whether this token is real. Passing the visitor's IP lets
  // Turnstile factor it into the decision.
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  const ip = req.headers.get("CF-Connecting-IP") ?? req.headers.get("x-forwarded-for");
  if (ip) form.append("remoteip", ip.split(",")[0].trim());

  let verified = false;
  try {
    const res = await fetch(VERIFY_URL, { method: "POST", body: form });
    const outcome = await res.json();
    verified = outcome?.success === true;
    if (!verified) console.warn("turnstile rejected", outcome?.["error-codes"]);
  } catch (err) {
    console.error("turnstile verify failed", err);
    return json({ error: "couldn't verify — try again" }, 502);
  }
  if (!verified) return json({ error: "verification failed" }, 403);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { error } = await supabase.from("guestbook").insert({
    message,
    // Blank name is stored as null; the view renders it as "Anonymous".
    display_name: name || null,
    is_anonymous: !name,
  });

  if (error) {
    console.error("insert failed", error);
    return json({ error: "couldn't save your note" }, 500);
  }

  return json({ ok: true }, 201);
});
