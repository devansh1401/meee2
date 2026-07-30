-- Guestbook backend schema for the personal site.
--
-- Privacy model (enforced entirely by this SQL):
--   * The base table `public.guestbook` stores the FULL record for every
--     signature: the real Google display_name and email, even for notes the
--     signer marked anonymous. RLS is enabled and there is NO anon/public
--     SELECT policy, so the anon role can never read raw rows.
--   * The public read surface is the view `public.guestbook_public`, which
--     exposes only id/created_at/message and a computed `name` that collapses
--     to 'Anonymous' when the note is anonymous. The view is a plain
--     (SECURITY DEFINER) view owned by postgres, so it reads the base table
--     with the owner's privileges and bypasses the base table's RLS -- but it
--     only ever selects the safe, non-identifying columns.
--   * The base table has NO select/delete/update policy, so no one can read raw
--     rows, delete, or edit through the API — it is insert-only. Moderation
--     (seeing who's behind an anonymous note, deleting spam) is done from the
--     Supabase dashboard, which uses the service role and bypasses RLS.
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
  user_id      uuid        not null    references auth.users(id) on delete cascade,
  constraint guestbook_message_length_chk
    check (length(trim(message)) between 1 and 280)
);

-- For tables created before avatar_url existed: add it if missing.
alter table public.guestbook add column if not exists avatar_url text;

-- ---------------------------------------------------------------------------
-- Public read view: the ONLY thing anon/authenticated may read.
-- Plain (NOT security_invoker) view => runs as its owner (postgres) and can
-- read the base table past RLS, while exposing only safe columns. The real
-- display_name of an anonymous note is never selected.
-- ---------------------------------------------------------------------------
drop view if exists public.guestbook_public;
create view public.guestbook_public as
  select
    id,
    created_at,
    message,
    case when is_anonymous then 'Anonymous' else display_name end as name,
    -- Anonymous notes expose no avatar (same as name) — keeps them unidentifiable.
    case when is_anonymous then null else avatar_url end as avatar_url
  from public.guestbook
  order by created_at desc;

alter view public.guestbook_public owner to postgres;

-- ---------------------------------------------------------------------------
-- Row Level Security on the base table
-- ---------------------------------------------------------------------------
alter table public.guestbook enable row level security;

-- INSERT: any authenticated user may sign, but only as themselves.
drop policy if exists guestbook_insert_authenticated on public.guestbook;
create policy guestbook_insert_authenticated
  on public.guestbook
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- No SELECT / DELETE / UPDATE policies exist for the base table, so nothing can
-- read raw rows (real names/emails), delete, or edit notes through the API — the
-- base table is effectively insert-only. Moderation (viewing who's behind an
-- anonymous note, deleting spam) is done from the Supabase dashboard, which uses
-- the service role and bypasses RLS. These drops clean up the owner-scoped
-- policies used by an earlier version, if present.
drop policy if exists guestbook_select_owner on public.guestbook;
drop policy if exists guestbook_delete_owner on public.guestbook;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- Everyone reads through the safe view.
grant select on public.guestbook_public to anon, authenticated;

-- Authenticated users may only INSERT (sign the book). No API-level select or
-- delete for anyone — those happen in the dashboard. Revoke select/delete in
-- case an earlier version granted them.
grant insert on public.guestbook to authenticated;
revoke select, delete on public.guestbook from authenticated;

-- Belt-and-suspenders: ensure anon holds no privileges on the base table.
revoke all on public.guestbook from anon;
