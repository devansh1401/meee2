// Guestbook island (mounted client:load).
//
// A little message thread: everyone's notes stack oldest → newest, and a pill
// composer sits at the bottom (Messages-style). Signed-in visitors leave a note
// with an optional "post anonymously" toggle.
//
// The client only ever reads the public `guestbook_public` view (which hides the
// identity of anonymous notes) and inserts into the base table. Moderation
// (deleting notes, seeing who's behind an anonymous note) is done from the
// Supabase dashboard — there are deliberately no owner powers in the browser.
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "../lib/supabase";

const MAX_LEN = 280;

type Note = {
  id: string;
  created_at: string;
  message: string;
  name: string;
  avatarUrl?: string | null;
};

// Soft, warm palette for fallback initial avatars — picked deterministically so
// the same name always gets the same colour.
const AV_COLORS = ["#c9a898", "#9bb3c9", "#a7c1a0", "#cbb894", "#bda6c6", "#8fbcae"];
function colorFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

function timeTitle(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

// A round avatar: real photo when we have one, else a coloured initial, else a
// neutral circle for anonymous / unknown signers.
function Avatar({ name, url }: { name: string; url?: string | null }) {
  const anon = !name || name === "Anonymous";
  if (url) {
    return (
      <img className="gb-av" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" />
    );
  }
  if (anon) return <span className="gb-av gb-av-blank" aria-hidden="true" />;
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span className="gb-av gb-av-initial" style={{ background: colorFor(name) }} aria-hidden="true">
      {initial}
    </span>
  );
}

export default function Guestbook() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [message, setMessage] = useState("");
  const [hideName, setHideName] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Oldest → newest, so the freshest note sits right above the composer.
  function sortAsc(list: Note[]): Note[] {
    return list.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  // Read the wall from the public view only — never the base table (which the
  // client has no read access to). `select("*")` on the view returns just the
  // safe columns by construction.
  async function loadNotes() {
    const { data, error: err } = await supabase.from("guestbook_public").select("*");
    if (err || !data) {
      setLoaded(true);
      return;
    }
    const mapped: Note[] = (data as Record<string, unknown>[]).map((row) => ({
      id: row.id as string,
      created_at: row.created_at as string,
      message: row.message as string,
      name: (row.name as string) ?? "",
      avatarUrl: (row.avatar_url as string) ?? null,
    }));
    setNotes(sortAsc(mapped));
    setLoaded(true);
  }

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    loadNotes();
    return () => data.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signIn() {
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.href },
    });
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  async function submitNote() {
    const user = session?.user;
    const trimmed = message.trim();
    if (!user || submitting || trimmed.length === 0 || trimmed.length > MAX_LEN) return;

    setSubmitting(true);
    setError(null);

    const displayName =
      (user.user_metadata?.full_name as string | undefined) ??
      (user.user_metadata?.name as string | undefined) ??
      user.email ??
      "";
    const avatarUrl =
      (user.user_metadata?.avatar_url as string | undefined) ??
      (user.user_metadata?.picture as string | undefined) ??
      null;

    // No .select() — the base table isn't client-readable.
    const { error: err } = await supabase.from("guestbook").insert({
      message: trimmed,
      user_id: user.id,
      display_name: displayName,
      email: user.email,
      is_anonymous: hideName,
      avatar_url: avatarUrl,
    });

    if (err) {
      setError("couldn't leave your note — try again.");
      setSubmitting(false);
      return;
    }

    const optimistic: Note = {
      id: `optimistic-${Date.now()}`,
      created_at: new Date().toISOString(),
      message: trimmed,
      name: hideName ? "Anonymous" : displayName,
      avatarUrl: hideName ? null : avatarUrl,
    };
    setNotes((prev) => sortAsc([...prev, optimistic]));
    setMessage("");
    setHideName(false);
    setSubmitting(false);
    requestAnimationFrame(() =>
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
    loadNotes();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitNote();
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <div className="gb">
        <p className="gb-warming">guestbook is warming up — check back soon.</p>
        <Styles />
      </div>
    );
  }

  const user = session?.user;
  const meName =
    (user?.user_metadata?.full_name as string | undefined) ??
    (user?.user_metadata?.name as string | undefined) ??
    user?.email ??
    "";
  const meAvatar =
    (user?.user_metadata?.avatar_url as string | undefined) ??
    (user?.user_metadata?.picture as string | undefined) ??
    null;

  const trimmedLen = message.trim().length;
  const over = message.length > MAX_LEN;
  const canSubmit = !submitting && trimmedLen > 0 && !over;

  return (
    <div className="gb">
      {/* The thread */}
      <div className="gb-thread">
        {!loaded ? null : notes.length === 0 ? (
          <p className="gb-empty">no notes yet — be the first to sign.</p>
        ) : (
          <ul className="gb-list">
            {notes.map((note) => (
              <li key={note.id} className="gb-row" title={timeTitle(note.created_at)}>
                <Avatar name={note.name} url={note.avatarUrl} />
                <div className="gb-body">
                  <p className="gb-msg">{note.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="gb-composer">
        {!ready ? (
          <div className="gb-bar" aria-hidden="true">
            <span className="gb-av gb-av-blank" />
            <span className="gb-input gb-input-ghost" />
          </div>
        ) : user ? (
          <>
            <div className={over ? "gb-bar gb-bar-over" : "gb-bar"}>
              <Avatar name={hideName ? "Anonymous" : meName} url={hideName ? null : meAvatar} />
              <textarea
                className="gb-input"
                placeholder="leave a message…"
                value={message}
                maxLength={MAX_LEN}
                rows={1}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={submitting}
              />
              <button
                type="button"
                className="gb-send"
                onClick={submitNote}
                disabled={!canSubmit}
                aria-label="send"
                title="send"
              >
                ↑
              </button>
            </div>
            <div className="gb-underbar">
              <button
                type="button"
                className="gb-chip"
                onClick={() => setHideName((v) => !v)}
                aria-pressed={hideName}
              >
                <span className="gb-chip-dot" aria-hidden="true" />
                anonymous
              </button>
              <div className="gb-underbar-right">
                {message.length > MAX_LEN - 40 ? (
                  <span className={over ? "gb-count gb-count-over" : "gb-count"}>
                    {message.length}/{MAX_LEN}
                  </span>
                ) : null}
                <button type="button" className="gb-signout" onClick={signOut}>
                  sign out
                </button>
              </div>
            </div>
            {error ? <p className="gb-rowerr">{error}</p> : null}
          </>
        ) : (
          <div className="gb-bar">
            <span className="gb-av gb-av-blank" />
            <span className="gb-input gb-input-ghost">sign in to leave a message…</span>
            <button type="button" className="gb-google" onClick={signIn}>
              <GoogleG />
              <span>sign in</span>
            </button>
          </div>
        )}
      </div>

      <Styles />
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.4 5.4 2.5 13.3l7.9 6.1C12.3 13.2 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.1 5.3-4.6 7l7.1 5.5c4.2-3.9 6.6-9.6 6.6-16.5z" />
      <path fill="#FBBC05" d="M10.4 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.5 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.3-4.5 2.1-8.8 2.1-6.4 0-11.7-3.7-13.6-8.9l-7.9 6.1C6.4 42.6 14.6 48 24 48z" />
    </svg>
  );
}

function Styles() {
  return (
    <style>{`
      .gb { --gb-av: 34px; margin-top: 0.5rem; }
      .gb-warming, .gb-empty {
        color: var(--muted);
        font-style: italic;
      }
      .gb-empty { padding: 0.5rem 0 1rem; }

      .gb-thread { margin-bottom: 1rem; }
      .gb-list { list-style: none; padding: 0; margin: 0; }

      .gb-row {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        padding: 0.55rem 0;
        position: relative;
      }
      @media (prefers-reduced-motion: no-preference) {
        .gb-row { animation: gb-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      }
      @keyframes gb-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }

      .gb-av {
        width: var(--gb-av);
        height: var(--gb-av);
        border-radius: 50%;
        flex: 0 0 auto;
        object-fit: cover;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.85rem;
        font-family: var(--font-serif);
        color: #fff;
        user-select: none;
        margin-top: 1px;
      }
      .gb-av-blank { background: var(--rule); }
      .gb-av-initial { font-style: normal; }

      .gb-body { flex: 1 1 auto; min-width: 0; }
      .gb-msg {
        margin: 0;
        line-height: 1.5;
        text-wrap: pretty;
        overflow-wrap: anywhere;
        padding-top: 3px;
      }
      .gb-rowerr {
        margin: 0.4rem 0 0;
        font-size: 0.85rem;
        font-style: italic;
        color: #a4342a;
      }

      /* Composer */
      .gb-composer { margin-top: 0.5rem; }
      .gb-bar {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        border: 1px solid var(--rule);
        border-radius: 999px;
        padding: 0.4rem 0.5rem 0.4rem 0.55rem;
        background: var(--bg);
        transition: border-color 150ms ease;
      }
      .gb-bar:focus-within { border-color: var(--accent); }
      .gb-bar-over { border-color: #a4342a; }

      .gb-input {
        flex: 1 1 auto;
        min-width: 0;
        border: 0;
        background: none;
        font: inherit;
        font-size: 16px; /* keeps iOS from zooming on focus */
        color: var(--ink);
        resize: none;
        line-height: 1.4;
        max-height: 7rem;
        padding: 0.25rem 0;
        outline: none;
        font-family: var(--font-serif);
      }
      .gb-input::placeholder { color: var(--muted); }
      .gb-input-ghost {
        color: var(--muted);
        font-size: 16px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        padding: 0.25rem 0;
      }

      .gb-send {
        flex: 0 0 auto;
        width: 32px;
        height: 32px;
        border: 0;
        border-radius: 50%;
        background: var(--ink);
        color: var(--bg);
        font-size: 1rem;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: opacity 150ms ease, transform 150ms ease, background 150ms ease;
      }
      .gb-send:hover:not(:disabled) { transform: translateY(-1px); }
      .gb-send:disabled { background: var(--rule); cursor: default; }

      .gb-google {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        border: 1px solid var(--rule);
        border-radius: 999px;
        background: var(--bg);
        font: inherit;
        font-size: 0.9rem;
        color: var(--ink);
        padding: 0.35rem 0.8rem;
        cursor: pointer;
        white-space: nowrap;
        transition: border-color 150ms ease, transform 150ms ease;
      }
      .gb-google:hover { border-color: var(--accent); transform: translateY(-1px); }

      .gb-underbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        margin: 0.55rem 0.35rem 0;
      }
      .gb-underbar-right {
        display: inline-flex;
        align-items: center;
        gap: 0.9rem;
      }

      /* The "anonymous" text toggle — a little dot fills when it's on. */
      .gb-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        border: 1px solid var(--rule);
        border-radius: 999px;
        background: none;
        font: inherit;
        font-style: italic;
        font-size: 0.82rem;
        color: var(--muted);
        padding: 0.28rem 0.7rem;
        cursor: pointer;
        transition: color 160ms ease, border-color 160ms ease, background 160ms ease;
      }
      .gb-chip-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        border: 1px solid var(--muted);
        transition: background 160ms ease, border-color 160ms ease;
      }
      .gb-chip:hover { color: var(--ink); border-color: var(--accent); }
      .gb-chip[aria-pressed="true"] {
        color: var(--ink);
        border-color: var(--accent);
        background: color-mix(in srgb, var(--accent) 14%, transparent);
      }
      .gb-chip[aria-pressed="true"] .gb-chip-dot {
        background: var(--accent);
        border-color: var(--accent);
      }

      .gb-signout {
        border: 0;
        background: none;
        font: inherit;
        font-style: italic;
        font-size: 0.85rem;
        color: var(--muted);
        cursor: pointer;
        padding: 0;
        transition: color 150ms ease;
      }
      .gb-signout:hover { color: var(--ink); }
      .gb-count { font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
      .gb-count-over { color: #a4342a; }

      @media (max-width: 480px) {
        .gb { --gb-av: 32px; }
        .gb-google span { display: none; }
        .gb-google { padding: 0.4rem; }
      }
    `}</style>
  );
}
