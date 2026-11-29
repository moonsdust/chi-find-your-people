"use client";

import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  authorNames,
  lookups,
  peopleCount,
  plural,
} from "../../utils/programme";
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  Ref,
} from "react";
import "../../App.css";
import type { Track } from "../../types/tracks";
import type { ID, ProgrammeData } from "../../types/programmeData";
import type { TopicFlower } from "../../utils/topicPeople";
import { getContentTypeColor } from "../../utils/contentTypeColor";
import { FuzzyIndex, type Field } from "../../utils/fuzzy";
import { loadJSON, saveJSON } from "../../utils/share";
import type { MapView } from "../../utils/myMaps";

/** Remembers whether someone prefers List view, so it opens that way next time */
const VIEW_KEY = "chi-map-view";
import {
  createFlowerScene,
  type FlowerData,
  type FlowerScene,
} from "./flowerScene";

/** Lets the parent (e.g. the topic panel) drive the scene. */
export interface FlowerMapControls {
  showAll(): void;
  /** Open a flower (topic) by its index */
  openFlower(index: number): void;
  /** Pick a person (tip) on the open flower, or -1 */
  selectTip(index: number): void;
}

export interface FlowerMapProps {
  controlsRef?: Ref<FlowerMapControls>;
  /** Shows a "Plan my schedule" button in the overview */
  onOpenQuiz?: () => void;
  /** Shows a "My schedule" button in the overview */
  onOpenSaved?: () => void;
  /** How many talks/sessions are in "My schedule", shown on its button */
  savedCount?: number;
  /** Shows a "Find people like me" button in the overview */
  onOpenPeople?: () => void;
  /** The panel currently open, so its own button isn't shown (e.g. no "Plan my schedule" while on it) */
  activePanel?: string | null;
  /** People to draw in gold, with their names shown (your matches from "Find people like me") */
  matchedIds?: ReadonlySet<ID>;
  /** Shows an "About" button next to the view controls */
  onOpenAbout?: () => void;
  /** Which map this is: everyone, your saved people, or your schedule's presenters (shows a switcher) */
  mapView?: MapView;
  onMapViewChange?: (view: MapView) => void;
  /** How many people / talks and sessions you've saved, shown on the switcher */
  myCounts?: { people: number; schedule: number };
  /** Research topics, one flower each; each person in a topic is a filament */
  topics?: TopicFlower[];
  /** Tracks, for search (they open their details panel; they aren't drawn) */
  tracks?: Track[];
  programme?: ProgrammeData | null;
  onFocusChange?: (index: number) => void;
  /** A person (tip) was picked on the open flower, or null */
  onPersonSelect?: (personId: ID | null) => void;
  /** Open a track's details from search, optionally filtered to one talk or session type */
  onOpenTrack?: (
    trackIndex: number,
    filter?: { contentId: number | null; contentTypeId: number | null },
  ) => void;
  /** Enter in the search box (without picking a suggestion): open the results page for this text */
  onSearchSubmit?: (query: string) => void;
  title?: string;
  subtitle?: string;
  className?: string;
}

interface SearchOption {
  kind: "topic" | "person" | "track" | "talk";
  /** which flower (topic) it opens, or -1 */
  topicIndex: number;
  /** which tip (person) on that flower, or -1 */
  tipIndex: number;
  /** which track's details it opens (tracks and talks), or -1 */
  trackIndex: number;
  label: string;
  /** text the search matches against, with how much each part counts */
  fields: Field[];
  meta: string;
  color?: string;
  contentId?: number;
  contentTypeId?: number;
}

/** "CHI 2026 Posters" -> "Posters", to keep the search tags short */
const shortTrack = (name: string) => name.replace(/^CHI \d{4}\s+/, "");

/** Search results are shown as tags, in these groups; each group is capped so nothing needs scrolling. */
const SEARCH_SECTIONS: {
  kind: SearchOption["kind"];
  title: string;
  max: number;
}[] = [
  { kind: "topic", title: "Topics", max: 6 },
  { kind: "person", title: "People", max: 6 },
  { kind: "track", title: "Tracks", max: 4 },
  { kind: "talk", title: "Talks", max: 4 },
];

const toFlowerData = (topics: TopicFlower[]): FlowerData[] =>
  topics.map((t) => ({
    name: t.label,
    tips: t.people.map((p) => ({ label: p.name, id: p.id })),
    size: t.people.length,
  }));

const NO_MATCHES: ReadonlySet<ID> = new Set();

/** How long a map switch waits before building the new map: the switcher's slide (280ms in App.css) plus a frame */
const MAP_SWITCH_SETTLE = 300;

/** The maps you can switch between, and what each one says under the title */
const MAP_VIEWS: { view: MapView; label: string; subtitle: string }[] = [
  { view: "all", label: "Everyone", subtitle: "Find your people" },
  {
    view: "people",
    label: "My people",
    subtitle: "Your saved people, by topic",
  },
  {
    view: "schedule",
    label: "My schedule",
    subtitle: "Who’s presenting in your schedule, by topic",
  },
];

export default function FlowerMap({
  mapView = "all",
  onMapViewChange,
  myCounts,
  topics = [],
  tracks = [],
  programme = null,
  controlsRef,
  onOpenQuiz,
  onOpenSaved,
  savedCount = 0,
  onOpenPeople,
  onOpenAbout,
  activePanel = null,
  matchedIds = NO_MATCHES,
  onFocusChange,
  onPersonSelect,
  onOpenTrack,
  onSearchSubmit,
  title = "CHI 2027",
  subtitle = "Find your people",
  className,
}: FlowerMapProps) {
  const flowers = useMemo(() => toFlowerData(topics), [topics]);

  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const labelElsRef = useRef<Array<HTMLDivElement | null>>([]);
  const dotElsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const sceneRef = useRef<FlowerScene | null>(null);
  const focusedTopicIndexRef = useRef(-1);
  const nightRef = useRef(false);
  const mode3dRef = useRef(false);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const searchListId = useId();

  // scene state, mirrored from the engine through callbacks
  const [focusIndex, setFocusIndex] = useState(-1); // flower being viewed, -1 = overview
  const [activeTipIndex, setActiveTipIndex] = useState(-1); // selected person on that flower
  const [hoverIndex, setHoverIndex] = useState(-1);
  // person dot under the pointer (or keyboard focus) on the open flower; their name is shown
  const [hoverTipIndex, setHoverTipIndex] = useState(-1);
  const [playing, setPlaying] = useState(true);
  // UI state owned by React
  const [night, setNight] = useState(false);
  const [mode3d, setMode3d] = useState(false);
  // List view: the same topics and people as the map, as a plain list (for screen readers,
  // keyboard users, or anyone who prefers it).
  const [listView, setListView] = useState(
    () => loadJSON<string>(VIEW_KEY) === "list",
  );
  const listViewRef = useRef(listView);
  // One of your own maps with nothing in it yet: no scene to draw, just a note on how to fill it
  const isEmpty = mapView !== "all" && topics.length === 0;
  const isEmptyRef = useRef(isEmpty);
  isEmptyRef.current = isEmpty;
  useEffect(() => {
    sceneRef.current?.setHidden(listViewRef.current || isEmpty);
  }, [isEmpty]);
  const [announcement, setAnnouncement] = useState("");
  const [isTouch, setIsTouch] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(-1);

  const [width, setWidth] = useState(0);

  useEffect(
    () => setIsTouch(window.matchMedia("(pointer:coarse)").matches),
    [],
  );

  useImperativeHandle(
    controlsRef,
    () => ({
      showAll: () => sceneRef.current?.showAll(),
      openFlower: (i: number) => sceneRef.current?.openFlower(i),
      selectTip: (j: number) => sceneRef.current?.selectTip(j),
    }),
    [],
  );

  /* ----- track our own width: the layout switches on the viz's size, not the window's,
     because the sidebar can squeeze the viz to half the screen ----- */
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    setWidth(root.clientWidth);
    const resizeObserver = new ResizeObserver(() => setWidth(root.clientWidth));
    resizeObserver.observe(root);
    return () => resizeObserver.disconnect();
  }, []);
  const isCompact = isTouch || width <= 1000;
  const isTiny = width <= 560;

  /* ----- create / destroy the three.js scene ----- */
  /** Bumped each time a new scene is up, so effects that hand it state run again */
  const [sceneVersion, setSceneVersion] = useState(0);
  /** A scene has been shown before, so a new one is a switch (see MAP_SWITCH_SETTLE) */
  const sceneBuiltRef = useRef(false);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setFocusIndex(-1);
    setActiveTipIndex(-1);
    setHoverIndex(-1);
    setPlaying(true);
    // Built after the next paint so the click that triggered it isn't delayed. When switching maps,
    // it also waits for the switcher's highlight to finish sliding (MAP_SWITCH_SETTLE), because
    // building blocks the page and would freeze the slide. The old frame stays on the canvas until
    // the new scene draws (see sharedRenderer in flowerScene).
    const settle =
      sceneBuiltRef.current &&
      !window.matchMedia("(prefers-reduced-motion:reduce)").matches
        ? MAP_SWITCH_SETTLE
        : 0;
    let scene: FlowerScene | null = null,
      resizeObserver: ResizeObserver | null = null,
      timer = 0;
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        sceneBuiltRef.current = true;
        scene = build(host);
        resizeObserver = new ResizeObserver(() => scene?.resize());
        resizeObserver.observe(host);
        setSceneVersion((v) => v + 1);
      }, settle);
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      resizeObserver?.disconnect();
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [flowers, onFocusChange, onPersonSelect, topics]);

  function build(host: HTMLElement): FlowerScene {
    const scene = createFlowerScene(host, flowers, {
      onFocusChange: (i) => {
        focusedTopicIndexRef.current = i;
        setFocusIndex(i);
        onFocusChange?.(i);
        const g = flowers[i];
        setAnnouncement(
          g
            ? `Showing ${g.name}, ${peopleCount(g.size)}. Use the back button to return.`
            : "Showing all topics.",
        );
      },
      onTipChange: (j) => {
        setActiveTipIndex(j);
        const topic = topics[focusedTopicIndexRef.current];
        onPersonSelect?.(j < 0 ? null : (topic?.people[j]?.id ?? null));
      },
      onHoverChange: setHoverIndex,
      onTipHoverChange: setHoverTipIndex,
      onPlayingChange: setPlaying,
    });
    scene.setNight(nightRef.current);
    scene.setMode3d(mode3dRef.current);
    scene.setHidden(listViewRef.current || isEmptyRef.current);
    sceneRef.current = scene;
    return scene;
  }

  /* ----- your matches: gold tips on every flower they're in ----- */
  const matchedTips = useMemo(
    () =>
      topics.map((t) =>
        t.people.flatMap((p, j) => (matchedIds.has(p.id) ? [j] : [])),
      ),
    [topics, matchedIds],
  );
  useEffect(() => {
    sceneRef.current?.setHighlights(matchedTips);
  }, [matchedTips, flowers, sceneVersion]);

  /** Which names are showing: the hovered/focused person, the selected one, and your matches.
      Only these get a ring and label element, since a big flower can have thousands of people.
      The scene handles hover and click picking itself. */
  const isMatched = (j: number) =>
    matchedIds.has(topics[focusIndex]?.people[j]?.id ?? -1);
  // matches get a ring, but their name only shows on hover (or once picked), so a flower full of matches stays readable
  const isTipShown = (j: number) => j === hoverTipIndex || j === activeTipIndex;
  const peopleCountOpen =
    focusIndex >= 0 ? (topics[focusIndex]?.people.length ?? 0) : 0;
  const shownTips = useMemo(() => {
    if (focusIndex < 0) return [];
    const set = new Set([
      hoverTipIndex,
      activeTipIndex,
      ...(matchedTips[focusIndex] ?? []),
    ]);
    return [...set]
      .filter((j) => j >= 0 && j < peopleCountOpen)
      .sort((a, b) => a - b);
  }, [focusIndex, hoverTipIndex, activeTipIndex, matchedTips, peopleCountOpen]);
  const shownKey = shownTips.join(",");

  useLayoutEffect(() => {
    setHoverTipIndex(-1);
  }, [focusIndex, flowers]);

  /* ----- hand the rings and labels to the engine so it can position them every frame ----- */
  useLayoutEffect(() => {
    sceneRef.current?.setLabelElements(
      labelElsRef.current.slice(0, peopleCountOpen),
    );
    sceneRef.current?.setDotElements(
      dotElsRef.current.slice(0, peopleCountOpen),
    );
  }, [focusIndex, flowers, shownKey, peopleCountOpen]);

  // A label was shown or hidden: the engine may be idle (nothing moving), so ask it to place labels again
  useLayoutEffect(() => {
    sceneRef.current?.invalidate();
  }, [hoverTipIndex, activeTipIndex, matchedIds]);

  /* ----- search options ----- */
  // Built once per map (topics) and kept, so switching between Everyone / My people / My schedule doesn't redo it.
  // The fuzzy index itself (~250ms) is only built when someone first types, not on the click that switches maps.
  const searchCacheRef = useRef<{
    programme: typeof programme;
    tracks: typeof tracks;
    byTopics: WeakMap<
      TopicFlower[],
      { allOptions: SearchOption[]; searchIndex: () => FuzzyIndex }
    >;
  } | null>(null);
  const { allOptions, searchIndex } = useMemo(() => {
    if (
      searchCacheRef.current?.programme !== programme ||
      searchCacheRef.current?.tracks !== tracks
    )
      searchCacheRef.current = { programme, tracks, byTopics: new WeakMap() };
    const cache = searchCacheRef.current.byTopics,
      cached = cache.get(topics);
    if (cached) return cached;
    const allOptions: SearchOption[] = [];
    topics.forEach((t, i) =>
      allOptions.push({
        kind: "topic",
        topicIndex: i,
        tipIndex: -1,
        trackIndex: -1,
        label: t.label,
        fields: [{ text: t.label, weight: 3 }],
        meta: peopleCount(t.people.length),
      }),
    );
    // each person once, on the flower of their main topic (the one with most of their talks)
    const tipOf = topics.map((t) => new Map(t.people.map((p, j) => [p.id, j])));
    const seen = new Set<ID>();
    topics.forEach((t, i) =>
      t.people.forEach((p, j) => {
        if (seen.has(p.id)) return;
        let best = i,
          bestJ = j,
          bestTalks = p.talks.length;
        tipOf.forEach((m, k) => {
          const q = m.get(p.id);
          if (
            k !== i &&
            q !== undefined &&
            topics[k].people[q].talks.length > bestTalks
          ) {
            best = k;
            bestJ = q;
            bestTalks = topics[k].people[q].talks.length;
          }
        });
        seen.add(p.id);
        allOptions.push({
          kind: "person",
          topicIndex: best,
          tipIndex: bestJ,
          trackIndex: -1,
          label: p.name,
          fields: [
            { text: p.name, weight: 3 },
            { text: p.affiliation, weight: 1 },
          ],
          // the institution tells namesakes apart (the topic is only where the click goes)
          meta: p.affiliation?.split(",")[0].trim() || topics[best].label,
        });
      }),
    );
    tracks.forEach((t, i) =>
      allOptions.push({
        kind: "track",
        topicIndex: -1,
        tipIndex: -1,
        trackIndex: i,
        label: shortTrack(t.name),
        fields: [{ text: t.name, weight: 3 }],
        meta: plural(
          t.locations.reduce((n, l) => n + l.sessions, 0),
          "session",
        ),
      }),
    );

    if (programme) {
      const lookup = lookups(programme);
      const { types } = lookup;
      const trackIndexById = new Map(
        tracks.map((track, index) => [track.id, index] as const),
      );
      for (const content of programme.contents) {
        if (content.isBreak) continue;
        const i = trackIndexById.get(content.trackId);
        if (i === undefined) continue;
        const type = types.get(content.typeId);
        const typeName = type?.displayName ?? type?.name ?? "Content";
        allOptions.push({
          kind: "talk",
          topicIndex: -1,
          tipIndex: -1,
          trackIndex: i,
          label: content.title,
          fields: [
            { text: content.title, weight: 3 },
            { text: authorNames(lookup, content).join(" "), weight: 2 },
            { text: typeName, weight: 1 },
          ],
          meta: typeName,
          color: getContentTypeColor(content.typeId, type?.color),
          contentId: content.id,
          contentTypeId: content.typeId,
        });
      }
    }

    let index: FuzzyIndex | null = null;
    const built = {
      allOptions,
      searchIndex: () =>
        (index ??= new FuzzyIndex(allOptions.map((o) => o.fields))),
    };
    cache.set(topics, built);
    return built;
  }, [topics, programme, tracks]);

  // Fuzzy search, then group into tag sections. Empty box: nothing (the suggestions stay closed until you type).
  const trimmedQuery = query.trim();
  const sections = useMemo(() => {
    if (!trimmedQuery) return [];
    const ranked: { o: SearchOption; score: number }[] = [
      ...searchIndex().search(trimmedQuery, { typing: true }),
    ].map(([doc, score]) => ({ o: allOptions[doc], score }));
    ranked.sort(
      (a, b) => b.score - a.score || a.o.label.length - b.o.label.length,
    );
    return SEARCH_SECTIONS.map((section) => {
      const all = ranked
        .filter((r) => r.o.kind === section.kind)
        .map((r) => r.o);
      return {
        ...section,
        items: all.slice(0, section.max),
        more: Math.max(0, all.length - section.max),
      };
    }).filter((section) => section.items.length > 0);
  }, [trimmedQuery, searchIndex, allOptions]);

  // Flat list of visible tags, in display order, for arrow-key navigation
  const visibleOptions = sections.flatMap((section) => section.items);

  const optionId = (idx: number) => `${searchListId}-o${idx}`;

  useEffect(() => {
    if (activeOption >= 0)
      document
        .getElementById(optionId(activeOption))
        ?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOption]);

  // close the dropdown when the pointer goes down anywhere outside the search box
  useEffect(() => {
    if (!searchOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!searchRef.current?.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [searchOpen]);

  // ...and when keyboard focus leaves it (Tab), so it doesn't stay open over the map
  const onSearchBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!searchRef.current?.contains(e.relatedTarget as Node | null))
      setSearchOpen(false);
  };

  const selectOption = (o: SearchOption) => {
    setQuery("");
    setSearchOpen(false);
    setActiveOption(-1);
    inputRef.current?.blur();
    if (o.kind === "topic" || o.kind === "person") {
      sceneRef.current?.openFlower(o.topicIndex);
      if (o.tipIndex >= 0) sceneRef.current?.selectTip(o.tipIndex);
    } else {
      // tracks and talks aren't on the map: open the track's details
      onOpenTrack?.(
        o.trackIndex,
        o.kind === "talk"
          ? {
              contentId: o.contentId ?? null,
              contentTypeId: o.contentTypeId ?? null,
            }
          : undefined,
      );
    }
  };

  const submitSearch = () => {
    onSearchSubmit?.(trimmedQuery);
    setQuery("");
    setSearchOpen(false);
    setActiveOption(-1);
    inputRef.current?.blur();
  };

  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSearchOpen(true);
      if (!visibleOptions.length) return;
      const down = e.key === "ArrowDown";
      setActiveOption(
        activeOption < 0
          ? down
            ? 0
            : visibleOptions.length - 1
          : (activeOption + (down ? 1 : -1) + visibleOptions.length) %
              visibleOptions.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      // A suggestion picked with the arrow keys: go straight to it.
      // Otherwise, typed text: open the results page for it. Empty box: the first topic.
      if (activeOption >= 0 && visibleOptions[activeOption])
        selectOption(visibleOptions[activeOption]);
      else if (trimmedQuery && onSearchSubmit) submitSearch();
      else if (visibleOptions[0]) selectOption(visibleOptions[0]);
    } else if (e.key === "Escape") {
      setSearchOpen(false);
      inputRef.current?.blur();
    }
  };

  /* ----- toolbar actions ----- */
  const toggleNight = () => {
    const on = !night;
    nightRef.current = on;
    setNight(on);
    sceneRef.current?.setNight(on);
    setAnnouncement(on ? "Night mode" : "Day mode");
  };
  const setList = (on: boolean) => {
    listViewRef.current = on;
    setListView(on);
    saveJSON(VIEW_KEY, on ? "list" : "map");
    sceneRef.current?.setHidden(on || isEmptyRef.current);
    setAnnouncement(on ? "List view" : "Map view");
  };
  // List view: with a topic open, its people are already listed in the topic panel, so the list
  // stays on the topics (the open one marked) instead of repeating them. Without the panel
  // (another panel took its place), the list shows the people itself.
  const topicPanelOpen = !!activePanel?.startsWith("topic-");
  const showPeopleList = focusIndex >= 0 && !topicPanelOpen;
  const maxTopicPeople = Math.max(1, ...topics.map((t) => t.people.length));
  // Move focus into the list when it opens, and when it switches between topics and a topic's people
  const listFocusRun = useRef(false);
  useEffect(() => {
    if (!listFocusRun.current) {
      listFocusRun.current = true; // not on page load, even if List view was remembered
      return;
    }
    if (listView) listHeadingRef.current?.focus({ preventScroll: true });
  }, [listView, showPeopleList ? focusIndex : -1]);

  const toggleMode = () => {
    const on = !mode3d;
    mode3dRef.current = on;
    setMode3d(on);
    sceneRef.current?.setMode3d(on);
    setAnnouncement(on ? "3D view" : "2D view");
  };

  // the tooltip follows the pointer; positioned directly on the DOM node so it doesn't cause re-renders,
  // and with `translate` (not left/top) so each move doesn't trigger layout
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const tip = tooltipRef.current;
    if (!tip) return;
    const r = e.currentTarget.getBoundingClientRect();
    tip.style.translate = `${e.clientX - r.left + 14}px ${e.clientY - r.top + 14}px`;
  };

  const focused = focusIndex >= 0 ? flowers[focusIndex] : undefined;
  const hovered =
    focusIndex < 0 && hoverIndex >= 0 ? flowers[hoverIndex] : undefined;

  // Flower tooltip: wait a moment before the first one shows (so passing over a flower
  // doesn't flash it), then switch instantly while moving between flowers. A short grace
  // period keeps it "warm" when the pointer crosses the gap between two flowers.
  // Only the first tooltip animates in; once one has shown, the next ones appear instantly too.
  const [tooltipReady, setTooltipReady] = useState(false);
  const [tooltipInstant, setTooltipInstant] = useState(false);
  useEffect(() => {
    if (!hovered) {
      const t = window.setTimeout(() => {
        setTooltipReady(false);
        setTooltipInstant(false);
      }, 300);
      return () => window.clearTimeout(t);
    }
    if (tooltipReady) {
      // the first one's entrance (125ms) has played; switch the rest to instant
      const t = window.setTimeout(() => setTooltipInstant(true), 125);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setTooltipReady(true), 400);
    return () => window.clearTimeout(t);
  }, [hovered, tooltipReady]);

  // The map switcher's highlight: sized and placed under the picked button, sliding when the pick changes.
  // Re-measured when the buttons resize (counts change, fonts load); no slide on the first placement.
  useLayoutEffect(() => {
    const group = viewsRef.current;
    if (!group) return;
    const place = () => {
      const btn = group.querySelector<HTMLElement>(
        '.map-view-btn[aria-pressed="true"]',
      );
      if (!btn) return;
      group.style.setProperty("--pill-x", `${btn.offsetLeft}px`);
      group.style.setProperty("--pill-w", `${btn.offsetWidth}px`);
    };
    place();
    const ready = requestAnimationFrame(() => group.classList.add("is-ready"));
    const ro = new ResizeObserver(place);
    group.querySelectorAll(".map-view-btn").forEach((b) => ro.observe(b));
    return () => {
      cancelAnimationFrame(ready);
      ro.disconnect();
    };
  }, [mapView, onMapViewChange, myCounts?.people, myCounts?.schedule]);

  // Help text in the corner. Hidden while a flower or a panel (schedule, people, about) is open.
  const showHint = !focused && !activePanel && !listView && !isEmpty;
  const controlsHint = isTouch
    ? "Drag to rotate, pinch to zoom. Tap a flower or use search bar."
    : "Drag to rotate, scroll to zoom. Hover a topic (the flower) and click to see its people, or use search bar.";

  return (
    <div
      ref={rootRef}
      className={[
        "flower-map",
        night ? "is-night" : "",
        isCompact ? "is-compact" : "",
        isTiny ? "is-tiny" : "",
        listView ? "is-list" : "",
        isEmpty ? "is-empty" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      onPointerMove={onPointerMove}
    >
      {/* First thing a keyboard or screen reader user reaches; hidden until focused */}
      <button
        type="button"
        className="skip-link"
        onClick={() =>
          listView ? listHeadingRef.current?.focus() : setList(true)
        }
      >
        Skip to the list of topics
      </button>

      <div className="map-canvas" ref={hostRef} aria-hidden={listView} />

      <header className="map-title">
        <h1>{title}</h1>
        <span>
          {focused
            ? `${focused.name}: ${peopleCount(focused.size)}`
            : mapView === "all"
              ? subtitle
              : MAP_VIEWS.find((v) => v.view === mapView)?.subtitle}
        </span>
      </header>

      {/* Switch between the main map and your own ones. Faded out (not removed) while a flower is open. */}
      {onMapViewChange && (
        <div
          ref={viewsRef}
          className={`map-views${focused ? " is-hidden" : ""}`}
          role="group"
          aria-label="Which map"
          inert={!!focused}
        >
          <span className="map-views-pill" aria-hidden="true" />
          {MAP_VIEWS.map(({ view, label }) => {
            const count =
              view === "people"
                ? myCounts?.people
                : view === "schedule"
                  ? myCounts?.schedule
                  : undefined;
            return (
              <button
                key={view}
                type="button"
                className="map-view-btn"
                aria-pressed={mapView === view}
                onClick={() => onMapViewChange(view)}
              >
                {label}
                {count !== undefined && (
                  <span className="map-view-count">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Your own map with nothing in it yet: say how to fill it */}
      {isEmpty && (
        <div className="map-empty">
          {mapView === "people" ? (
            <>
              <p>
                No people saved yet. Save people from “Find people like me” or a
                topic, and they’ll grow here, one filament each.
              </p>
              {onOpenPeople && (
                <button
                  type="button"
                  className="map-btn map-action-btn"
                  onClick={onOpenPeople}
                >
                  Find people like me
                </button>
              )}
            </>
          ) : (
            <>
              <p>
                Nothing in your schedule yet. Add talks or sessions, and the
                people presenting them will grow here.
              </p>
              {onOpenQuiz && (
                <button
                  type="button"
                  className="map-btn map-action-btn"
                  onClick={onOpenQuiz}
                >
                  Plan my schedule
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Always rendered and faded with the overview buttons (not added/removed), so it doesn't pop */}
      {/* Help card (text can be copied): how to use it first, in bold, then what it shows */}
      <div
        className={`map-hint${showHint ? "" : " is-hidden"}`}
        aria-hidden={!showHint}
      >
        <p className="map-hint-controls">{controlsHint}</p>
      </div>

      {/* Always rendered and faded in/out (not added/removed), so it doesn't pop in and out */}
      <button
        type="button"
        className={`map-btn map-back-btn${focused ? "" : " is-hidden"}`}
        inert={!focused}
        onClick={() => sceneRef.current?.showAll()}
      >
        &#8592; All topics
      </button>

      {/* List view: every topic (or, with one open, its people) as buttons that do exactly what
          clicking a flower or a tip does, so nothing on the map needs the 3D view */}
      {listView && (
        <nav className="map-list" aria-labelledby="map-list-title">
          <h2 id="map-list-title" ref={listHeadingRef} tabIndex={-1}>
            {showPeopleList && focused
              ? `People in ${focused.name}`
              : "All topics"}
          </h2>
          <p>
            {showPeopleList
              ? "Choose a person to see their talks. “All topics” goes back."
              : topicPanelOpen && focused
                ? `${focused.name} is open in the panel, with everyone presenting on it.`
                : "Bigger bars have more people. Choose a topic to see who’s presenting."}
          </p>
          <ul>
            {showPeopleList
              ? topics[focusIndex].people.map((p, j) => (
                  <li key={`person-${p.id}`}>
                    <button
                      type="button"
                      aria-pressed={j === activeTipIndex}
                      onClick={() => sceneRef.current?.selectTip(j)}
                    >
                      <span className="map-list-name">
                        {p.name}
                        {matchedIds.has(p.id) ? " (your match)" : ""}
                      </span>
                      <span className="map-list-meta">
                        {p.affiliation || plural(p.talks.length, "talk")}
                      </span>
                    </button>
                  </li>
                ))
              : topics.map((t, i) => (
                  <li key={`topic-${t.id}`}>
                    <button
                      type="button"
                      aria-current={i === focusIndex ? "true" : undefined}
                      onClick={() =>
                        i === focusIndex
                          ? sceneRef.current?.showAll()
                          : sceneRef.current?.openFlower(i)
                      }
                    >
                      <span className="map-list-name">{t.label}</span>
                      <span className="map-list-meta">
                        {peopleCount(t.people.length)}
                        {matchedTips[i]?.length
                          ? `, ${matchedTips[i].length} matched`
                          : ""}
                      </span>
                      {/* the map's "bigger flower = more people", kept in the list */}
                      <span
                        className="map-list-bar"
                        aria-hidden="true"
                        style={
                          {
                            "--share": t.people.length / maxTopicPeople,
                          } as CSSProperties
                        }
                      />
                    </button>
                  </li>
                ))}
          </ul>
        </nav>
      )}

      <div className="map-dock">
        {/* Desktop: top-right. Phones: a row at the bottom. */}
        {(onOpenQuiz || onOpenPeople || onOpenSaved) && (
          // Faded out (not removed) while a flower is open, so closing doesn't make them pop in
          <div
            className={`map-actions${focused ? " is-hidden" : ""}`}
            inert={!!focused}
          >
            {onOpenSaved && activePanel !== "saved" && (
              <button
                type="button"
                className="map-btn map-action-btn map-saved-btn"
                aria-label={`My schedule, ${savedCount} saved`}
                onClick={onOpenSaved}
              >
                <span className="label-long">My schedule & people</span>
                <span className="label-short">Saved</span>
                <span className="saved-count" aria-hidden="true">
                  {savedCount}
                </span>
              </button>
            )}
            {onOpenQuiz && activePanel !== "schedule" && (
              <button
                type="button"
                className="map-btn map-action-btn map-plan-btn"
                onClick={onOpenQuiz}
              >
                <span className="label-long">Plan my schedule</span>
                <span className="label-short">Plan</span>
              </button>
            )}
            {onOpenPeople && activePanel !== "people" && (
              <button
                type="button"
                className="map-btn map-action-btn map-people-btn"
                onClick={onOpenPeople}
              >
                <span className="label-long">Find people like me</span>
                <span className="label-short">Find people</span>
              </button>
            )}
          </div>
        )}
        <div className="map-controls">
          <button
            type="button"
            className={`map-btn${listView ? " is-paused" : ""}`}
            aria-pressed={listView}
            onClick={() => setList(!listView)}
          >
            <span className="label-long">List view</span>
            <span className="label-short">List</span>
          </button>
          {onOpenAbout && activePanel !== "about" && (
            <button type="button" className="map-btn" onClick={onOpenAbout}>
              About
            </button>
          )}
          <button
            type="button"
            className="map-btn"
            aria-pressed={night}
            onClick={toggleNight}
          >
            <span className="label-long">
              {night ? "Day mode" : "Night mode"}
            </span>
            <span className="label-short">{night ? "Day" : "Night"}</span>
          </button>
          <button
            type="button"
            className="map-btn map-only"
            onClick={toggleMode}
            hidden={listView || isEmpty}
          >
            <span className="label-long">
              {mode3d ? "View in 2D" : "View in 3D"}
            </span>
            <span className="label-short">{mode3d ? "2D" : "3D"}</span>
          </button>
          <button
            type="button"
            className={`map-btn map-only${playing ? "" : " is-paused"}`}
            hidden={listView || isEmpty}
            onClick={() => sceneRef.current?.setPlaying(!playing)}
          >
            <span className="label-long">
              {playing ? "Pause rotation" : "Resume rotation"}
            </span>
            <span className="label-short">{playing ? "Pause" : "Play"}</span>
          </button>
        </div>

        <div className="map-search" ref={searchRef} onBlur={onSearchBlur}>
          <div
            id={searchListId}
            className="search-results"
            role="listbox"
            aria-label="Search suggestions"
            hidden={!searchOpen || !trimmedQuery}
            onMouseDown={(e) => e.preventDefault()}
          >
            {trimmedQuery && onSearchSubmit && (
              // Same as pressing Enter: the full results page for what's typed
              <div
                className="search-all"
                role="option"
                aria-selected={false}
                onClick={submitSearch}
              >
                See all results for “{trimmedQuery}”
                <kbd aria-hidden="true">Enter</kbd>
              </div>
            )}
            {(() => {
              let idx = -1;
              return sections.map((section) => (
                <div
                  key={section.kind}
                  role="group"
                  aria-labelledby={`${searchListId}-${section.kind}`}
                  className="search-group"
                >
                  <div
                    id={`${searchListId}-${section.kind}`}
                    className="search-heading"
                  >
                    {section.title}
                    {section.more > 0 && (
                      <span> {section.more.toLocaleString("en-US")} more</span>
                    )}
                  </div>
                  <div className="search-tags">
                    {section.items.map((o) => {
                      idx += 1;
                      const k = idx;
                      return (
                        <div
                          key={`${o.kind}-${o.topicIndex}-${o.tipIndex}-${o.trackIndex}-${o.contentId ?? ""}`}
                          id={optionId(k)}
                          role="option"
                          aria-selected={k === activeOption}
                          className={`search-tag search-tag-${o.kind}`}
                          onClick={() => selectOption(o)}
                        >
                          {o.color && (
                            <i
                              style={{ background: o.color }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="search-tag-label">{o.label}</span>
                          {o.meta && <small>{o.meta}</small>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
            {trimmedQuery && visibleOptions.length === 0 && (
              <div className="search-heading">
                No matches. Try another spelling or fewer words.
              </div>
            )}
          </div>
          <div className="search-field">
            <svg
              className="search-icon"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="2"
                d="m21 21-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z"
              />
            </svg>
            <input
              ref={inputRef}
              className="search-input"
              type="search"
              role="combobox"
              aria-expanded={searchOpen && !!trimmedQuery}
              aria-controls={searchListId}
              aria-autocomplete="list"
              aria-activedescendant={
                activeOption >= 0 ? optionId(activeOption) : undefined
              }
              aria-label="Search topics, people, tracks or talks"
              placeholder="Search topics, people, talks…"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
                setActiveOption(-1);
              }}
              onFocus={() => {
                setSearchOpen(true);
                searchIndex(); // build the index now, before the first keystroke needs it
              }}
              onClick={() => setSearchOpen(true)}
              onKeyDown={onSearchKeyDown}
            />
          </div>
        </div>
      </div>

      {/* A ring and a name for each shown person (see shownTips), placed on their filament's tip by the
          engine. The rings don't take the pointer (the scene picks tips itself), but the selected
          person and your matches can be reached with Tab. Everyone is in the topic panel and List view. */}
      {focused &&
        shownTips.map((j) => {
          const p = topics[focusIndex].people[j];
          const ringOnly =
            j === hoverTipIndex && j !== activeTipIndex && !isMatched(j);
          return (
            <button
              key={`dot-${p.id}`}
              type="button"
              ref={(el) => {
                dotElsRef.current[j] = el;
              }}
              className={`room-dot${j === hoverTipIndex ? " is-hover" : ""}${j === activeTipIndex ? " is-active" : ""}${isMatched(j) ? " is-match" : ""}`}
              tabIndex={ringOnly ? -1 : undefined}
              aria-hidden={ringOnly || undefined}
              aria-label={`${p.name}${p.affiliation ? `, ${p.affiliation}` : ""}, ${plural(p.talks.length, "talk")} on this topic`}
              aria-pressed={j === activeTipIndex}
              onClick={() => sceneRef.current?.selectTip(j)}
              onFocus={() => setHoverTipIndex(j)}
              onBlur={() => setHoverTipIndex((h) => (h === j ? -1 : h))}
            />
          );
        })}
      {focused &&
        shownTips.map((j) => {
          const p = topics[focusIndex].people[j];
          return (
            <div
              key={`label-${p.id}`}
              ref={(el) => {
                labelElsRef.current[j] = el;
              }}
              className={`room-label${isTipShown(j) ? " is-shown" : ""}${j === activeTipIndex ? " is-active" : ""}`}
              aria-hidden="true"
            >
              {p.name}
            </div>
          );
        })}

      <div
        className={`flower-tooltip${tooltipInstant ? " is-instant" : ""}`}
        ref={tooltipRef}
        hidden={!hovered || !tooltipReady}
      >
        {hovered &&
          `${hovered.name}: ${peopleCount(hovered.size)}${matchedTips[hoverIndex]?.length ? `, ${matchedTips[hoverIndex].length} of your matches` : ""}`}
      </div>

      <div className="sr-announcer" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
