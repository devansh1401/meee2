# Guestbook — setup

No sign-in: anyone can leave a note with an optional name. Bots are kept out by
Cloudflare Turnstile, checked server-side in a Supabase Edge Function. Do these
once.

## 1. Supabase project + schema

1. Create a (free-tier) project at <https://supabase.com>.
2. **SQL Editor → New query** → paste all of [`schema.sql`](./schema.sql) → Run.
   Safe to re-run; it also migrates a database created by earlier versions.

This creates `public.guestbook` (RLS on, **no** policies or grants — nothing can
read or write it over the API) and the `public.guestbook_public` view, which is
the only thing the public may read.

## 2. Cloudflare Turnstile keys

1. <https://dash.cloudflare.com> → **Turnstile** → **Add site** (free).
2. Widget mode: **Invisible**. Add your hostnames: `devanshk.xyz`, your
   `*.vercel.app` domain, and `localhost` for development.
3. Copy the **Site key** (public) and the **Secret key** (keep private).

## 3. Deploy the Edge Function

The function is the only route that can write a note — it verifies the Turnstile
token, then inserts with the service role.

```sh
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set TURNSTILE_SECRET_KEY=<your turnstile SECRET key>
npx supabase functions deploy sign-guestbook
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected by the platform — do
not set them yourself, and never put the service role key in the site's env.

## 4. Env vars for the site

Copy into `.env` locally, and add the same three in **Vercel → Settings →
Environment Variables** (then redeploy):

| Variable | Where to find it |
| --- | --- |
| `PUBLIC_SUPABASE_URL` | Supabase → **Project Settings → API** → Project URL |
| `PUBLIC_SUPABASE_ANON_KEY` | Supabase → **Project Settings → API** → `anon` public |
| `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare → Turnstile → your site → **Site key** |

All three are public by design. The guestbook shows a "warming up" placeholder
until every one of them is set.

## 5. How it holds up

- **Bots:** every insert requires a fresh Turnstile token, verified by Cloudflare
  inside the Edge Function.
- **No bypass:** the table has no insert grant, so posting straight to the REST
  API with the anon key fails. The Edge Function is the only door.
- **No wipe:** notes are never auto-deleted. The page shows the most recent 50;
  everything else stays in the table.
- **Moderation:** delete anything unwanted from the Supabase **Table Editor**,
  which uses the service role and bypasses RLS.
- **Still possible:** a determined human can hand-post junk or type someone
  else's name. Turnstile stops automation, not people.
