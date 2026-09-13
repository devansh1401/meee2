// Guestbook island (mounted client:load).
//
// A little message thread: everyone's notes stack oldest → newest, and a pill
// composer sits underneath. No sign-in — just a message and an optional name
// (leave it blank to appear as "Anonymous").
//
// Reads come straight from the public `guestbook_public` view. Writes go to the
// `sign-guestbook` Edge Function, which verifies an invisible Cloudflare
// Turnstile token before inserting; the table itself refuses direct writes, so
// the check can't be skipped. Nothing is auto-deleted — the page just shows the
// most recent LIMIT notes.
import { useEffect, useRef, useState } from "react";
import {
  supabase,
  isGuestbookConfigured,
  TURNSTILE_SITE_KEY,
  SIGN_ENDPOINT,
  SUPABASE_ANON_KEY,
} from "../lib/supabase";

const MAX_LEN = 280;
const MAX_NAME = 60;
const LIMIT = 50;

type Note = {
  id: string;
  created_at: string;
  message: string;
  name: string;
};

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

// Soft, warm palette for the initial avatars — picked deterministically so the
// same name always gets the same colour.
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

// A coloured initial for named signers, a neutral circle for anonymous ones.
function Avatar({ name }: { name: string }) {
  const anon = !name || name === "Anonymous";
  if (anon) return <span className="gb-av gb-av-blank" aria-hidden="true" />;
  return (
    <span className="gb-av gb-av-initial" style={{ background: colorFor(name) }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export default function Guestbook() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSigned, setJustSigned] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  // The invisible Turnstile widget, plus the promise waiting on its token.
  const widgetHost = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const pending = useRef<{
    resolve: (token: string) => void;
    reject: (reason?: unknown) => void;
  } | null>(null);

  // Oldest → newest, so the freshest note sits right above the composer.
  function sortAsc(list: Note[]): Note[] {
    return list.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  // Read the latest LIMIT notes from the public view (newest first from the
  // server, then flipped for display). Nothing is ever deleted — older notes
  // simply stop being shown.
  async function loadNotes() {
    const { data, error: err } = await supabase
      .from("guestbook_public")
      .select("id, created_at, message, name")
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    if (!err && data) setNotes(sortAsc(data as Note[]));
    setLoaded(true);
  }

  useEffect(() => {
    if (!isGuestbookConfigured) return;
    loadNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load Turnstile once and render an invisible widget we can trigger on submit.
  useEffect(() => {
    if (!isGuestbookConfigured) return;
    const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    if (!document.querySelector(`script[src="${SRC}"]`)) {
      const script = document.createElement("script");
      script.src = SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const timer = window.setInterval(() => {
      if (!window.turnstile || !widgetHost.current || widgetId.current !== null) return;
      window.clearInterval(timer);
      widgetId.current = window.turnstile.render(widgetHost.current, {
        sitekey: TURNSTILE_SITE_KEY,
        size: "invisible",
        callback: (token: string) => pending.current?.resolve(token),
        "error-callback": () => pending.current?.reject(new Error("turnstile")),
        "timeout-callback": () => pending.current?.reject(new Error("timeout")),
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, []);

  // Kick off a challenge and wait for the token it hands back.
  function getToken(): Promise<string> {
    return new Promise((resolve, reject) => {
      const t = window.turnstile;
      if (!t || widgetId.current === null) {
        reject(new Error("not ready"));
        return;
      }
      pending.current = { resolve, reject };
      t.reset(widgetId.current);
      t.execute(widgetId.current);
    });
  }

  async function submitNote() {
    const trimmed = message.trim();
    if (submitting || trimmed.length === 0 || trimmed.length > MAX_LEN) return;

    setSubmitting(true);
    setError(null);

    let token: string;
    try {
      token = await getToken();
    } catch {
      setError("couldn't verify you're human — please try again.");
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch(SIGN_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ name: name.trim(), message: trimmed, token }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      setError("couldn't leave your note — try again.");
      setSubmitting(false);
      return;
    }

    // Show it straight away, then reconcile with the server.
    const optimistic: Note = {
      id: `optimistic-${Date.now()}`,
      created_at: new Date().toISOString(),
      message: trimmed,
      name: name.trim() || "Anonymous",
    };
    setNotes((prev) => sortAsc([...prev, optimistic]).slice(-LIMIT));
    setMessage("");
    setSubmitting(false);
    setJustSigned(true);
    window.setTimeout(() => setJustSigned(false), 2600);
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

  if (!isGuestbookConfigured) {
    return (
      <div className="gb">
        <p className="gb-warming">guestbook is warming up — check back soon.</p>
        <Styles />
      </div>
    );
  }

  const trimmedLen = message.trim().length;
  const over = message.length > MAX_LEN;
  const canSubmit = !submitting && trimmedLen > 0 && !over;

  return (
    <div className="gb">
      <div className="gb-thread">
        {!loaded ? null : notes.length === 0 ? (
          <p className="gb-empty">no notes yet — be the first to sign.</p>
        ) : (
          <ul className="gb-list">
            {notes.map((note) => (
              <li key={note.id} className="gb-row" title={timeTitle(note.created_at)}>
                <Avatar name={note.name} />
                <div className="gb-body">
                  <p className="gb-msg">{note.message}</p>
                  <p className="gb-who">{note.name}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="gb-composer">
        <input
          className="gb-name"
          type="text"
          placeholder="your name (optional)"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => setName(e.target.value)}
          disabled={submitting}
          aria-label="your name, optional"
        />
        <div className={over ? "gb-bar gb-bar-over" : "gb-bar"}>
          <Avatar name={name.trim() || "Anonymous"} />
          <textarea
            className="gb-input"
            placeholder="leave a message…"
            value={message}
            maxLength={MAX_LEN}
            rows={1}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={submitting}
            aria-label="your message"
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
          <span className="gb-hint">
            {justSigned
              ? "thanks for signing ♥"
              : name.trim()
                ? `signing as ${name.trim()}`
                : "leave the name blank to stay anonymous"}
          </span>
          {message.length > MAX_LEN - 40 ? (
            <span className={over ? "gb-count gb-count-over" : "gb-count"}>
              {message.length}/{MAX_LEN}
            </span>
          ) : null}
        </div>
        {error ? <p className="gb-rowerr">{error}</p> : null}
        {/* Invisible Turnstile widget — no UI, triggered on submit. */}
        <div ref={widgetHost} className="gb-turnstile" />
      </div>

      <Styles />
    </div>
  );
}

function Styles() {
  return (
    <style>{`
      .gb { --gb-av: 34px; margin-top: 0.5rem; }
      .gb-warming, .gb-empty {
        color: var(--muted);
      }
      .gb-empty { padding: 0.5rem 0 1rem; }

      .gb-thread { margin-bottom: 1.5rem; }
      .gb-list { list-style: none; padding: 0; margin: 0; }

      .gb-row {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        padding: 0.6rem 0;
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
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.85rem;
        font-family: var(--font-sans);
        color: #fff;
        user-select: none;
        margin-top: 1px;
      }
      .gb-av-blank { background: var(--rule); }

      .gb-body { flex: 1 1 auto; min-width: 0; }
      .gb-msg {
        margin: 0;
        line-height: 1.5;
        text-wrap: pretty;
        overflow-wrap: anywhere;
        padding-top: 3px;
      }
      .gb-who {
        margin: 0.1rem 0 0;
        font-size: 0.82rem;
        color: var(--muted);
      }
      .gb-rowerr {
        margin: 0.5rem 0 0;
        font-size: 0.85rem;
        color: #a4342a;
      }

      /* Composer */
      .gb-composer { margin-top: 0.5rem; }
      .gb-name {
        display: block;
        width: 100%;
        max-width: 15rem;
        border: 0;
        border-bottom: 1px solid var(--rule);
        background: none;
        font: inherit;
        font-size: 16px;
        color: var(--ink);
        padding: 0.2rem 0.1rem;
        margin: 0 0 0.75rem 0.2rem;
        outline: none;
        transition: border-color 150ms ease;
      }
      .gb-name::placeholder { color: var(--muted); }
      .gb-name:focus { border-color: var(--accent); }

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
        font-family: var(--font-sans);
      }
      .gb-input::placeholder { color: var(--muted); }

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
        transition: transform 150ms ease, background 150ms ease;
      }
      .gb-send:hover:not(:disabled) { transform: translateY(-1px); }
      .gb-send:disabled { background: var(--rule); cursor: default; }

      .gb-underbar {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 1rem;
        margin: 0.5rem 0.5rem 0;
      }
      .gb-hint {
        font-size: 0.8rem;
        color: var(--muted);
      }
      .gb-count { font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
      .gb-count-over { color: #a4342a; }

      .gb-turnstile { display: none; }

      @media (max-width: 480px) {
        .gb { --gb-av: 32px; }
      }
    `}</style>
  );
}
