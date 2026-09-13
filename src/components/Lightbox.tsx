// The full-frame viewer behind the photo carousel.
//
// The carousel crops every shot to a 7:9 plane, so opening one here is the
// only place you see the frame as it was actually taken — it loads a separate
// full-size file on demand, which is why nothing extra is fetched until a
// visitor actually opens something.
//
// Styled as the page continuing rather than a modal on top of it: same warm
// paper, same hairline rule as the footer, same lowercase muted meta type.
import { useCallback, useEffect, useRef, useState } from "react";

export type Photo = {
  image: string;
  text: string;
  /**
   * Only for shots the 7:9 carousel crop meaningfully cuts into. Most photos
   * are shot at 3:4, which the crop trims by ~3.6% — not worth a second file,
   * so they open the same image the carousel uses.
   */
  full?: string;
};

type Props = {
  photos: Photo[];
  /** Index into `photos`, or null when closed. */
  index: number | null;
  onClose: () => void;
  onNavigate: (index: number) => void;
};

/** An uncropped override where one exists, otherwise the carousel's own file. */
function viewSrc(photo: Photo) {
  return photo.full ?? photo.image;
}

const SWIPE_MIN = 45;

// After a tap, the browser replays the gesture as mousedown/mouseup/click for
// non-touch-aware pages. Those land on the overlay this tap just opened and
// would dismiss it instantly, so backdrop clicks are ignored briefly on open.
const GHOST_CLICK_MS = 400;

export default function Lightbox({ photos, index, onClose, onNavigate }: Props) {
  const open = index !== null;
  const photo = open ? photos[index] : null;

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<Element | null>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const openedAtRef = useRef(0);
  const [loaded, setLoaded] = useState(false);

  const onBackdropClick = useCallback(() => {
    if (performance.now() - openedAtRef.current < GHOST_CLICK_MS) return;
    onClose();
  }, [onClose]);

  const go = useCallback(
    (step: number) => {
      if (index === null || photos.length === 0) return;
      onNavigate((index + step + photos.length) % photos.length);
    },
    [index, photos.length, onNavigate],
  );

  // Every image gets its own load state, so stepping between photos shows the
  // spinner again rather than flashing the previous one as if it were ready.
  useEffect(() => {
    setLoaded(false);
  }, [index]);

  // Preload the neighbours so arrowing through doesn't stall on each step.
  useEffect(() => {
    if (index === null) return;
    [1, -1].forEach((step) => {
      const next = photos[(index + step + photos.length) % photos.length];
      if (next) new Image().src = viewSrc(next);
    });
  }, [index, photos]);

  useEffect(() => {
    if (!open) return;

    openedAtRef.current = performance.now();
    restoreFocusRef.current = document.activeElement;
    // Focus the dialog itself, not the close button. Focusing a button
    // programmatically paints its focus ring the moment the viewer opens,
    // which reads as a stray box. Tab still moves to close and rings it.
    dialogRef.current?.focus();

    // Lock the page behind the overlay without letting it jump: replacing the
    // scrollbar's width with padding keeps the layout still.
    const { body } = document;
    const prevOverflow = body.style.overflow;
    const prevPadding = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Tab") {
        // Only the close button is focusable, so keep Tab on it rather than
        // letting focus escape to the page underneath.
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPadding;
      (restoreFocusRef.current as HTMLElement | null)?.focus?.();
    };
  }, [open, onClose, go]);

  if (!open || !photo) return null;

  return (
    <div
      className="lb"
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${photo.text} — photo ${index + 1} of ${photos.length}`}
      onClick={onBackdropClick}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchRef.current;
        if (!start) return;
        touchRef.current = null;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        // Ignore mostly-vertical swipes so a scroll gesture doesn't page.
        if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(t.clientY - start.y)) {
          go(dx < 0 ? 1 : -1);
        }
      }}
    >
      {/* Caption and close only — no counter. The position in the set still
          reaches screen readers via the dialog's aria-label. */}
      <header className="lb-top" onClick={(e) => e.stopPropagation()}>
        <span className="lb-pill">
          <span className="lb-label">{photo.text}</span>
        </span>
        <button
          ref={closeRef}
          type="button"
          className="lb-close"
          onClick={onClose}
          aria-label="close"
        >
          <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
            <path d="M1 1 L14 14 M14 1 L1 14" stroke="currentColor" strokeWidth="1.1" fill="none" />
          </svg>
        </button>
      </header>

      {/* This row owns the leftover height, which is what lets the image's
          max-height resolve against something definite instead of overflowing. */}
      <div className="lb-stage">
        {photos.length > 1 && (
          <button
            type="button"
            className="lb-nav"
            onClick={(e) => {
              e.stopPropagation();
              go(-1);
            }}
            aria-label="previous photo"
            tabIndex={-1}
          >
            ←
          </button>
        )}

        <figure className="lb-frame">
          {!loaded && <span className="lb-loading" aria-hidden="true" />}
          {/* Guard the picture itself, not the frame — the frame fills the
              row, so guarding it would swallow clicks on the empty space
              around the photo, where dismissing should still work. */}
          <img
            key={photo.image}
            src={viewSrc(photo)}
            alt={photo.text}
            className={loaded ? "lb-img is-loaded" : "lb-img"}
            onLoad={() => setLoaded(true)}
            onClick={(e) => e.stopPropagation()}
            draggable={false}
          />
        </figure>

        {photos.length > 1 && (
          <button
            type="button"
            className="lb-nav"
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            aria-label="next photo"
            tabIndex={-1}
          >
            →
          </button>
        )}
      </div>

      <Styles />
    </div>
  );
}

function Styles() {
  return (
    <style>{`
      /* The page shows through, blurred — the photo sits on its own surroundings
         rather than on a flat panel. Tinted warm so it still reads as this site
         and not a generic frosted overlay. */
      .lb {
        position: fixed;
        inset: 0;
        z-index: 60;
        display: flex;
        flex-direction: column;
        padding: 1.5rem 1.25rem 2rem;
        background: color-mix(in srgb, var(--bg) 76%, transparent);
        backdrop-filter: blur(40px) saturate(180%);
        -webkit-backdrop-filter: blur(40px) saturate(180%);
        cursor: zoom-out;
        outline: none;
      }
      /* Blur is decorative; if the browser can't do it, fall back to solid so
         text never lands on top of a busy photo. */
      @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
        .lb { background: var(--bg); }
      }
      @media (prefers-reduced-transparency: reduce) {
        .lb {
          background: var(--bg);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
      }
      @media (prefers-reduced-motion: no-preference) {
        .lb { animation: lb-fade 220ms ease both; }
      }
      @keyframes lb-fade { from { opacity: 0 } to { opacity: 1 } }

      .lb-top {
        flex: 0 0 auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        cursor: default;
      }

      /* Shared glass surface: translucent warm fill, bright top edge for the
         specular highlight, soft shadow so it floats off the blurred backdrop. */
      .lb-pill,
      .lb-close,
      .lb-nav {
        background: color-mix(in srgb, var(--bg) 55%, transparent);
        backdrop-filter: blur(20px) saturate(180%);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        border: 1px solid color-mix(in srgb, #fff 55%, transparent);
        box-shadow:
          0 6px 24px rgba(40, 33, 24, 0.10),
          inset 0 1px 0 rgba(255, 255, 255, 0.75);
        border-radius: 999px;
      }

      .lb-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.5rem 1.15rem;
        min-width: 0;
      }
      .lb-label {
        font-family: var(--font-sans);
        font-size: 0.875rem;
        font-weight: 500;
        line-height: 1.3;
        color: var(--ink);
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .lb-close {
        flex: 0 0 auto;
        width: 44px;
        height: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        color: var(--muted);
        cursor: pointer;
        transition: color 160ms ease, transform 160ms ease, background 160ms ease;
      }
      .lb-close:hover {
        color: var(--ink);
        transform: translateY(-1px);
        background: color-mix(in srgb, var(--bg) 72%, transparent);
      }
      .lb-close:focus-visible { outline: 1px solid var(--accent); outline-offset: 3px; }

      /* flex:1 + min-height:0 gives this row a definite height. Without it the
         image's max-height has nothing to resolve against and overflows the
         viewport on short screens. */
      .lb-stage {
        flex: 1 1 auto;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        padding-top: 1.75rem;
      }

      .lb-frame {
        margin: 0;
        flex: 1 1 auto;
        min-width: 0;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        cursor: default;
      }
      /* No frame around the picture — just a soft drop so it lifts off the
         blurred backdrop. */
      .lb-img {
        display: block;
        max-width: 100%;
        max-height: 100%;
        width: auto;
        height: auto;
        object-fit: contain;
        border-radius: 12px;
        box-shadow: 0 18px 60px rgba(40, 33, 24, 0.22);
        opacity: 0;
        transition: opacity 300ms ease;
      }
      .lb-img.is-loaded { opacity: 1; }

      .lb-loading {
        position: absolute;
        width: 20px;
        height: 20px;
        border: 1px solid var(--rule);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: lb-spin 700ms linear infinite;
      }
      @keyframes lb-spin { to { transform: rotate(360deg) } }

      .lb-nav {
        flex: 0 0 auto;
        width: 44px;
        height: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--muted);
        font-family: var(--font-sans);
        font-size: 1.15rem;
        line-height: 1;
        cursor: pointer;
        transition: color 160ms ease, transform 160ms ease, background 160ms ease;
      }
      .lb-nav:hover {
        color: var(--ink);
        transform: translateY(-1px);
        background: color-mix(in srgb, var(--bg) 72%, transparent);
      }
      .lb-nav:focus-visible { outline: 1px solid var(--accent); outline-offset: 3px; }

      /* On a phone the arrows are in the way — swipe handles it instead. */
      @media (max-width: 640px) {
        .lb { padding: 1rem 0.85rem 1.25rem; }
        .lb-nav { display: none; }
        .lb-stage { gap: 0; padding-top: 1rem; }
        .lb-pill { padding: 0.45rem 0.95rem; }
        /* Stays at 44px on phones — it's the only control once the arrows go. */
        .lb-close { width: 44px; height: 44px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .lb-img { transition: none; }
        .lb-loading { animation-duration: 2s; }
      }
    `}</style>
  );
}
