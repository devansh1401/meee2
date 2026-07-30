// Browser Supabase client for the guestbook.
//
// The site must build with NO env vars set (credentials aren't wired up yet),
// so we guard against missing config: createClient is fed harmless placeholder
// strings when the real vars are absent, which keeps it from throwing during
// island SSR / build. Components read `isSupabaseConfigured` to show a graceful
// "not configured yet" state instead of trying to talk to a fake backend.
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.PUBLIC_SUPABASE_URL;
const anonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

/** True only when both real credentials are present. */
export const isSupabaseConfigured = Boolean(url && anonKey);

// Fall back to a syntactically valid placeholder URL + key so createClient
// never throws when env is missing. Guard on isSupabaseConfigured before any
// real request.
export const supabase = createClient(
  url || "https://placeholder.supabase.co",
  anonKey || "placeholder-anon-key",
);
