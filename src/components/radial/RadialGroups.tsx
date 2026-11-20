"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import "../../App.css";
import type { Track } from "../../types/radialData";
import {
  createRadialScene,
  type Group,
  type RadialScene,
} from "../../types/radialScene";

export interface RadialGroupsProps {
  tracks?: Track[]; // Each track 
  title?: string;
  subtitle?: string;
  className?: string;
}

interface Option {
  kind: "track" | "loc";
  /** flower index */
  i: number;
  /** tip index (locations only) */
  j: number;
  label: string;
  /** text the search matches against */
  key: string;
  meta: string;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const toGroups = (tracks: Track[]): Group[] =>
  tracks.map((t) => {
    const locs = t.locations.map((l) => ({ room: l.room, n: l.sessions }));
    return { name: t.name, locs, count: locs.reduce((a, l) => a + l.n, 0) };
  });

export default function RadialGroups({tracks = [], title = "CHI 2027", subtitle = "Schedule", className}: RadialGroupsProps) {
  const groups = useMemo(() => toGroups(tracks), [tracks]);
  // console.log(groups);

  const hostRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const labelEls = useRef<Array<HTMLDivElement | null>>([]);
  const sceneRef = useRef<RadialScene | null>(null);
  const nightRef = useRef(false);
  const mode3dRef = useRef(false);
  const listId = useId();

  // scene state, mirrored from the engine through callbacks
  const [focus, setFocus] = useState(-1); // flower being viewed, -1 = overview
  const [activeTip, setActiveTip] = useState(-1); // selected location on that flower
  const [hover, setHover] = useState(-1);
  const [playing, setPlaying] = useState(true);
  // UI state owned by React
  const [night, setNight] = useState(false);
  const [mode3d, setMode3d] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [coarse, setCoarse] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState(-1);

  useEffect(() => setCoarse(window.matchMedia("(pointer:coarse)").matches), []);

  /* ----- create / destroy the three.js scene ----- */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setFocus(-1);
    setActiveTip(-1);
    setHover(-1);
    setPlaying(true);
    const scene = createRadialScene(host, groups, {
      onFocusChange: (i) => {
        setFocus(i);
        const g = groups[i];
        setAnnounce(
          g
            ? `Showing ${g.name}, ${plural(g.count, "session")} across ${plural(g.locs.length, "location")}. Use the back button to return.`
            : "Showing all tracks.",
        );
      },
      onTipChange: setActiveTip,
      onHoverChange: setHover,
      onPlayingChange: setPlaying,
    });
    scene.setNight(nightRef.current);
    scene.setMode3d(mode3dRef.current);
    sceneRef.current = scene;
    const ro = new ResizeObserver(() => scene.resize());
    ro.observe(host);
    return () => {
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [groups]);

  /* ----- hand the label elements to the engine so it can position them every frame ----- */
  useLayoutEffect(() => {
    const n = focus >= 0 ? (groups[focus]?.locs.length ?? 0) : 0;
    sceneRef.current?.setLabelElements(labelEls.current.slice(0, n));
  }, [focus, groups]);

  /* ----- search options ----- */
  const { trackOpts, locOpts } = useMemo(() => {
    const trackOpts: Option[] = groups.map((g, i) => ({
      kind: "track",
      i,
      j: -1,
      label: g.name,
      key: g.name,
      meta: `${plural(g.count, "session")} · ${plural(g.locs.length, "location")}`,
    }));
    const locOpts: Option[] = [];
    groups.forEach((g, i) =>
      g.locs.forEach((l, j) =>
        locOpts.push({
          kind: "loc",
          i,
          j,
          label: l.room,
          key: `${l.room} ${g.name}`,
          meta: `${g.name} · ${plural(l.n, "session")}`,
        }),
      ),
    );
    locOpts.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true }),
    );
    return { trackOpts, locOpts };
  }, [groups]);

  const q = query.trim().toLowerCase();
  const shownTracks = trackOpts.filter(
    (o) => !q || o.key.toLowerCase().includes(q),
  );
  const shownLocs = locOpts.filter(
    (o) => !q || o.key.toLowerCase().includes(q),
  );
  const shown = [...shownTracks, ...shownLocs];

  const optId = (idx: number) => `${listId}-o${idx}`;

  useEffect(() => {
    if (act >= 0)
      document.getElementById(optId(act))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act]);

  // close the dropdown when the pointer goes down anywhere outside the search box
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!searchRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const choose = (o: Option) => {
    setQuery("");
    setOpen(false);
    setAct(-1);
    inputRef.current?.blur();
    sceneRef.current?.enter(o.i);
    if (o.kind === "loc") sceneRef.current?.selectTip(o.j);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!shown.length) return;
      const down = e.key === "ArrowDown";
      setAct(
        act < 0
          ? down
            ? 0
            : shown.length - 1
          : (act + (down ? 1 : -1) + shown.length) % shown.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = shown[act >= 0 ? act : 0];
      if (o) choose(o);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  /* ----- toolbar actions ----- */
  const toggleNight = () => {
    const on = !night;
    nightRef.current = on;
    setNight(on);
    sceneRef.current?.setNight(on);
    setAnnounce(on ? "Night mode" : "Day mode");
  };
  const toggleMode = () => {
    const on = !mode3d;
    mode3dRef.current = on;
    setMode3d(on);
    sceneRef.current?.setMode3d(on);
    setAnnounce(on ? "3D view" : "2D view");
  };

  // the tooltip follows the pointer; positioned directly on the DOM node so it doesn't cause re-renders
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const tip = tipRef.current;
    if (!tip) return;
    const r = e.currentTarget.getBoundingClientRect();
    tip.style.left = `${e.clientX - r.left + 14}px`;
    tip.style.top = `${e.clientY - r.top + 14}px`;
  };

  const focused = focus >= 0 ? groups[focus] : undefined;
  const hovered = focus < 0 && hover >= 0 ? groups[hover] : undefined;
  const tipLoc =
    focused && activeTip >= 0 ? focused.locs[activeTip] : undefined;

  const hint = focused
    ? coarse
      ? "Tap a gold dot to see that location"
      : "Click a gold tip to see that location"
    : coarse
      ? "Flower size = number of sessions; each tip = a location."
      : "Flower size = number of sessions; each tip = a location.";
  const hint2 = focused
    ? null
    : coarse
      ? "Drag to rotate, pinch to zoom. Tap a flower or use search bar."
      : "Drag to rotate, scroll to zoom. Hover a track (the flower) and click to explore, or use search bar.";

  const hint3 = "The flowers represents Pennsylvania's state flower, Mountain laurel. The three rivers running through Pittsburgh and its bridges are shown.";

  return (
    <div className={["rg", night ? "rg-night" : "", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      onPointerMove={onPointerMove}>
        
      <div className="rg-canvas-host" ref={hostRef} />

      <header className="rg-title">
        <h1>{title}</h1>
        <span>
          {focused
            ? `${focused.name} · ${plural(focused.count, "session")} · ${plural(focused.locs.length, "location")}`
            : subtitle}
        </span>
      </header>

      <div className="rg-hint">
        {hint}
        {hint2 && (
          <>
            <br />
            {hint2}
          </>
        )}
        {hint3 && (
          <>
            <br />
            {hint3}
          </>
        )}
      </div>

      {focused && (
        <button type="button" className="rg-btn rg-back" onClick={() => sceneRef.current?.leave()}>
          &#8592; All tracks
        </button>
      )}

      <div className="rg-dock">
        <div className="rg-controls">
          <button
            type="button"
            className="rg-btn"
            aria-pressed={night}
            onClick={toggleNight}
          >
            <span className="rg-l">{night ? "Day mode" : "Night mode"}</span>
            <span className="rg-s">{night ? "Day" : "Night"}</span>
          </button>
          <button type="button" className="rg-btn" onClick={toggleMode}>
            <span className="rg-l">{mode3d ? "View in 2D" : "View in 3D"}</span>
            <span className="rg-s">{mode3d ? "2D" : "3D"}</span>
          </button>
          <button
            type="button"
            className={`rg-btn${playing ? "" : " off"}`}
            onClick={() => sceneRef.current?.setPlaying(!playing)}
          >
            <span className="rg-l">
              {playing ? "Pause rotation" : "Resume rotation"}
            </span>
            <span className="rg-s">{playing ? "Pause" : "Play"}</span>
          </button>
        </div>

        <div className="rg-search" ref={searchRef}>
          <ul
            id={listId}
            className="rg-opts"
            role="listbox"
            aria-label="Tracks and locations"
            hidden={!open}
            onMouseDown={(e) => e.preventDefault()}
          >
            {shownTracks.length > 0 && (
              <li className="rg-head" role="presentation">
                Tracks
              </li>
            )}
            {shownTracks.map((o, k) => (
              <li
                key={`t${o.i}`}
                id={optId(k)}
                role="option"
                aria-selected={k === act}
                onClick={() => choose(o)}
              >
                <span>{o.label}</span>
                <small>{o.meta}</small>
              </li>
            ))}
            {shownLocs.length > 0 && (
              <li className="rg-head" role="presentation">
                Locations
              </li>
            )}
            {shownLocs.map((o, k) => {
              const idx = shownTracks.length + k;
              return (
                <li
                  key={`l${o.i}-${o.j}`}
                  id={optId(idx)}
                  role="option"
                  aria-selected={idx === act}
                  onClick={() => choose(o)}
                >
                  <span>{o.label}</span>
                  <small>{o.meta}</small>
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="rg-head" role="presentation">
                No matches
              </li>
            )}
          </ul>
          <input
            ref={inputRef}
            className="rg-q"
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={act >= 0 ? optId(act) : undefined}
            aria-label="Search tracks or locations"
            placeholder="Search tracks or locations…"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setAct(-1);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>

      {/* one label per location, placed beside its tip by the engine */}
      {focused &&
        focused.locs.map((l, j) => (
          <div
            key={j}
            ref={(el) => {
              labelEls.current[j] = el;
            }}
            className={`rg-label${j === activeTip ? " on" : ""}`}
            aria-hidden="true"
          >
            {l.room} · {l.n}
          </div>
        ))}

      <div className="rg-tip" ref={tipRef} hidden={!hovered}>
        {hovered &&
          `${hovered.name} — ${plural(hovered.count, "session")} · ${plural(hovered.locs.length, "location")}`}
      </div>

      {tipLoc && (
        <div className="rg-card">
          {tipLoc.room} · {plural(tipLoc.n, "session")}
        </div>
      )}

      <div className="rg-sr" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}
