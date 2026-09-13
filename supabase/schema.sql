-- Guestbook backend schema for the personal site.
--
-- How it works:
--   * Anyone can leave a note — no sign-in. A note is just a message and an
--     optional name; leave the name blank and it shows as 'Anonymous'.
--   * Writes do NOT go through this API. The base table has no insert policy and
--     no grants, so the public anon key cannot write to it at all. The only way
--     in is the `sign-guestbook` Edge Function, which verifies a Cloudflare
--     Turnstile token first and then inserts with the service role. That is what
--     makes the bot check meaningful — bypassing the widget is not possible,
--     because the table itself refuses direct inserts.
--   * Reads go through the `guestbook_public` view, which is the only thing the
--     public may select.
--   * Nothing is ever auto-deleted; the site just displays the latest N. Delete
--     spam yourself from the Supabase dashboard, which bypasses RLS.
--
-- Safe to paste into the Supabase SQL editor; re-runnable.

-- ---------------------------------------------------------------------------
-- Base table
-- ---------------------------------------------------------------------------
create table if not exists public.guestbook (
  id           uuid        primary key default gen_random_uuid(),
  created_at   timestamptz not null    default now(),
  message      text        not null,
  display_name text,
  email        text,
  avatar_url   text,
  is_anonymous boolean     not null    default false,
  user_id      uuid,
  constraint guestbook_message_length_chk
    check (length(trim(message)) between 1 and 280)
);

-- Migrations for tables created by earlier versions of this file.
alter table public.guestbook add column if not exists avatar_url text;
-- Sign-in is gone, so there's no auth user behind a note any more.
alter table public.guestbook alter column user_id drop not null;
do $$
begin
  if exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'guestbook_user_id_fkey'
      and table_name = 'guestbook'
  ) then
    alter table public.guestbook drop constraint guestbook_user_id_fkey;
  end if;
end $$;

-- Keep names short and tidy.
alter table public.guestbook drop constraint if exists guestbook_display_name_length_chk;
alter table public.guestbook add constraint guestbook_display_name_length_chk
  check (display_name is null or length(display_name) <= 60);

-- ---------------------------------------------------------------------------
-- Public read view: the ONLY thing the public may read.
-- Plain (NOT security_invoker) view => runs as its owner (postgres) and can
-- read the base table past RLS, while exposing only safe columns. A blank name
-- becomes 'Anonymous'; the raw email / user_id are never selected.
-- ---------------------------------------------------------------------------
drop view if exists public.guestbook_public;
create view public.guestbook_public as
  select
    id,
    created_at,
    message,
    coalesce(nullif(trim(display_name), ''), 'Anonymous') as name
  from public.guestbook
  order by created_at desc;

alter view public.guestbook_public owner to postgres;

-- ---------------------------------------------------------------------------
-- Row Level Security on the base table
-- ---------------------------------------------------------------------------
alter table public.guestbook enable row level security;

-- No policies at all: with RLS on and nothing granted, the anon/authenticated
-- roles can neither read nor write the base table. The Edge Function uses the
-- service role, which bypasses RLS. These drops clean up policies from earlier
-- versions of this file (Google-sign-in era).
drop policy if exists guestbook_insert_authenticated on public.guestbook;
drop policy if exists guestbook_select_owner on public.guestbook;
drop policy if exists guestbook_delete_owner on public.guestbook;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- Everyone reads through the safe view.
grant select on public.guestbook_public to anon, authenticated;

-- Nobody writes or reads the base table over the API. Inserts happen only in
-- the Edge Function via the service role.
revoke all on public.guestbook from anon, authenticated;
