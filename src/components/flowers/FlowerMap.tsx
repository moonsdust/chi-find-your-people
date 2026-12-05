"use client";

import { TextMorph } from "torph/react";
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
import logo from "../../assets/logo.svg";
import { DemoImage } from "../ui/DemoImage";
import peopleCardsImage from "../../assets/people-cards.png";

// Remembers whether List view was on, so it opens that way next time
const VIEW_KEY = "chi-map-view";
// Set once the welcome is closed, so it only shows on the first visit
const WELCOME_KEY = "chi-welcome-seen-v1";
// Topics that always show their name on the map (the biggest). Fewer on small screens.
const NAMED_TOPICS = { wide: 8, compact: 5 };
import {
  createFlowerScene,
  type FlowerData,
  type FlowerScene,
} from "./flowerScene";

export interface FlowerMapControls {
  showAll(): void;
  openFlower(index: number): void;
}

export interface FlowerMapProps {
  controlsRef?: Ref<FlowerMapControls>;
  onOpenQuiz?: () => void;
  onOpenSaved?: () => void;
  savedCount?: number;
  onOpenPeople?: () => void;
  // Open panel, so its own button is hidden
  activePanel?: string | null;
  // Matches from "Find people like me". List view and the tooltip count them per topic.
  matchedIds?: ReadonlySet<ID>;
  onOpenAbout?: () => void;
  // Everyone, or saved people as cards. Shows a switcher.
  mapView?: MapView;
  onMapViewChange?: (view: MapView) => void;
  myCounts?: { people: number };
  topics?: TopicFlower[];
  // Tracks, for search. They open a details panel and aren't drawn.
  tracks?: Track[];
  programme?: ProgrammeData | null;
  onFocusChange?: (index: number) => void;
  // Person picked in search, or null. Their topic opens and its panel scrolls to them.
  onPersonSelect?: (personId: ID | null) => void;
  onOpenTrack?: (
    trackIndex: number,
    filter?: { contentId: number | null; contentTypeId: number | null },
  ) => void;
  // Enter with no suggestion picked opens the results page
  onSearchSubmit?: (query: string) => void;
  title?: string;
  subtitle?: string;
  className?: string;
}

interface SearchOption {
  kind: "topic" | "person" | "track" | "session";
  topicIndex: number;
  tipIndex: number;
  trackIndex: number;
  label: string;
  // Text that search matches, with a weight for each part
  fields: Field[];
  meta: string;
  color?: string;
  contentId?: number;
  contentTypeId?: number;
}

// Shortens "CHI 2026 Posters" to "Posters" for search tags
const shortTrack = (name: string) => name.replace(/^CHI \d{4}\s+/, "");

// Search tag groups. Each group is capped so nothing needs scrolling.
const SEARCH_SECTIONS: {
  kind: SearchOption["kind"];
  title: string;
  max: number;
}[] = [
  { kind: "topic", title: "Topics", max: 6 },
  { kind: "person", title: "People", max: 6 },
  { kind: "track", title: "Tracks", max: 4 },
  { kind: "session", title: "Sessions", max: 4 },
];

const toFlowerData = (topics: TopicFlower[]): FlowerData[] =>
  topics.map((t) => ({
    name: t.label,
    tips: t.people.map((p) => ({ label: p.name, id: p.id })),
    size: t.people.length,
  }));

const NO_MATCHES: ReadonlySet<ID> = new Set();

// Wait for the switcher slide (280ms in App.css) plus a frame before building a new map
const MAP_SWITCH_SETTLE = 300;

const MAP_VIEWS: { view: MapView; label: string; subtitle: string }[] = [
  { view: "all", label: "Everyone", subtitle: "Find your people" },
  {
    view: "people",
    label: "My people",
    subtitle: "Your saved people as cards",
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
  subtitle = "Find people who align with your research interests at CHI.",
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
  // Goes up each time a new scene is ready, so the name tags are passed to it
  const [sceneReady, setSceneReady] = useState(0);
  const flowerLabelEls = useRef<Array<HTMLDivElement | null>>([]);
  // Welcome shown over the map on the first visit (WELCOME_KEY remembers when it's closed)
  const [welcome, setWelcome] = useState(() => !loadJSON<boolean>(WELCOME_KEY));
  const welcomeButtonRef = useRef<HTMLButtonElement>(null);
  const closeWelcome = () => {
    setWelcome(false);
    saveJSON(WELCOME_KEY, true);
  };
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const searchListId = useId();

  const [focusIndex, setFocusIndex] = useState(-1);
  const [hoverIndex, setHoverIndex] = useState(-1);
  // List view shows the map's topics and people as a plain list, for screen readers, keyboard
  // users and anyone who prefers it
  const [listView, setListView] = useState(
    () => loadJSON<string>(VIEW_KEY) === "list",
  );
  const listViewRef = useRef(listView);
  const savedPeople = useSavedPeople();
  const showCards = mapView === "people" && savedPeople.length > 0;
  const isEmpty = mapView === "people" ? !showCards : mapView === "card" ? false : mapView !== "all" && topics.length === 0;
  const showBuilder = mapView === "card";
  // Bumped each time the "My people" count goes up, so its badge remounts and pulses
  const peopleTotal = myCounts?.people ?? 0;
  const [lastPeopleTotal, setLastPeopleTotal] = useState(peopleTotal);
  const [countBump, setCountBump] = useState(0);
  if (peopleTotal !== lastPeopleTotal) {
    if (peopleTotal > lastPeopleTotal) setCountBump((n) => n + 1);
    setLastPeopleTotal(peopleTotal);
  }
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

  // Track the map's own width. The layout follows the map's size, not the window's, since the
  // sidebar can shrink the map to half the screen.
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

  const hintRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  // Height of the bottom buttons and search bar, so the people cards fit above them
  // (see `.is-compact .map-people` in App.css)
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

  // In the compact layout the help card covers the top of the map and the buttons and search
  // cover the bottom, so the overview fits between them. Measured again when either resizes.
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
  }, [isCompact, sceneReady]); // a new scene (map switch) needs the insets too

  // Whether a scene was shown before, so a new one counts as a switch (see MAP_SWITCH_SETTLE)
  const sceneBuiltRef = useRef(false);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setFocusIndex(-1);
    setHoverIndex(-1);
    // Built after the next paint so the click isn't delayed. On a map switch it also waits for the
    // switcher slide (MAP_SWITCH_SETTLE), since building blocks the page and would freeze it.
    // The old frame stays on the canvas until the new scene draws (see sharedRenderer).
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
        onPersonSelect?.(null); // a person picked in search is set again right after (see selectOption)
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

  const matchedTips = useMemo(
    () =>
      topics.map((t) =>
        t.people.flatMap((p, j) => (matchedIds.has(p.id) ? [j] : [])),
      ),
    [topics, matchedIds],
  );

  // Built once per map and kept, so switching between Everyone, My people and My card is instant.
  // The fuzzy index (about 250ms) is built on the first keystroke, not on the map switch click.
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
    // Each person once, on the flower of their main topic (the one with most of their sessions)
    const tipOf = topics.map((t) => new Map(t.people.map((p, j) => [p.id, j])));
    const seen = new Set<ID>();
    topics.forEach((t, i) =>
      t.people.forEach((p, j) => {
        if (seen.has(p.id)) return;
        let best = i,
          bestJ = j,
          bestSessions = p.sessions.length;
        tipOf.forEach((m, k) => {
          const q = m.get(p.id);
          if (
            k !== i &&
            q !== undefined &&
            topics[k].people[q].sessions.length > bestSessions
          ) {
            best = k;
            bestJ = q;
            bestSessions = topics[k].people[q].sessions.length;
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
          // The institution tells people with the same name apart (the topic only sets where the click goes)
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
          t.locations.reduce((n, l) => n + l.timeslots, 0),
          "time slot",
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
          kind: "session",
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

  // Fuzzy search, grouped into tag sections. An empty box returns nothing, so the suggestions
  // stay closed.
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

  const visibleOptions = sections.flatMap((section) => section.items);

  const optionId = (idx: number) => `${searchListId}-o${idx}`;

  useEffect(() => {
    if (activeOption >= 0)
      document
        .getElementById(optionId(activeOption))
        ?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOption]);

  useEffect(() => {
    if (!searchOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!searchRef.current?.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [searchOpen]);

  // Also close it when focus tabs out, so it doesn't stay open over the map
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
      const person = o.tipIndex >= 0 ? topics[o.topicIndex]?.people[o.tipIndex] : undefined;
      if (person) onPersonSelect?.(person.id);
    } else {
      // Tracks and sessions aren't on the map, so open the track details
      onOpenTrack?.(
        o.trackIndex,
        o.kind === "session"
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
      // A suggestion picked with the arrow keys opens directly. Typed text opens its results page,
      // and an empty box opens the first topic.
      if (activeOption >= 0 && visibleOptions[activeOption])
        selectOption(visibleOptions[activeOption]);
      else if (trimmedQuery && onSearchSubmit) submitSearch();
      else if (visibleOptions[0]) selectOption(visibleOptions[0]);
    } else if (e.key === "Escape") {
      setSearchOpen(false);
      inputRef.current?.blur();
    }
  };

  const setList = (on: boolean) => {
    listViewRef.current = on;
    setListView(on);
    saveJSON(VIEW_KEY, on ? "list" : "map");
    sceneRef.current?.setHidden(on || isEmptyRef.current);
    setAnnouncement(on ? "List view" : "Map view");
  };
  // List view always lists topics, with the open one marked. A topic's people are in its panel.
  const topicPanelOpen = !!activePanel?.startsWith("topic-");
  const listFocusRun = useRef(false);
  useEffect(() => {
    if (!listFocusRun.current) {
      listFocusRun.current = true; // not on page load, even when List view was remembered
      return;
    }
    if (listView) listHeadingRef.current?.focus({ preventScroll: true });
  }, [listView]);

  // The tooltip moves on its DOM node directly to avoid rerenders, using `translate` so moves
  // skip layout
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const tip = tooltipRef.current;
    if (!tip) return;
    const r = e.currentTarget.getBoundingClientRect();
    tip.style.translate = `${e.clientX - r.left + 14}px ${e.clientY - r.top + 14}px`;
  };

  const focused = focusIndex >= 0 ? flowers[focusIndex] : undefined;
  const hovered =
    focusIndex < 0 && hoverIndex >= 0 ? flowers[hoverIndex] : undefined;

  // Wait a moment before the first tooltip so passing over a flower doesn't flash it, then switch
  // instantly between flowers. A short grace period keeps it warm across gaps. Only the first
  // tooltip animates in.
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
      // The first entrance (125ms) has played, so the rest appear instantly
      const t = window.setTimeout(() => setTooltipInstant(true), 125);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setTooltipReady(true), 400);
    return () => window.clearTimeout(t);
  }, [hovered, tooltipReady]);

  // Size and place the switcher highlight under the picked button, sliding when the pick changes.
  // Measured again when the buttons resize (counts change, fonts load). No slide on first placement.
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
    // Watch the border box of the switcher and buttons. On small screens only their padding changes,
    // which a content box observer misses, leaving the highlight too far right.
    const ro = new ResizeObserver(place);
    ro.observe(group, { box: "border-box" });
    group.querySelectorAll(".map-view-btn").forEach((b) => ro.observe(b, { box: "border-box" }));
    return () => {
      cancelAnimationFrame(ready);
      ro.disconnect();
    };
  }, [mapView, onMapViewChange, myCounts?.people, isCompact, isTiny]);

  const showWelcome = welcome && mapView === "all" && !focused && !activePanel && !listView;
  const showHint = !focused && !activePanel && !listView && !noScene && !showWelcome;
  const meaningHint = `Each flower is a research topic. ${
    isTouch ? "Tap" : "Click"
  } one to see the people in the topic.`;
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
      {/* First stop for keyboard and screen reader users. Hidden until focused. */}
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
        <h1>
          {title}
          <img className="map-logo" src={logo} alt="" />
        </h1>
        <TextMorph as="span">
          {(focused
            ? `${focused.name}: ${peopleCount(focused.size)}`
            : mapView === "all"
              ? subtitle
              : MAP_VIEWS.find((v) => v.view === mapView)?.subtitle) ?? ""}
        </TextMorph>
        {onOpenAbout && !focused && activePanel !== "about" && (
          <button type="button" className="map-about-link map-about-link-title" onClick={onOpenAbout}>
            About this website & help
          </button>
        )}
      </header>

      {/* Main action, right under the title on every view. Fades out (stays mounted) while a flower is open. */}
      {onOpenPeople && (
        <div
          className={`map-start${focused || activePanel === "people" ? " is-hidden" : ""}`}
          inert={!!focused || activePanel === "people"}
        >
          <button type="button" className="map-btn map-primary-btn" onClick={onOpenPeople}>
            Find people like me
          </button>
          {/* On phones the About link sits here, since the subtitle can fill its line */}
          {onOpenAbout && activePanel !== "about" && (
            <button type="button" className="map-about-link map-about-link-start" onClick={onOpenAbout}>
              About this website & help
            </button>
          )}
        </div>
      )}

      {/* Switch between the main map and personal maps. Fades out (stays mounted) while a flower is open. */}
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
                  <span
                    key={countBump}
                    className={`map-view-count${countBump ? " is-bumped" : ""}`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {isEmpty && (
        <div className="map-empty">
          <p>
            No people saved yet. Save people from “Find people like me”, a
            topic or search, and they'll show here as cards.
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

      {showBuilder && (
        <div className="map-card-builder">
          <MyCardBuilder programme={programme} />
        </div>
      )}

      {showCards && !listView && (
        <div className="map-people">
          <PeopleCarousel people={savedPeople} />
        </div>
      )}

      {/* Always mounted and faded with the overview buttons, so it doesn't pop */}
      {/* Help card text can be copied. It says what the map shows, then how to move it. */}
      <div
        ref={hintRef}
        className={`map-hint${showHint ? "" : " is-hidden"}`}
        aria-hidden={!showHint}
      >
        <p className="map-hint-meaning">{meaningHint}</p>
        <p className="map-hint-controls">{controlsHint}</p>
      </div>

      {/* Names of the biggest topics, placed over their flowers by the scene (List view has them all) */}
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

      {showWelcome && (
        <div className="map-welcome" role="dialog" aria-labelledby="map-welcome-title">
          <h2 id="map-welcome-title">Find your people at CHI 2027</h2>
          <DemoImage
            src={peopleCardsImage}
            width={1068}
            height={676}
            alt="A stack of four saved people cards, the front one showing a name, affiliation, topic, session count and a More button, with a progress bar above and a Next button below"
            caption="People you save show up as cards in “My people”." />
          <ol>
            <li>Answer three questions to find people who have similar interests to yours.</li>
            <li>Save the people you would like to meet. They show up as cards in "My people".</li>
            <li>Make your card in "My card" to show the people you meet.</li>
            <li>Explore the field of Mountain laurels where each flower is a research topic.</li>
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
          </div>
        </div>
      )}

      {/* Always mounted and faded in and out, so it doesn't pop */}
      <button
        type="button"
        className={`map-btn map-back-btn${focused ? "" : " is-hidden"}`}
        inert={!focused}
        onClick={() => sceneRef.current?.showAll()}
      >
        &#8592; All topics
      </button>

      {listView && !showBuilder && (
        <MapList
          topics={topics}
          focusIndex={focusIndex}
          topicPanelOpen={topicPanelOpen}
          matchedTips={matchedTips}
          headingRef={listHeadingRef}
          people={mapView === "people" ? savedPeople : undefined}
          onOpenTopic={(i) => sceneRef.current?.openFlower(i)}
          onOpenPerson={(topicIndex, tipIndex) => {
            // Same order as picking a person in search (see selectOption)
            sceneRef.current?.openFlower(topicIndex);
            const person = topics[topicIndex]?.people[tipIndex];
            if (person) onPersonSelect?.(person.id);
          }}
          onShowAll={() => sceneRef.current?.showAll()}
        />
      )}

      {/* List view toggle. Under the main buttons on desktop, top right by the switcher on phones. */}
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
        {/* Schedule tools, quieter than "Find people like me". Top right on desktop, a bottom row on phones. */}
        {(onOpenQuiz || onOpenSaved) && (
          // Fades out (stays mounted) while a flower is open, so closing doesn't make it pop in
          <div
            className={`map-actions${focused ? " is-hidden" : ""}`}
            inert={!!focused}
          >
            {onOpenSaved && activePanel !== "saved" && (
              <button
                type="button"
                className="map-btn map-action-btn map-quiet-btn map-saved-btn"
                aria-label={`Saved, ${plural(savedCount, "item")}`}
                onClick={onOpenSaved}
              >
                <span>Saved</span>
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
              aria-label="Search topics, people, tracks or sessions"
              placeholder="Search topics, people, sessions…"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
                setActiveOption(-1);
              }}
              onFocus={() => {
                setSearchOpen(true);
                searchIndex(); // build the index before the first keystroke needs it
              }}
              onClick={() => setSearchOpen(true)}
              onKeyDown={onSearchKeyDown}
            />
          </div>
        </div>
      </div>

      {/* A ring and name for each shown person (see shownTips), placed on their tip by the engine.
         Rings ignore the pointer since the scene picks tips itself, but the selected person and
         matches can be reached with Tab. Everyone is listed in the topic panel and List view. */}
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
