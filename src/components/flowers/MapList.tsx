// List view shows the map's topics as buttons that act like the flowers. A filter, a sort and
// the count in the heading make 40 topics quick to scan with a keyboard or screen reader.
// On the "My people" map, the saved people come first and their topics after.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Ref } from "react";
import type { ID } from "../../types/programmeData";
import type { TopicFlower } from "../../utils/topicPeople";
import { FuzzyIndex } from "../../utils/fuzzy";
import { peopleCount, plural } from "../../utils/programme";
import { flowerTint } from "./flowerScene";

type Sort = "size" | "az";
const PREVIEW_PEOPLE = 3;

// e.g. "#3f5f98" to [hue, saturation, lightness], each 0 to 1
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

// Other topic sharing the most people with each topic (and the count), or null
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
  topicPanelOpen,
  matchedTips,
  headingRef,
  people,
  onOpenTopic,
  onOpenPerson,
  onShowAll,
}: {
  topics: TopicFlower[];
  // -1 for none
  focusIndex: number;
  topicPanelOpen: boolean;
  // Positions of matches among each topic's people
  matchedTips: number[][];
  headingRef: Ref<HTMLHeadingElement>;
  // Saved people, listed before the topics ("My people" map)
  people?: { id: ID; name: string; affiliation: string }[];
  onOpenTopic: (index: number) => void;
  // Opens a person's main topic with them picked, as search does
  onOpenPerson?: (topicIndex: number, tipIndex: number) => void;
  onShowAll: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("size");
  const [previewed, setPreviewed] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const open = focusIndex >= 0 ? topics[focusIndex] : undefined;

  // Same shade as each flower (from the base blue in App.css)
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

  // Fuzzy, so typos match
  const q = query.trim();
  const topicIndex = useMemo(() => new FuzzyIndex(topics.map((t) => [{ text: t.label, weight: 3 }])), [topics]);

  // Each person's main topic, the one with most of their sessions, or none
  const mainTopic = useMemo(() => {
    const best = new Map<ID, { topicIndex: number; tipIndex: number; sessions: number }>();
    topics.forEach((t, topicIndex) =>
      t.people.forEach((p, tipIndex) => {
        const was = best.get(p.id);
        if (!was || p.sessions.length > was.sessions) best.set(p.id, { topicIndex, tipIndex, sessions: p.sessions.length });
      }),
    );
    return best;
  }, [topics]);
  const peopleIndex = useMemo(
    () => new FuzzyIndex((people ?? []).map((p) => [{ text: p.name, weight: 3 }, { text: p.affiliation, weight: 1 }])),
    [people],
  );
  const peopleOrder = useMemo(() => {
    const list = people ?? [];
    if (!q) return list;
    const hits = peopleIndex.search(q, { typing: true });
    return list.filter((_, i) => hits.has(i));
  }, [people, q, peopleIndex]);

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
  // Topics with matches get their own group at the top, unless every topic has matches (e.g. the
  // "My people" map), where a group would say nothing
  const hasMatches = (i: number) => (matchedTips[i]?.length ?? 0) > 0;
  const grouped = topics.some((_, i) => hasMatches(i)) && !topics.every((_, i) => hasMatches(i));
  const yours = grouped ? topicOrder.filter(hasMatches) : [];
  const rest = grouped ? topicOrder.filter((i) => !hasMatches(i)) : topicOrder;

  const shownCount = topicOrder.length + (people ? peopleOrder.length : 0);
  const totalCount = topics.length + (people?.length ?? 0);
  const what = people ? "people and topics" : "topics";

  const personRow = (p: { id: ID; name: string; affiliation: string }) => {
    const main = mainTopic.get(p.id);
    const label = (
      <>
        <span className="map-list-name">{p.name}</span>
        <span className="map-list-meta">{main ? topics[main.topicIndex].label : p.affiliation.split(",")[0]}</span>
      </>
    );
    return (
      <li key={`person-${p.id}`}>
        {main && onOpenPerson ? (
          <button type="button" onClick={() => onOpenPerson(main.topicIndex, main.tipIndex)}>
            {label}
            <span className="sr-only">, opens {topics[main.topicIndex].label}</span>
          </button>
        ) : (
          <div className="map-list-item">{label}</div>
        )}
      </li>
    );
  };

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
            {/* Bar length shows people count, in the flower's own blue */}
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
              {plural(t.sessionCount, "session")}. Presenting the most:{" "}
              {t.people
                .slice(0, PREVIEW_PEOPLE)
                .map((p) => `${p.name} (${plural(p.sessions.length, "session")})`)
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
        {people ? "My people" : "All topics"}{" "}
        <span className="map-list-count">({people ? people.length : topics.length})</span>
      </h2>
      <p>
        {topicPanelOpen && open
          ? `${open.label} is open in the panel, with everyone presenting on it.`
          : people
            ? "Choose a person to see them in their main topic. Their topics are listed after them."
            : "Longer bars have more people. Choose a topic to see who's presenting."}
      </p>

      <div className="map-list-tools">
        <label htmlFor="map-list-filter" className="sr-only">
          Filter {what}
        </label>
        <input
          id="map-list-filter"
          type="search"
          autoComplete="off"
          placeholder={people ? "Filter people and topics…" : "Filter topics…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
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
      </div>
      <p className="map-list-status" aria-live="polite">
        {q ? (shownCount === 0 ? `No ${what} match “${q}”.` : `Showing ${shownCount} of ${totalCount} ${what}.`) : ""}
      </p>

      {people && peopleOrder.length > 0 && <ul>{peopleOrder.map(personRow)}</ul>}
      {people && topicOrder.length > 0 && <h3 className="map-list-group">Their topics</h3>}

      {yours.length > 0 && (
        <>
          <h3 className="map-list-group">Your topics</h3>
          <ul>{yours.map(topicRow)}</ul>
          {rest.length > 0 && <h3 className="map-list-group">All other topics</h3>}
        </>
      )}
      {rest.length > 0 && <ul>{rest.map(topicRow)}</ul>}
    </nav>
  );
}
