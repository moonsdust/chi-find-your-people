// List view: the map's topics (or, with a topic open and no panel showing it, that topic's people)
// as a plain list of buttons that do exactly what clicking a flower or a tip does.
//
// To make 40 topics quick to get through with a keyboard or screen reader: a filter box, a sort
// (most people first, like the map, or A-Z), and the count in the heading. After "Find people like
// me", topics with your matches come first. Each topic can be previewed in place (its busiest
// presenters, and the topic it shares the most people with) before opening it.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Ref } from "react";
import type { ID } from "../../types/programmeData";
import type { TopicFlower } from "../../utils/topicPeople";
import { FuzzyIndex } from "../../utils/fuzzy";
import { peopleCount, plural } from "../../utils/programme";
import { flowerTint } from "./flowerScene";

type Sort = "size" | "az";
/** Presenters shown in a topic's preview */
const PREVIEW_PEOPLE = 3;

/** "#3f5f98" -> [hue 0-1, saturation 0-1, lightness 0-1] */
function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = ((n >> 16) & 255) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

/** For each topic, the other topic it shares the most people with (and how many), or null */
function closestTopics(topics: TopicFlower[]) {
  const topicsOf = new Map<ID, number[]>();
  topics.forEach((t, i) =>
    t.people.forEach((p) => {
      const list = topicsOf.get(p.id);
      if (list) list.push(i);
      else topicsOf.set(p.id, [i]);
    }),
  );
  const shared = topics.map(() => new Map<number, number>());
  for (const list of topicsOf.values())
    for (const a of list) for (const b of list) if (a !== b) shared[a].set(b, (shared[a].get(b) ?? 0) + 1);
  return shared.map((m) => {
    let best: { index: number; count: number } | null = null;
    for (const [index, count] of m) if (!best || count > best.count) best = { index, count };
    return best;
  });
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MapList({
  topics,
  focusIndex,
  activeTipIndex,
  showPeopleList,
  topicPanelOpen,
  matchedIds,
  matchedTips,
  headingRef,
  onOpenTopic,
  onShowAll,
  onSelectTip,
}: {
  topics: TopicFlower[];
  /** The open topic, or -1 */
  focusIndex: number;
  /** The picked person on the open topic, or -1 */
  activeTipIndex: number;
  /** List the open topic's people (when no panel is showing them) instead of the topics */
  showPeopleList: boolean;
  /** The open topic's people are in the topic panel */
  topicPanelOpen: boolean;
  matchedIds: ReadonlySet<ID>;
  /** Per topic, the positions of your matches among its people */
  matchedTips: number[][];
  headingRef: Ref<HTMLHeadingElement>;
  onOpenTopic: (index: number) => void;
  onShowAll: () => void;
  onSelectTip: (index: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("size");
  const [previewed, setPreviewed] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const open = focusIndex >= 0 ? topics[focusIndex] : undefined;

  // Each topic's shade of blue, the same as its flower (from the map's base blue in App.css)
  const [baseBlue, setBaseBlue] = useState("#3f5f98");
  useLayoutEffect(() => {
    const v = navRef.current && getComputedStyle(navRef.current).getPropertyValue("--scene-blue-mid").trim();
    if (v && /^#[0-9a-f]{6}$/i.test(v)) setBaseBlue(v);
  }, []);
  const shades = useMemo(() => {
    const [h, s, l] = hexToHsl(baseBlue);
    return topics.map((_, i) => {
      const tint = flowerTint(i);
      const hue = (((h + tint.hue) % 1) + 1) % 1;
      const light = Math.min(1, Math.max(0, l + tint.lightness));
      return `hsl(${Math.round(hue * 360)} ${Math.round(s * 100)}% ${Math.round(light * 100)}%)`;
    });
  }, [topics, baseBlue]);

  const closest = useMemo(() => closestTopics(topics), [topics]);
  const maxPeople = Math.max(1, ...topics.map((t) => t.people.length));

  // Filter: topic names, or (with a topic's people listed) names and places; typos are fine
  const q = query.trim();
  const topicIndex = useMemo(() => new FuzzyIndex(topics.map((t) => [{ text: t.label, weight: 3 }])), [topics]);
  const peopleIndex = useMemo(
    () =>
      open
        ? new FuzzyIndex(
            open.people.map((p) => [
              { text: p.name, weight: 3 },
              { text: p.affiliation, weight: 1.5 },
            ]),
          )
        : null,
    [open],
  );

  const topicOrder = useMemo(() => {
    let list = topics.map((_, i) => i);
    if (q) {
      const hits = topicIndex.search(q, { typing: true });
      list = list.filter((i) => hits.has(i));
    }
    return list.sort((a, b) =>
      sort === "size"
        ? topics[b].people.length - topics[a].people.length || topics[a].label.localeCompare(topics[b].label)
        : topics[a].label.localeCompare(topics[b].label),
    );
  }, [topics, q, sort, topicIndex]);
  // After "Find people like me": topics with your matches get their own group at the top, in the
  // chosen sort. Not when every topic has matches (e.g. the "My people" map): one group says nothing.
  const hasMatches = (i: number) => (matchedTips[i]?.length ?? 0) > 0;
  const grouped = topics.some((_, i) => hasMatches(i)) && !topics.every((_, i) => hasMatches(i));
  const yours = grouped ? topicOrder.filter(hasMatches) : [];
  const rest = grouped ? topicOrder.filter((i) => !hasMatches(i)) : topicOrder;

  const peopleOrder = useMemo(() => {
    if (!open) return [];
    const all = open.people.map((_, j) => j);
    if (!q || !peopleIndex) return all;
    const hits = peopleIndex.search(q, { typing: true });
    return all.filter((j) => hits.has(j));
  }, [open, q, peopleIndex]);

  const shownCount = showPeopleList ? peopleOrder.length : topicOrder.length;
  const totalCount = showPeopleList ? (open?.people.length ?? 0) : topics.length;
  const what = showPeopleList ? "people" : "topics";

  const topicRow = (i: number) => {
    const t = topics[i];
    const matches = matchedTips[i]?.length ?? 0;
    const isPreviewed = previewed === t.id;
    const near = closest[i];
    const previewId = `map-list-preview-${t.id}`;
    return (
      <li key={`topic-${t.id}`}>
        <div className="map-list-row">
          <button
            type="button"
            className="map-list-main"
            aria-current={i === focusIndex ? "true" : undefined}
            onClick={() => (i === focusIndex ? onShowAll() : onOpenTopic(i))}
          >
            <span className="map-list-name">{t.label}</span>
            <span className="map-list-meta">
              {peopleCount(t.people.length)}
              {matches > 0 && `, ${matches} of your matches`}
            </span>
            <span className="sr-only">{i === focusIndex ? ", open; choose to close" : ", opens its people"}</span>
            {/* the map's "bigger flower = more people", in the flower's own blue */}
            <span
              className="map-list-bar"
              aria-hidden="true"
              style={{ "--share": t.people.length / maxPeople, "--shade": shades[i] } as CSSProperties}
            />
          </button>
          <button
            type="button"
            className="map-list-peek"
            aria-expanded={isPreviewed}
            aria-controls={previewId}
            aria-label={`Preview ${t.label}`}
            onClick={() => setPreviewed(isPreviewed ? null : t.id)}
          >
            <ChevronIcon />
          </button>
        </div>
        {isPreviewed && (
          <div id={previewId} className="map-list-preview">
            <p>
              {plural(t.talkCount, "talk")}. Presenting the most:{" "}
              {t.people
                .slice(0, PREVIEW_PEOPLE)
                .map((p) => `${p.name} (${plural(p.talks.length, "talk")})`)
                .join(", ")}
              .
            </p>
            {near && (
              <p>
                Shares the most people with {topics[near.index].label} ({peopleCount(near.count)}).
              </p>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <nav ref={navRef} className="map-list" aria-labelledby="map-list-title">
      <h2 id="map-list-title" ref={headingRef} tabIndex={-1}>
        {showPeopleList && open ? `People in ${open.label}` : "All topics"}{" "}
        <span className="map-list-count">({totalCount})</span>
      </h2>
      <p>
        {showPeopleList
          ? "Choose a person to see their talks. “All topics” goes back."
          : topicPanelOpen && open
            ? `${open.label} is open in the panel, with everyone presenting on it.`
            : "Longer bars have more people. Choose a topic to see who’s presenting."}
      </p>

      <div className="map-list-tools">
        <label htmlFor="map-list-filter" className="sr-only">
          Filter {what}
        </label>
        <input
          id="map-list-filter"
          type="search"
          autoComplete="off"
          placeholder={showPeopleList ? "Filter people…" : "Filter topics…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!showPeopleList && (
          <div className="map-list-sort" role="group" aria-label="Sort topics">
            {(
              [
                ["size", "Most people"],
                ["az", "A–Z"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={sort === id} onClick={() => setSort(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="map-list-status" aria-live="polite">
        {q ? (shownCount === 0 ? `No ${what} match “${q}”.` : `Showing ${shownCount} of ${totalCount} ${what}.`) : ""}
      </p>

      {showPeopleList && open ? (
        <ul>
          {peopleOrder.map((j) => {
            const p = open.people[j];
            return (
              <li key={`person-${p.id}`}>
                <button type="button" aria-pressed={j === activeTipIndex} onClick={() => onSelectTip(j)}>
                  <span className="map-list-name">
                    {p.name}
                    {matchedIds.has(p.id) ? " (your match)" : ""}
                  </span>
                  <span className="map-list-meta">{p.affiliation || plural(p.talks.length, "talk")}</span>
                  <span className="sr-only">, shows their talks</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          {yours.length > 0 && (
            <>
              <h3 className="map-list-group">Your topics</h3>
              <ul>{yours.map(topicRow)}</ul>
              {rest.length > 0 && <h3 className="map-list-group">All other topics</h3>}
            </>
          )}
          {rest.length > 0 && <ul>{rest.map(topicRow)}</ul>}
        </>
      )}
    </nav>
  );
}
