// The people in one research topic, shown when its flower is clicked.
// Phones: its own page (the viz is hidden). Desktop: right half of the screen.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ID } from "../../types/programmeData";
import { FuzzyIndex } from "../../utils/fuzzy";
import { peopleCount, plural } from "../../utils/programme";
import {
  isPersonSaved,
  togglePerson,
  useSavedPeople,
} from "../../utils/savedPeople";
import type { TopicMap } from "../../utils/topicPeople";
import { PersonCard } from "../saved/PersonCard";
import { btnBack, btnSecondary, focusRing, iconBtn } from "../ui/styles";

/** People shown at first (and added per "Show more"), so big topics stay short. */
const PEOPLE_LIMIT = 20;

export interface TopicPanelProps {
  topicMap: TopicMap;
  topicIndex: number;
  /** Person picked on the flower (their filament's tip); scrolled to and outlined */
  selectedPersonId: ID | null;
  /** Your matches from "Find people like me": listed first */
  matchedIds: ReadonlySet<ID>;
  onClose: () => void;
  /** Opens "Find people like me" (offered when you have no matches yet) */
  onOpenPeopleQuiz?: () => void;
  className?: string;
}

export default function TopicPanel({
  topicMap,
  topicIndex,
  selectedPersonId,
  matchedIds,
  onClose,
  onOpenPeopleQuiz,
  className = "",
}: TopicPanelProps) {
  const topic = topicMap.topics[topicIndex];
  const savedPeople = useSavedPeople();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PEOPLE_LIMIT);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const selectedRef = useRef<HTMLLIElement>(null);

  // Your matches first, then the topic's own order (most talks on it, then name)
  const people = useMemo(
    () =>
      [...topic.people].sort(
        (a, b) => Number(matchedIds.has(b.id)) - Number(matchedIds.has(a.id)),
      ),
    [topic, matchedIds],
  );
  const matchCount = people.filter((p) => matchedIds.has(p.id)).length;

  // Search by name, affiliation or talk title
  const index = useMemo(
    () =>
      new FuzzyIndex(
        people.map((p) => [
          { text: p.name, weight: 3 },
          { text: p.affiliation, weight: 1 },
          { text: p.talks.map((t) => t.title).join(" "), weight: 1 },
        ]),
      ),
    [people],
  );
  const q = query.trim();
  const filtered = useMemo(
    () =>
      q
        ? [...index.search(q, { typing: true })]
            .sort((a, b) => b[1] - a[1])
            .map(([doc]) => people[doc])
        : people,
    [q, index, people],
  );

  useEffect(() => setLimit(PEOPLE_LIMIT), [topic, q]);

  // A person picked on the flower is always listed, even past the limit
  const selectedPosition = filtered.findIndex((p) => p.id === selectedPersonId);
  const visibleCount = Math.min(
    filtered.length,
    Math.max(limit, selectedPosition + 1),
  );
  const visible = filtered.slice(0, visibleCount);

  // Other topics each person is in, shown as tags ("Also in …")
  const otherTopics = (id: ID) =>
    (topicMap.topicsOf.get(id) ?? [])
      .filter((i) => i !== topicIndex)
      .map((i) => `Also in ${topicMap.topics[i].label}`);

  // New topic: focus its title (for screen readers), reset the search
  useEffect(() => {
    setQuery("");
    titleRef.current?.focus({ preventScroll: true });
  }, [topicIndex]);

  // Picked on the flower: scroll that person into view
  useEffect(() => {
    if (selectedPersonId == null) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    selectedRef.current?.scrollIntoView({
      block: "nearest",
      behavior: reduced ? "auto" : "smooth",
    });
  }, [selectedPersonId]);

  return (
    <aside
      aria-labelledby="topic-title"
      className={`flex flex-col bg-paper font-sans text-body md:border-l md:border-ink ${className}`}
    >
      <header className="sticky top-0 z-10 flex items-start gap-4 border-b border-ink bg-paper px-5 py-5 md:px-8 md:py-7">
        <div className="min-w-0 flex-1">
          {/* Mobile: the panel is its own page, so it gets a back button instead of the X */}
          <button
            type="button"
            onClick={onClose}
            className={`${btnBack} mb-6 md:hidden`}
          >
            <span aria-hidden="true">&#8592;</span> All topics
          </button>
          <p className="text-sm text-mute">Topic</p>
          <h2
            id="topic-title"
            ref={titleRef}
            tabIndex={-1}
            className="mt-1 text-2xl font-semibold leading-tight tracking-tight text-fg outline-none md:text-3xl"
          >
            {topic.label}
          </h2>
          <p className="mt-2 text-sm text-mute">
            {peopleCount(people.length)} | {plural(topic.talkCount, "talk")}
            {matchCount > 0 && ` | ${matchCount} of your matches`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close and show all topics"
          className={`${iconBtn} hidden md:grid`}
        >
          <svg
            className="size-5"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2"
              d="M6 18 18 6M18 18 6 6"
            />
          </svg>
        </button>
      </header>

      <div className="flex-1 space-y-6 px-5 py-6 md:overflow-y-auto md:px-8">
        <p className="text-sm text-mute">
          Everyone presenting a talk on this topic. Each one is a filament on
          the flower.
          {matchCount > 0
            ? " Your matches from “Find people like me” are gold and listed first."
            : onOpenPeopleQuiz && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={onOpenPeopleQuiz}
                    className={`cursor-pointer text-ink underline underline-offset-2 ${focusRing}`}
                  >
                    Find people like me
                  </button>{" "}
                  to see your matches in gold.
                </>
              )}
        </p>

        <div role="search" className="relative">
          <label htmlFor="topic-search" className="sr-only">
            Search people in {topic.label}
          </label>
          <svg
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink"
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
            id="topic-search"
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Search names, places, talks…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`min-h-12 w-full rounded-control border border-ink bg-paper pr-4 pl-12 text-base placeholder:text-ink/50 ${focusRing}`}
          />
        </div>

        <section aria-label="People">
          {filtered.length === 0 ? (
            <p className="border border-ink/30 p-6 text-center text-sm text-mute">
              No one matches “{q}”. Try another spelling.
            </p>
          ) : (
            <ol className="space-y-5">
              {visible.map((p) => {
                const selected = p.id === selectedPersonId;
                return (
                  <PersonCard
                    key={p.id}
                    ref={selected ? selectedRef : undefined}
                    person={{ ...p, reasons: otherTopics(p.id) }}
                    matched={matchedIds.has(p.id)}
                    saved={isPersonSaved(savedPeople, p.id)}
                    onToggle={() =>
                      togglePerson({
                        ...p,
                        reasons: [
                          topic.label,
                          ...otherTopics(p.id).map((r) =>
                            r.replace(/^Also in /, ""),
                          ),
                        ],
                      })
                    }
                    className={
                      selected
                        ? "scroll-mt-40 outline-2 outline-offset-8 outline-accent"
                        : "scroll-mt-40"
                    }
                  />
                );
              })}
            </ol>
          )}

          {visibleCount < filtered.length && (
            <div className="mt-4 space-y-2 text-center">
              <p className="text-sm text-mute">
                Showing {visibleCount} of {filtered.length} people. Search above
                to find someone.
              </p>
              <button
                type="button"
                onClick={() => setLimit(visibleCount + PEOPLE_LIMIT)}
                className={`${btnSecondary} w-full`}
              >
                Show {Math.min(PEOPLE_LIMIT, filtered.length - visibleCount)}{" "}
                more people
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
