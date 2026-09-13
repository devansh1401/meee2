// Browser Supabase client for the guestbook.
//
// The site must build with NO env vars set, so we guard against missing config:
// createClient is fed harmless placeholder strings when the real vars are
// absent, which keeps it from throwing during island SSR / build. Components
// read `isGuestbookConfigured` to show a graceful "not configured yet" state
// instead of trying to talk to a fake backend.
//
// Reads go straight to the public view with this key. Writes don't happen here
// at all — they go to the `sign-guestbook` Edge Function, which checks the
// Turnstile token first (see supabase/functions/sign-guestbook).
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.PUBLIC_SUPABASE_URL;
const anonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

/** Cloudflare Turnstile site key — public by design. */
export const TURNSTILE_SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY ?? "";

/** True only when everything the guestbook needs is present. */
export const isGuestbookConfigured = Boolean(url && anonKey && TURNSTILE_SITE_KEY);

/** Endpoint + key for the write path (the Edge Function). */
export const SIGN_ENDPOINT = url ? `${url}/functions/v1/sign-guestbook` : "";
export const SUPABASE_ANON_KEY = anonKey ?? "";

// Fall back to a syntactically valid placeholder URL + key so createClient
// never throws when env is missing. Guard on isGuestbookConfigured before any
// real request.
export const supabase = createClient(
  url || "https://placeholder.supabase.co",
  anonKey || "placeholder-anon-key",
);
