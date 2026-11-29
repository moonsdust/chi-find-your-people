// The "My people" map: saved people as a deck of cards, one per person. The current card is in the
// middle; the ones before it fan out to the left and the ones after it to the right. Each card has
// a Pittsburgh bridge drawn in dots; "More" (or clicking the card) flips it over to show the
// person's talks.
// Move between cards by swiping, scrolling (mouse wheel or trackpad), with the buttons below, with
// the arrow keys (when the deck has focus), or by clicking a card in the fan.
// Each move is announced to screen readers.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import type { SavedPerson } from "../../utils/savedPeople";
import { togglePerson } from "../../utils/savedPeople";
import { plural } from "../../utils/programme";
import { BRIDGE_BOX, BRIDGES, bridgePath } from "./bridgeDots";

/** Card colour schemes (see .pcard.look-* in index.css), used in turn */
const LOOKS = 5;
/** Pixels a press has to move before it counts as a swipe, and how far a swipe goes to change card */
const DRAG_START = 8;
const SWIPE_MIN = 40;
/** Cards further than this from the current one are faded out */
const FAN = 3;
/* ─────────────────────────────────────────────────────────
 * SCROLLING THROUGH THE CARDS
 *
 *   while scrolling   the fan slides with the scroll, card by card (SCROLL_PX_PER_CARD)
 *                      past the first or last card it gives a little, then stops
 *   SETTLE_MS after   the last scroll event: snap to the nearest card with the
 *                      deck's usual spring (600ms, in index.css)
 * ───────────────────────────────────────────────────────── */
/** Scroll distance (px) that moves the fan by one card */
const SCROLL_PX_PER_CARD = 120;
/** Quiet time after the last scroll event before the fan settles on a card */
const SETTLE_MS = 140;
/** How far past the first or last card the fan can be pulled (in cards) */
const SCROLL_OVERSHOOT = 0.25;

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Where a card sits in the fan, `d` places from the current one (negative = before it). `d` can be
    in between (e.g. 0.4 while scrolling): the card is then partway between the two spots. */
function fanStyle(d: number) {
  const n = Math.abs(d);
  const side = Math.sign(d);
  const toSide = Math.min(n, 1); // 0 in the middle, 1 once it's in the fan
  return {
    "--x": side * (n < 1 ? 0.78 * n : 0.78 + (n - 1) * 0.26),
    "--ry": `${-side * 16 * toSide}deg`,
    "--s": 1 - 0.14 * toSide,
    "--z": -n * 30,
    zIndex: 500 - Math.round(n * 10),
    opacity: Math.max(0, Math.min(1, FAN + 1 - n)),
  };
}

/** The bridge picture; on the current card the river ripples */
function BridgeArt({ index, live }: { index: number; live: boolean }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!live || reducedMotion()) return;
    const start = performance.now();
    const id = window.setInterval(() => setT((performance.now() - start) / 1000), 80);
    return () => window.clearInterval(id);
  }, [live]);
  const d = useMemo(() => bridgePath(index, live ? t : 0), [index, live, t]);
  return (
    <svg viewBox={`0 0 ${BRIDGE_BOX.w} ${BRIDGE_BOX.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

function FlipIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 6.5A5.2 5.2 0 0 0 3.4 5M3 2.5V5.2h2.7M3 9.5a5.2 5.2 0 0 0 9.6 1.5M13 13.5v-2.7h-2.7" />
    </svg>
  );
}

function ArrowIcon({ back = false }: { back?: boolean }) {
  return (
    <svg className={`pdeck-arrow ${back ? "is-back" : ""}`} width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3.5 10h13M11 4.5l5.5 5.5-5.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PeopleCarousel({ people }: { people: SavedPerson[] }) {
  const [picked, setPicked] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const press = useRef<{ x: number; moved: boolean } | null>(null);
  const backHeading = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  // If the current person was removed, fall back to the last one
  const current = Math.min(picked, people.length - 1);
  const person = people[current];
  const next = people[current + 1];

  const go = (i: number) => {
    setPicked(Math.max(0, Math.min(people.length - 1, i)));
    setFlipped(false);
  };

  // Scrolling over the cards (mouse wheel, or a trackpad swipe either way): the fan follows the
  // scroll smoothly (`scroll`, in cards), then settles on the nearest card (see the storyboard above)
  const [scroll, setScroll] = useState(0);
  const stageRef = useRef<HTMLElement>(null);
  const goRef = useRef(go);
  goRef.current = go;
  const currentRef = useRef(current);
  currentRef.current = current;
  const countRef = useRef(people.length);
  countRef.current = people.length;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let offset = 0;
    let settleTimer = 0;
    const settle = () => {
      const to = Math.round(currentRef.current + offset);
      offset = 0;
      setScroll(0);
      goRef.current(to);
    };
    const onWheel = (e: WheelEvent) => {
      // Scrolling up or down over the list of talks on a card's back scrolls the list instead.
      // (At its top or bottom it just stops there; overscroll-behavior keeps the page still.)
      const list = (e.target as Element).closest(".pcard-back");
      if (list && list.scrollHeight > list.clientHeight && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) return;
      e.preventDefault();
      // whichever way the scroll mostly goes: right or down is towards the next card.
      // (deltaMode 1 = lines, from some mouse wheels: about 40px each)
      const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 40 : 1);
      const min = -currentRef.current - SCROLL_OVERSHOOT;
      const max = countRef.current - 1 - currentRef.current + SCROLL_OVERSHOOT;
      offset = Math.max(min, Math.min(max, offset + delta / SCROLL_PX_PER_CARD));
      setScroll(offset);
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, SETTLE_MS);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", onWheel);
      window.clearTimeout(settleTimer);
    };
  }, []);

  // Keyboard and screen-reader focus follows the flip
  const flippedBefore = useRef(flipped);
  useEffect(() => {
    if (flipped === flippedBefore.current) return;
    flippedBefore.current = flipped;
    (flipped ? backHeading.current : moreButton.current)?.focus();
  }, [flipped]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return; // keys on a card's buttons stay there
    const to =
      e.key === "ArrowRight" ? current + 1
      : e.key === "ArrowLeft" ? current - 1
      : e.key === "Home" ? 0
      : e.key === "End" ? people.length - 1
      : null;
    if (to === null) return;
    e.preventDefault();
    go(to);
  };

  // Swipe: past SWIPE_MIN to the left or right moves one card
  const onPointerDown = (e: PointerEvent) => {
    press.current = { x: e.clientX, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (press.current && Math.abs(e.clientX - press.current.x) > DRAG_START) press.current.moved = true;
  };
  const onPointerUp = (e: PointerEvent) => {
    const p = press.current;
    if (!p?.moved) return;
    const dx = e.clientX - p.x;
    if (dx < -SWIPE_MIN) go(current + 1);
    else if (dx > SWIPE_MIN) go(current - 1);
  };

  // Clicking a card in the fan brings it forward; clicking the current card flips it
  const onCardClick = (e: MouseEvent, i: number) => {
    if (press.current?.moved) return;
    if (i !== current) return go(i);
    if (!(e.target as Element).closest("button, a")) setFlipped((f) => !f);
  };

  if (!person) return null;

  return (
    <div className="pdeck">
      {/* progress: a bar that fills as you go, and "5 / 30"; it fits however many people there are */}
      <div className="pdeck-progress" aria-hidden="true">
        <span className="pdeck-progress-track">
          <span
            className="pdeck-progress-fill"
            style={{ width: `${(Math.max(0, Math.min(people.length - 1, current + scroll)) + 1) / people.length * 100}%` }}
          />
        </span>
        <span className="pdeck-count">
          {current + 1} / {people.length}
        </span>
      </div>

      <section
        className={`pdeck-stage${scroll !== 0 ? " is-scrolling" : ""}`}
        aria-roledescription="carousel"
        aria-label={`Your people, ${plural(people.length, "card")}. Use the left and right arrow keys to move between them.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
        ref={stageRef}
      >
        {/* screen readers hear the new person after each move */}
        <p className="sr-only" aria-live="polite">
          {`${person.name}, ${current + 1} of ${people.length}`}
        </p>
        {people.map((p, i) => {
          const d = i - current;
          const isCurrent = d === 0;
          const showBack = isCurrent && flipped;
          return (
            <div
              key={p.id}
              className={`pcard look-${i % LOOKS}${isCurrent ? " is-active" : ""}${showBack ? " is-flipped" : ""}${Math.abs(d) > FAN ? " is-far" : ""}`}
              style={fanStyle(d - scroll) as React.CSSProperties}
              role="group"
              aria-roledescription="card"
              aria-label={`${i + 1} of ${people.length}: ${p.name}`}
              aria-hidden={!isCurrent}
              onClick={(e) => onCardClick(e, i)}
            >
              <div className="pcard-inner">
                {/* front */}
                <div className="pface pface-front" inert={showBack}>
                  <div className="pcard-art" title={BRIDGES[i % BRIDGES.length].name}>
                    <BridgeArt index={i} live={isCurrent} />
                    <span className="pcard-num">
                      {i + 1}/{people.length}
                    </span>
                  </div>
                  <p className="pcard-q">{p.reasons[0] ? `Into ${p.reasons[0]}` : "Person to meet"}</p>
                  <h3 className="pcard-a">{p.name}</h3>
                  {p.affiliation && <p className="pcard-aff">{p.affiliation}</p>}
                  <div className="pcard-foot">
                    <span className="pcard-tone">{plural(p.talks.length, "talk")}</span>
                    {isCurrent && (
                      <button ref={moreButton} type="button" className="pcard-flip" onClick={() => setFlipped(true)} aria-label={`More about ${p.name}`}>
                        <FlipIcon /> More
                      </button>
                    )}
                  </div>
                </div>

                {/* back: their talks */}
                <div className="pface pface-back" inert={!showBack}>
                  <p ref={backHeading} tabIndex={-1} className="pcard-q">
                    {plural(p.talks.length, "talk")} by {p.name}
                  </p>
                  {p.reasons.length > 0 && <p className="pcard-common">In common: {p.reasons.slice(0, 4).join(", ")}</p>}
                  <ul className="pcard-back">
                    {p.talks.map((k) => (
                      <li key={k.id}>
                        <strong>{k.title}</strong>
                        {(k.when || k.room) && <small>{[k.when, k.room].filter(Boolean).join(", ")}</small>}
                      </li>
                    ))}
                  </ul>
                  <div className="pcard-foot">
                    {showBack && (
                      <>
                        <button type="button" className="pcard-flip" onClick={() => togglePerson(p)}>
                          Remove
                        </button>
                        <button type="button" className="pcard-flip" onClick={() => setFlipped(false)} aria-label={`Back to ${p.name}'s card`}>
                          <FlipIcon /> Back
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <div className="pdeck-nav">
        <button type="button" className="pdeck-prev" onClick={() => go(current - 1)} disabled={current === 0} aria-label="Previous person">
          <ArrowIcon back />
        </button>
        <button type="button" className="pdeck-next" onClick={() => go(next ? current + 1 : 0)}>
          {next ? (
            <>
              <span className="pdeck-next-k">Next</span>
              <span className="pdeck-next-name">{next.name}</span>
              <ArrowIcon />
            </>
          ) : (
            "Start again"
          )}
        </button>
      </div>
    </div>
  );
}
