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
import { useSavedPeople } from "../../utils/savedPeople";
import { PeopleCarousel } from "../saved/PeopleCarousel";
import { MapList } from "./MapList";
import MyCardBuilder from "../card/MyCardBuilder";

/** Remembers whether someone prefers List view, so it opens that way next time */
const VIEW_KEY = "chi-map-view";
/** Set once the first-visit welcome has been closed, so it only shows once */
const WELCOME_KEY = "chi-welcome-seen-v1";
/** Topics that always show their name on the map (the biggest ones); fewer on small screens */
const NAMED_TOPICS = { wide: 8, compact: 5 };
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
  /** Your matches from "Find people like me": List view and the flower tooltip count them per topic */
  matchedIds?: ReadonlySet<ID>;
  /** Shows an "About" button next to the view controls */
  onOpenAbout?: () => void;
  /** Which map this is: everyone, or your saved people as cards (shows a switcher) */
  mapView?: MapView;
  onMapViewChange?: (view: MapView) => void;
  /** How many people you've saved, shown on the switcher */
  myCounts?: { people: number };
  /** Research topics, one flower each; bigger flowers have more people */
  topics?: TopicFlower[];
  /** Tracks, for search (they open their details panel; they aren't drawn) */
  tracks?: Track[];
  programme?: ProgrammeData | null;
  onFocusChange?: (index: number) => void;
  /** A person was picked in search (their topic opens, and its panel scrolls to them), or null */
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
    subtitle: "Your saved people",
  },
  { view: "card", label: "My card", subtitle: "Make a card to show people you meet" },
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
  title = "CHI Find Your People",
  subtitle = "Find people that align with your interests at CHI.",
  className,
}: FlowerMapProps) {
  const flowers = useMemo(() => toFlowerData(topics), [topics]);

  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sceneRef = useRef<FlowerScene | null>(null);
  /** Bumped each time a new scene is up, so the flower name tags are handed to it */
  const [sceneReady, setSceneReady] = useState(0);
  const flowerLabelEls = useRef<Array<HTMLDivElement | null>>([]);
  // First visit: a short welcome over the map (WELCOME_KEY remembers it was closed)
  const [welcome, setWelcome] = useState(() => !loadJSON<boolean>(WELCOME_KEY));
  const welcomeButtonRef = useRef<HTMLButtonElement>(null);
  const closeWelcome = () => {
    setWelcome(false);
    saveJSON(WELCOME_KEY, true);
  };
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const searchListId = useId();

  // scene state, mirrored from the engine through callbacks
  const [focusIndex, setFocusIndex] = useState(-1); // flower being viewed, -1 = overview
  const [hoverIndex, setHoverIndex] = useState(-1);
  // UI state owned by React
  // List view: the same topics and people as the map, as a plain list (for screen readers,
  // keyboard users, or anyone who prefers it).
  const [listView, setListView] = useState(
    () => loadJSON<string>(VIEW_KEY) === "list",
  );
  const listViewRef = useRef(listView);
  // One of your own maps with nothing in it yet: no scene to draw, just a note on how to fill it
  // "My people" with people saved: shown as cards instead of flowers
  const savedPeople = useSavedPeople();
  const showCards = mapView === "people" && savedPeople.length > 0;
  const isEmpty = mapView === "people" ? !showCards : mapView === "card" ? false : mapView !== "all" && topics.length === 0;
  // "My card": the card builder in the map's place
  const showBuilder = mapView === "card";
  // No flowers on screen: an empty map, the people cards, or the card builder
  const noScene = isEmpty || showCards || showBuilder;
  const isEmptyRef = useRef(noScene);
  isEmptyRef.current = noScene;
  useEffect(() => {
    sceneRef.current?.setHidden(listViewRef.current || noScene);
  }, [noScene]);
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

  const hintRef = useRef<HTMLDivElement>(null); // help card
  const dockRef = useRef<HTMLDivElement>(null); // buttons + search bar at the bottom

  /* The dock's (buttons + search bar) height, for the "My people" cards to fit above it (see
     .is-compact .map-people in App.css). */
  useLayoutEffect(() => {
    const root = rootRef.current,
      dock = dockRef.current;
    if (!root || !dock) return;
    const set = () => root.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(dock, { box: "border-box" });
    return () => ro.disconnect();
  }, [isCompact]);

  /* Compact layout: the help card sits across the top of the map and the buttons and search along
     the bottom, so the overview is fitted between them instead of under them. Re-measured whenever
     either changes size (text wraps differently, buttons hide). */
  useLayoutEffect(() => {
    const host = hostRef.current,
      hint = hintRef.current,
      dock = dockRef.current;
    if (!host || !hint || !dock) return;
    const GAP = 8;
    const measure = () => {
      const scene = sceneRef.current;
      if (!scene) return;
      if (!isCompact) return scene.setFrameInsets(0, 0);
      const box = host.getBoundingClientRect();
      const top = hint.getBoundingClientRect().bottom - box.top + GAP;
      const bottom = box.bottom - dock.getBoundingClientRect().top + GAP;
      scene.setFrameInsets(top, bottom);
    };
    measure();
    const ro = new ResizeObserver(measure);
    [host, hint, dock].forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [isCompact, sceneReady]); // sceneReady: a new scene (map switch) needs the insets too

  /* ----- create / destroy the three.js scene ----- */
  /** A scene has been shown before, so a new one is a switch (see MAP_SWITCH_SETTLE) */
  const sceneBuiltRef = useRef(false);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setFocusIndex(-1);
    setHoverIndex(-1);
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
        setSceneReady((v) => v + 1);
        resizeObserver = new ResizeObserver(() => scene?.resize());
        resizeObserver.observe(host);
      }, settle);
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      resizeObserver?.disconnect();
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [flowers, onFocusChange, onPersonSelect]);

  function build(host: HTMLElement): FlowerScene {
    const scene = createFlowerScene(host, flowers, {
      onFocusChange: (i) => {
        setFocusIndex(i);
        onFocusChange?.(i);
        onPersonSelect?.(null); // a person picked in search is set again just after (see selectOption)
        const g = flowers[i];
        setAnnouncement(
          g
            ? `Showing ${g.name}, ${peopleCount(g.size)}. Use the back button to return.`
            : "Showing all topics.",
        );
      },
      onHoverChange: setHoverIndex,
    });
    scene.setHidden(listViewRef.current || isEmptyRef.current);
    sceneRef.current = scene;
    return scene;
  }

  /* ----- your matches: how many are in each topic (List view and the flower tooltip) ----- */
  const matchedTips = useMemo(
    () =>
      topics.map((t) =>
        t.people.flatMap((p, j) => (matchedIds.has(p.id) ? [j] : [])),
      ),
    [topics, matchedIds],
  );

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
      // a person: their topic's panel scrolls to them
      const person = o.tipIndex >= 0 ? topics[o.topicIndex]?.people[o.tipIndex] : undefined;
      if (person) onPersonSelect?.(person.id);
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
  const setList = (on: boolean) => {
    listViewRef.current = on;
    setListView(on);
    saveJSON(VIEW_KEY, on ? "list" : "map");
    sceneRef.current?.setHidden(on || isEmptyRef.current);
    setAnnouncement(on ? "List view" : "Map view");
  };
  // List view: always the topics (the open one marked); a topic's people are in its panel
  const topicPanelOpen = !!activePanel?.startsWith("topic-");
  // Move focus into the list when it opens
  const listFocusRun = useRef(false);
  useEffect(() => {
    if (!listFocusRun.current) {
      listFocusRun.current = true; // not on page load, even if List view was remembered
      return;
    }
    if (listView) listHeadingRef.current?.focus({ preventScroll: true });
  }, [listView]);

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
    // Watch the buttons' and switcher's full size (border box): on small screens only their padding
    // changes, which a plain observer (content box) doesn't notice, leaving the highlight too far right
    const ro = new ResizeObserver(place);
    ro.observe(group, { box: "border-box" });
    group.querySelectorAll(".map-view-btn").forEach((b) => ro.observe(b, { box: "border-box" }));
    return () => {
      cancelAnimationFrame(ready);
      ro.disconnect();
    };
  }, [mapView, onMapViewChange, myCounts?.people, isCompact, isTiny]);

  // The welcome shows on the overview of the main map only, and not over a panel
  const showWelcome = welcome && mapView === "all" && !focused && !activePanel && !listView;
  // Help text in the corner. Hidden while a flower or a panel (schedule, people, about) is open.
  const showHint = !focused && !activePanel && !listView && !noScene && !showWelcome;
  const meaningHint = `Each flower is a research topic. Bigger flowers have more people presenting. ${
    isTouch ? "Tap" : "Click"
  } one to see who they are.`;
  const controlsHint = isTouch
    ? "Drag to move, pinch to zoom, twist two fingers to turn."
    : "Drag to turn, scroll to zoom.";

  useEffect(() => {
    if (!showWelcome) return;
    welcomeButtonRef.current?.focus({ preventScroll: true });
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") closeWelcome();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWelcome]);

  // The biggest topics always show their name on the map (the scene places them each frame)
  const namedCount = isCompact ? NAMED_TOPICS.compact : NAMED_TOPICS.wide;
  const namedTopics = useMemo(
    () =>
      new Set(
        flowers
          .map((f, i) => ({ i, size: f.size }))
          .sort((a, b) => b.size - a.size)
          .slice(0, namedCount)
          .map((f) => f.i),
      ),
    [flowers, namedCount],
  );
  useLayoutEffect(() => {
    sceneRef.current?.setFlowerLabels(flowers.map((_, i) => flowerLabelEls.current[i] ?? null));
  }, [sceneReady, namedTopics, flowers]);

  return (
    <div
      ref={rootRef}
      className={[
        "flower-map",
        isCompact ? "is-compact" : "",
        isTiny ? "is-tiny" : "",
        listView ? "is-list" : "",
        noScene ? "is-empty" : "",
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
        {/* About: a small link rather than one of the main buttons */}
        {onOpenAbout && !focused && activePanel !== "about" && (
          <button type="button" className="map-about-link map-about-link-title" onClick={onOpenAbout}>
            About this map
          </button>
        )}
      </header>

      {/* The main thing to do here: right under the title, on every view. Faded out (not removed) while a flower is open */}
      {onOpenPeople && (
        <div
          className={`map-start${focused || activePanel === "people" ? " is-hidden" : ""}`}
          inert={!!focused || activePanel === "people"}
        >
          <button type="button" className="map-btn map-primary-btn" onClick={onOpenPeople}>
            Find people like me
          </button>
          {/* phones: the About link sits here, as the subtitle can fill its line */}
          {onOpenAbout && activePanel !== "about" && (
            <button type="button" className="map-about-link map-about-link-start" onClick={onOpenAbout}>
              About this map
            </button>
          )}
        </div>
      )}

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
            const count = view === "people" ? myCounts?.people : undefined;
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
          <p>
            No people saved yet. Save people from “Find people like me”, a
            topic or search, and they’ll show here as cards.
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
        </div>
      )}

      {/* "My card": build your own card */}
      {showBuilder && (
        <div className="map-card-builder">
          <MyCardBuilder programme={programme} />
        </div>
      )}

      {/* "My people" as cards, one per saved person */}
      {showCards && !listView && (
        <div className="map-people">
          <PeopleCarousel people={savedPeople} />
        </div>
      )}

      {/* Always rendered and faded with the overview buttons (not added/removed), so it doesn't pop */}
      {/* Help card (text can be copied): how to use it first, in bold, then what it shows */}
      <div
        ref={hintRef}
        className={`map-hint${showHint ? "" : " is-hidden"}`}
        aria-hidden={!showHint}
      >
        <p className="map-hint-meaning">{meaningHint}</p>
        <p className="map-hint-controls">{controlsHint}</p>
      </div>

      {/* The biggest topics' names, placed over their flowers by the scene (List view has them all) */}
      {flowers.map((f, i) =>
        namedTopics.has(i) ? (
          <div
            key={`name-${f.name}`}
            ref={(el) => {
              flowerLabelEls.current[i] = el;
            }}
            className="topic-label"
            aria-hidden="true"
          >
            {f.name}
          </div>
        ) : null,
      )}

      {/* First visit: what this is and where to start */}
      {showWelcome && (
        <div className="map-welcome" role="dialog" aria-labelledby="map-welcome-title">
          <h2 id="map-welcome-title">Find your people at CHI 2027</h2>
          <ol>
            <li>Each flower is a research topic. Bigger flowers have more people presenting.</li>
            <li>Answer three quick questions to find people whose work is like yours.</li>
            <li>Save the ones you’d like to meet, and make a card to show them.</li>
          </ol>
          <div className="map-welcome-actions">
            {onOpenPeople && (
              <button
                ref={welcomeButtonRef}
                type="button"
                className="map-btn map-primary-btn"
                onClick={() => {
                  closeWelcome();
                  onOpenPeople();
                }}
              >
                Find people like me
              </button>
            )}
            <button type="button" className="map-btn" onClick={closeWelcome}>
              Explore the map
            </button>
          </div>
        </div>
      )}

      {/* Always rendered and faded in/out (not added/removed), so it doesn't pop in and out */}
      <button
        type="button"
        className={`map-btn map-back-btn${focused ? "" : " is-hidden"}`}
        inert={!focused}
        onClick={() => sceneRef.current?.showAll()}
      >
        &#8592; All topics
      </button>

      {/* List view: the topics (or one topic's people) as buttons that do what clicking the map does */}
      {listView && !showBuilder && (
        <MapList
          topics={topics}
          focusIndex={focusIndex}
          topicPanelOpen={topicPanelOpen}
          matchedTips={matchedTips}
          headingRef={listHeadingRef}
          onOpenTopic={(i) => sceneRef.current?.openFlower(i)}
          onShowAll={() => sceneRef.current?.showAll()}
        />
      )}

      {/* List view: desktop, under the main buttons; phones, top right by the map switcher */}
      <div className="map-controls">
        <button
          type="button"
          className={`map-btn${listView ? " is-pressed" : ""}`}
          aria-pressed={listView}
          onClick={() => setList(!listView)}
          hidden={mapView === "card"}
        >
          <span className="label-long">List view</span>
          <span className="label-short">List view</span>
        </button>
      </div>

      <div className="map-dock" ref={dockRef}>
        {/* Schedule tools, quieter than "Find people like me". Desktop: top-right. Phones: a row at the bottom. */}
        {(onOpenQuiz || onOpenSaved) && (
          // Faded out (not removed) while a flower is open, so closing doesn't make them pop in
          <div
            className={`map-actions${focused ? " is-hidden" : ""}`}
            inert={!!focused}
          >
            {onOpenSaved && activePanel !== "saved" && (
              <button
                type="button"
                className="map-btn map-action-btn map-quiet-btn map-saved-btn"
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
                className="map-btn map-action-btn map-quiet-btn map-plan-btn"
                onClick={onOpenQuiz}
              >
                <span className="label-long">Plan my schedule</span>
                <span className="label-short">Plan</span>
              </button>
            )}
          </div>
        )}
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
