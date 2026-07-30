# Guestbook — Supabase setup

The guestbook uses a Supabase Postgres database plus Supabase's built-in Google
auth. Follow these steps once to stand up the backend, then wire the env vars
into the site.

## 1. Create a Supabase project

1. Go to <https://supabase.com>, sign in, and create a new (free-tier is fine)
   project.
2. Pick a strong database password and a region close to you.

## 2. Apply the schema

1. In the Supabase dashboard open **SQL Editor** → **New query**.
2. Paste the entire contents of [`schema.sql`](./schema.sql) and run it.
3. It is safe to re-run: the script drops/recreates the view and policies and
   uses `create table if not exists`.

This creates the `public.guestbook` table (RLS on, no anon read), the public
read view `public.guestbook_public`, the RLS policies, and the grants.

## 3. Enable Google auth

### 3a. Create a Google OAuth client

1. Open the [Google Cloud Console](https://console.cloud.google.com/), create
   (or reuse) a project.
2. **APIs & Services → OAuth consent screen**:
   - User type: **External**.
   - Add only the **non-sensitive** scopes `openid`, `email`, `profile`.
   - Publish the app: set the consent screen to **In production**. Because only
     these basic, non-sensitive scopes are requested, no Google verification is
     required and users will NOT see the "unverified app" warning.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Under **Authorized redirect URIs**, add Supabase's callback URL. Find it in
     Supabase under **Authentication → Providers → Google**; it looks like:
     `https://<your-project-ref>.supabase.co/auth/v1/callback`.
   - Save, then copy the generated **Client ID** and **Client secret**.

### 3b. Turn it on in Supabase

1. In Supabase go to **Authentication → Providers → Google**.
2. Enable the provider and paste the **Client ID** and **Client secret** from
   the step above.
3. Save.

## 4. Env vars for the site

The app reads two public env vars — copy them into your `.env`
(see the app's `.env.example`):

| Variable | Where to find it |
| --- | --- |
| `PUBLIC_SUPABASE_URL` | Supabase → **Project Settings → API** → Project URL |
| `PUBLIC_SUPABASE_ANON_KEY` | Supabase → **Project Settings → API** → `anon` public key |

The `anon` key is safe to ship in the browser: Row Level Security (from
`schema.sql`) is what actually protects the data.

## 5. Privacy model (how it's enforced)

- The base `public.guestbook` table has RLS enabled with **only an INSERT
  policy** — no select/delete/update for anyone via the API, so the public
  `anon` key can never read raw rows (real names/emails/avatars).
- The public site reads only `public.guestbook_public`, a definer view that
  exposes just `id`, `created_at`, `message`, a `name` that becomes `Anonymous`
  for anonymous notes, and an `avatar_url` that is null for anonymous notes.
- **Moderation is done from the Supabase dashboard** (Table Editor), which uses
  the service role and bypasses RLS. That's where you delete spam and see the
  real name/email behind an anonymous note. There are deliberately no owner
  powers in the browser.
