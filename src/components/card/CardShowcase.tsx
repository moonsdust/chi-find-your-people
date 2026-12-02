// "Show my card" shows the card large to someone else. A tap, Enter, Space or "Flip" turns it
// over to the contact details. It leans toward the pointer with a soft shine. Escape, "Close"
// or a tap outside closes it.
//
// Animation storyboard
//
// Opening
// 0ms      backdrop fades in (OPEN.backdrop)
// 0ms      card grows from the editor preview to the screen centre (OPEN.card, a spring with
//          a little overshoot)
// 160ms    Flip, Edit card and Close rise in one by one (OPEN.buttonsDelay, .stagger)
// 300ms    hint fades in
//
// Interaction
// pointer over card        card leans toward the pointer with a shine there (TILT spring)
// pointer leaves or lifts  card springs back flat, overshooting slightly
// flip                     faces turn over (700ms, index.css) while the card lifts and settles (LIFT)
//
// Closing
// 0ms      buttons and hint fade out
// 0ms      card shrinks back into the preview (CLOSE.card) and the backdrop fades (CLOSE.backdrop)
// CLOSE.card  showcase is removed
//
// Reduced motion only fades; nothing grows, leans or lifts.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { MyCard } from "../../utils/myCard";
import { MyCardView } from "./MyCardView";

const OPEN = { backdrop: 240, card: 560, buttonsDelay: 160, stagger: 50 };
const CLOSE = { backdrop: 220, card: 340 };
// Largest lean in degrees, with the pointer at the card's edge
const MAX_TILT = 14;
// Spring stiffness and damping for lean and lift, a little under critical so it overshoots
const TILT = { stiffness: 170, damping: 17 };
// Lift while flipping, and how long before it settles
const LIFT = { scale: 1.06, hold: 180 };

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Follows a target like a spring, stepped each frame
type Spring = { value: number; target: number; velocity: number };
const spring = (value: number): Spring => ({ value, target: value, velocity: 0 });
function step(s: Spring, dt: number) {
  const force = TILT.stiffness * (s.target - s.value) - TILT.damping * s.velocity;
  s.velocity += force * dt;
  s.value += s.velocity * dt;
  const settled = Math.abs(s.target - s.value) < 0.0005 && Math.abs(s.velocity) < 0.0005;
  if (settled) {
    s.value = s.target;
    s.velocity = 0;
  }
  return settled;
}

export function CardShowcase({
  card,
  topics,
  link,
  fromEl,
  onClose,
  onEdit,
}: {
  card: MyCard;
  topics: string[];
  link: string;
  // The showcase grows out of the editor preview and shrinks back into it
  fromEl?: HTMLElement | null;
  onClose: () => void;
  onEdit: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const flipRef = useRef<HTMLButtonElement>(null);
  const moveRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const still = reducedMotion();

  // Lean, shine and lift springs, written straight to CSS variables each frame
  const springs = useRef({ x: spring(0), y: spring(0), lift: spring(1) });
  const frame = useRef(0);
  const run = useCallback(() => {
    if (frame.current) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const s = springs.current;
      const done = [step(s.x, dt), step(s.y, dt), step(s.lift, dt)].every(Boolean);
      const el = tiltRef.current;
      if (el) {
        el.style.setProperty("--tilt-x", `${s.y.value * -2 * MAX_TILT}deg`);
        el.style.setProperty("--tilt-y", `${s.x.value * 2 * MAX_TILT}deg`);
        el.style.setProperty("--lift", `${s.lift.value}`);
        el.style.setProperty("--shine-x", `${(s.x.value + 0.5) * 100}%`);
        el.style.setProperty("--shine-y", `${(s.y.value + 0.5) * 100}%`);
        el.style.setProperty("--shine", `${Math.min(1, Math.hypot(s.x.value, s.y.value) * 3)}`);
      }
      frame.current = done ? 0 : requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const leanTo = (x: number, y: number) => {
    if (still) return;
    springs.current.x.target = x;
    springs.current.y.target = y;
    run();
  };
  const flip = () => {
    setFlipped((f) => !f);
    if (still) return;
    springs.current.lift.target = LIFT.scale;
    run();
    window.setTimeout(() => {
      springs.current.lift.target = 1;
      run();
    }, LIFT.hold);
  };

  // Opening uses FLIP. The card starts at the preview's place as a transform, then lets go.
  const fromTransform = () => {
    const card = moveRef.current?.getBoundingClientRect();
    const from = fromEl?.getBoundingClientRect();
    if (!card || !from || !from.width) return "translateY(24px) scale(0.94)";
    const dx = from.left + from.width / 2 - (card.left + card.width / 2);
    const dy = from.top + from.height / 2 - (card.top + card.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${from.width / card.width})`;
  };
  useLayoutEffect(() => {
    const el = moveRef.current;
    if (!el) return;
    if (!still) {
      el.style.transition = "none";
      el.style.transform = fromTransform();
      el.getBoundingClientRect(); // apply the starting place before letting go
      el.style.transition = `transform ${OPEN.card}ms var(--ease-spring)`;
      el.style.transform = "none";
    }
    const id = window.setTimeout(() => setPhase("open"), OPEN.card);
    requestAnimationFrame(() => setPhase((p) => (p === "opening" ? "open" : p)));
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing shrinks back into the preview, then unmounts
  const close = useCallback(
    (then: () => void) => {
      if (phase === "closing") return;
      setPhase("closing");
      const el = moveRef.current;
      if (el && !still) {
        springs.current.x.target = springs.current.y.target = 0;
        run();
        el.style.transition = `transform ${CLOSE.card}ms var(--ease-in-out)`;
        el.style.transform = fromTransform();
      }
      window.setTimeout(then, still ? CLOSE.backdrop : CLOSE.card);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase, still, run],
  );

  // Focus starts on "Flip" and returns to its previous place on close
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    flipRef.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close(onClose);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, onClose]);

  // A tap flips the card, but not a drag or a tap on the link
  const lean = (e: PointerEvent<HTMLDivElement>) => {
    // Measured against the untilted card, so the lean doesn't damp itself
    const r = (moveRef.current ?? e.currentTarget).getBoundingClientRect();
    leanTo((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    press.current = { x: e.clientX, y: e.clientY };
    lean(e);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (e.pointerType !== "mouse") leanTo(0, 0);
    if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) return;
    if ((e.target as Element).closest("a")) return;
    flip();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      flip();
    }
  };

  const timing = {
    "--open-backdrop": `${OPEN.backdrop}ms`,
    "--close-backdrop": `${CLOSE.backdrop}ms`,
    "--buttons-delay": `${OPEN.buttonsDelay}ms`,
    "--stagger": `${OPEN.stagger}ms`,
  } as CSSProperties;

  return createPortal(
    <div
      className={`mycard-show is-${phase}`}
      style={timing}
      role="dialog"
      aria-modal="true"
      aria-label="Your card"
      onClick={(e) => e.target === e.currentTarget && close(onClose)}
    >
      <div ref={moveRef} className="mycard-show-move">
        <div
          ref={tiltRef}
          className="mycard-show-tilt"
          role="button"
          tabIndex={0}
          aria-label={flipped ? "Your card, back. Choose to turn it over." : "Your card, front. Choose to turn it over."}
          aria-pressed={flipped}
          onPointerMove={lean}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerLeave={() => leanTo(0, 0)}
          onKeyDown={onKeyDown}
        >
          <MyCardView card={card} topics={topics} link={link} flipped={flipped} />
        </div>
      </div>

      <div className="mycard-show-actions">
        <button ref={flipRef} type="button" onClick={flip}>
          {flipped ? "Show the front" : "Flip"}
        </button>
        <button type="button" onClick={() => close(onEdit)}>
          Edit card
        </button>
        <button type="button" onClick={() => close(onClose)}>
          Close
        </button>
      </div>
      <p className="mycard-show-hint">
        {window.matchMedia("(pointer: coarse)").matches
          ? "Tap the card to flip it. Drag on it to tilt it."
          : "Click the card to flip it. Move over it to tilt it."}
      </p>
    </div>,
    document.body,
  );
}
