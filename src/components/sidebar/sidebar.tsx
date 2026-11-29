// Details panel for the flower (track) that's been clicked.
// Desktop: sits beside the data viz and takes up half the screen.
// Mobile: replaces the data viz as its own page.
import { useEffect, useMemo, useRef, useState } from "react";
import { plural } from "../../utils/programme";
import { Chevron } from "../ui/Chevron";
import type { ProgrammeData } from "../../types/programmeData";
import type { Track } from "../../types/tracks";
import { FuzzyIndex } from "../../utils/fuzzy";
import {
  formatShortDay,
  formatTimeRange,
  getTrackDetails,
} from "../../utils/trackDetails";
import { SessionBlock } from "../ui/SessionBlock";
import { SaveButton } from "../ui/SaveButton";
import {
  isSessionSaved,
  isTalkSaved,
  toggleSession,
  toggleTalk,
  useSavedSchedule,
} from "../../utils/savedSchedule";
import {
  btnBack,
  btnSecondary,
  chip,
  chipOff,
  chipOn,
  focusRing,
  iconBtn,
  tagSmall,
} from "../ui/styles";

/** Talks shown at first (and added per "Show more"), so big tracks like Posters stay short. */
const TALK_LIMIT = 20;

export interface SearchFilter {
  contentId: number | null;
  contentTypeId: number | null;
}

export interface SidebarProps {
  programme: ProgrammeData | null;
  /** The focused flower */
  track: Track;
  /** Room picked by clicking a gold tip (or a location chip below), null = all rooms */
  selectedRoomId: number | null;
  /** Set when a paper or content type was picked from the search box */
  filter: SearchFilter;
  onClose: () => void;
  /** Tip index on the flower, -1 to clear */
  onSelectLocation: (index: number) => void;
  onClearFilter: () => void;
  /** Called with the room of the session that's mostly in view as you scroll (null when none) */
  onViewRoom?: (roomId: number | null) => void;
  className?: string;
}

/** First few authors, with a button to show everyone (and hide them again). */
const AUTHORS_SHOWN = 4;
function AuthorList({ authors }: { authors: string[] }) {
  const [all, setAll] = useState(false);
  const extra = authors.length - AUTHORS_SHOWN;
  return (
    <p className="mt-1 text-xs text-mute">
      {all || extra <= 0
        ? authors.join(", ")
        : `${authors.slice(0, AUTHORS_SHOWN).join(", ")}, …`}
      {extra > 0 && (
        <>
          {" "}
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className={`cursor-pointer whitespace-nowrap text-ink underline underline-offset-2 ${focusRing}`}
          >
            {all ? "Show fewer authors" : `Show all ${authors.length} authors`}
          </button>
        </>
      )}
    </p>
  );
}

export default function Sidebar({
  programme,
  track,
  selectedRoomId,
  filter,
  onClose,
  onSelectLocation,
  onClearFilter,
  onViewRoom,
  className = "",
}: SidebarProps) {
  const details = useMemo(
    () => (programme ? getTrackDetails(programme, track.id) : null),
    [programme, track.id],
  );
  const highlightRef = useRef<HTMLLIElement>(null);
  const [query, setQuery] = useState("");
  const saved = useSavedSchedule();

  // Clear the search when a different flower is opened
  useEffect(() => setQuery(""), [track.id]);

  // Phones: this panel replaces the map like a new page, so move keyboard / screen-reader focus to
  // its title (otherwise focus is left on the now-hidden map and falls back to the page body).
  // Desktop keeps focus where it was: the map or list is still beside this panel.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches)
      titleRef.current?.focus({ preventScroll: true });
  }, [track.id]);

  // Bring a paper picked from the search box into view (jump, not glide, with reduced motion:
  // scrolling started from code doesn't follow that setting by itself)
  useEffect(() => {
    if (filter.contentId != null) {
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      highlightRef.current?.scrollIntoView({
        block: "nearest",
        behavior: reduced ? "auto" : "smooth",
      });
    }
  }, [filter.contentId, track.id]);

  const totalSessions = track.locations.reduce((sum, l) => sum + l.sessions, 0);
  const selectedIndex = track.locations.findIndex(
    (l) => l.roomId === selectedRoomId,
  );
  const selectedRoom =
    selectedIndex >= 0 ? track.locations[selectedIndex].room : null;

  const allContents = details?.sessions.flatMap((s) => s.contents) ?? [];
  const activeTypeName =
    filter.contentTypeId != null
      ? allContents.find((c) => c.typeId === filter.contentTypeId)?.typeName
      : undefined;

  // Fuzzy search over this track's talks (typos and partial words are fine)
  const search = useMemo(() => {
    const keys: string[] = [];
    const docs = (details?.sessions ?? []).flatMap((s) =>
      s.contents.map((c) => {
        keys.push(`${s.id}:${c.id}`);
        return [
          { text: c.title, weight: 3 },
          { text: c.authors.join(" "), weight: 2 },
          { text: `${s.name} ${s.room}`, weight: 2 },
          { text: `${c.typeName} ${c.award ?? ""}`, weight: 1 },
          { text: c.abstract ?? "", weight: 0.5 },
        ];
      }),
    );
    return { keys, index: new FuzzyIndex(docs) };
  }, [details]);

  const q = query.trim();
  const hits = useMemo(() => {
    if (!q) return null;
    return new Set(
      [...search.index.search(q, { typing: true }).keys()].map(
        (doc) => search.keys[doc],
      ),
    );
  }, [q, search]);

  // Apply the room + content type filters, then the search box
  const sessions = (details?.sessions ?? [])
    .filter((s) => selectedRoomId == null || s.roomId === selectedRoomId)
    .map((s) => ({
      ...s,
      contents: s.contents.filter(
        (c) =>
          (filter.contentTypeId == null || c.typeId === filter.contentTypeId) &&
          (!hits || hits.has(`${s.id}:${c.id}`)),
      ),
    }))
    .filter((s) => s.contents.length > 0);

  // Only show the first TALK_LIMIT talks (in time order); "Show more" adds another batch.
  // Search and the room filter still look through every talk in the track.
  const [limit, setLimit] = useState(TALK_LIMIT);
  useEffect(
    () => setLimit(TALK_LIMIT),
    [track.id, q, selectedRoomId, filter.contentTypeId],
  );
  const totalTalks = sessions.reduce((n, s) => n + s.contents.length, 0);
  // A talk picked from the main search is always shown, even if it's past the limit
  let hitPosition = -1;
  if (filter.contentId != null) {
    let i = 0;
    for (const s of sessions) {
      const j = s.contents.findIndex((c) => c.id === filter.contentId);
      if (j >= 0) {
        hitPosition = i + j;
        break;
      }
      i += s.contents.length;
    }
  }
  const visibleTalks = Math.min(totalTalks, Math.max(limit, hitPosition + 1));
  const shownSessions: typeof sessions = [];
  let left = visibleTalks;
  for (const s of sessions) {
    if (left <= 0) break;
    const contents = s.contents.slice(0, left);
    left -= contents.length;
    shownSessions.push({ ...s, contents });
  }

  // Scroll-linked highlight: as the list scrolls, find the session taking up the most of the
  // visible area (below the sticky header) and report its room, so its label on the flower is
  // highlighted. Measured at most once per frame.
  const listRef = useRef<HTMLOListElement>(null);
  const shownIds = shownSessions.map((s) => s.id).join(",");
  useEffect(() => {
    const list = listRef.current;
    if (!list || !onViewRoom) return;
    let frame = 0;
    let last: number | null | undefined;
    const measure = () => {
      frame = 0;
      const header = list.closest("aside")?.querySelector("header");
      const top = Math.max(header?.getBoundingClientRect().bottom ?? 0, 0);
      const bottom = window.innerHeight;
      let best: Element | null = null;
      let most = 0;
      list.querySelectorAll("[data-room]").forEach((el) => {
        const r = el.getBoundingClientRect();
        const visible = Math.min(r.bottom, bottom) - Math.max(r.top, top);
        if (visible > most) {
          most = visible;
          best = el;
        }
      });
      const room = (best as Element | null)?.getAttribute("data-room");
      const id = room ? Number(room) : null;
      if (id !== last) {
        last = id;
        onViewRoom(id);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    // scroll events don't bubble, so listen in the capture phase to catch the panel's own scrolling
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      onViewRoom(null);
    };
  }, [shownIds, onViewRoom]);

  return (
    <aside
      aria-labelledby="sidebar-title"
      className={`flex flex-col bg-paper font-sans text-body md:border-l md:border-ink ${className}`}
    >
      {/* ----- header ----- */}
      <header className="sticky top-0 z-10 flex items-start gap-4 border-b border-ink bg-paper px-5 py-5 md:px-8 md:py-7">
        <div className="min-w-0 flex-1">
          {/* Mobile: the sidebar is its own page, so it gets a back button instead of the X */}
          <button
            type="button"
            onClick={onClose}
            className={`${btnBack} mb-6 md:hidden`}
          >
            <span aria-hidden="true">&#8592;</span> All topics
          </button>
          <p className="text-sm text-mute">Track</p>
          <h2
            id="sidebar-title"
            ref={titleRef}
            tabIndex={-1}
            className="mt-1 text-2xl font-semibold leading-tight tracking-tight text-fg outline-none md:text-3xl"
          >
            {track.name}
          </h2>
          <p className="mt-2 text-sm text-mute">
            {plural(totalSessions, "session")} |{" "}
            {plural(track.locations.length, "location")}
            {details && ` | ${plural(details.contentCount, "item")}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close track details"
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

      <div className="flex-1 space-y-7 px-5 py-6 md:overflow-y-auto md:px-8">
        {/* ----- search within this track ----- */}
        <div role="search" className="relative">
          <label htmlFor="sidebar-search" className="sr-only">
            Search {track.name}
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
            id="sidebar-search"
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Search this track…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`min-h-12 w-full rounded-control border border-ink bg-paper pr-4 pl-12 text-base placeholder:text-ink/50 ${focusRing}`}
          />
        </div>

        {/* ----- locations (same as the gold tips on the flower); closed by default ----- */}
        <details
          key={track.id}
          className="accordion group overflow-hidden rounded-control border border-ink"
        >
          <summary
            className={`flex min-h-12 cursor-pointer list-none [&::-webkit-details-marker]:hidden items-center gap-3 px-4 hover:bg-paper-dim ${focusRing}`}
          >
            <span className="font-semibold text-ink">Locations</span>
            <span className="text-sm text-mute">
              ({track.locations.length})
            </span>
            <span
              className={`${tagSmall} ml-auto min-w-0 ${selectedIndex >= 0 ? "bg-ink text-paper" : "text-ink"}`}
            >
              <span className="truncate">{selectedRoom ?? "All rooms"}</span>
            </span>
            <Chevron className="group-open:rotate-180" />
          </summary>
          <div className="flex flex-wrap gap-2 border-t border-ink p-3">
            <button
              type="button"
              aria-pressed={selectedIndex < 0}
              onClick={() => onSelectLocation(-1)}
              className={`${chip} ${selectedIndex < 0 ? chipOn : chipOff}`}
            >
              All rooms
            </button>
            {track.locations.map((l, j) => (
              <button
                key={l.roomId}
                type="button"
                aria-pressed={j === selectedIndex}
                onClick={() => onSelectLocation(j === selectedIndex ? -1 : j)}
                className={`${chip} ${j === selectedIndex ? chipOn : chipOff}`}
              >
                {l.room}
                <span className="text-xs opacity-70">{l.sessions}</span>
              </button>
            ))}
          </div>
        </details>

        {/* ----- active search filter ----- */}
        {activeTypeName && (
          <div className="flex items-center justify-between gap-3 border border-ink bg-paper-dim px-4 py-2 text-sm">
            <span>
              Showing only <strong>{activeTypeName}</strong>
            </span>
            <button
              type="button"
              onClick={onClearFilter}
              className={`min-h-11 cursor-pointer px-2 text-ink underline underline-offset-2 hover:bg-paper ${focusRing}`}
            >
              Clear filter
            </button>
          </div>
        )}

        {/* ----- sessions ----- */}
        <section aria-labelledby="sidebar-sessions">
          <h3
            id="sidebar-sessions"
            className="mb-3 text-base font-semibold text-ink"
          >
            {selectedRoom ? `Sessions in ${selectedRoom}` : "Sessions"}
            <span className="ml-2 font-normal text-mute">
              ({sessions.length}/{totalTalks} talk{totalTalks === 1 ? "" : "s"})
            </span>
          </h3>

          {!details ? (
            <p className="text-sm text-mute">
              Programme details aren’t available right now.
            </p>
          ) : sessions.length === 0 ? (
            <p className="rounded-control bg-paper-dim p-6 text-center text-sm text-mute">
              {q
                ? `Nothing in this track matches “${q}”.`
                : "No sessions match these filters."}
            </p>
          ) : (
            <ol ref={listRef} className="space-y-5">
              {shownSessions.map((s) => {
                const timed = programme && s.startDate != null;
                const sessionSaved = isSessionSaved(saved, s.id);
                return (
                  <SessionBlock
                    key={s.id}
                    date={
                      timed
                        ? formatShortDay(programme, s.startDate!)
                        : undefined
                    }
                    time={
                      timed
                        ? formatTimeRange(programme, s.startDate!, s.endDate)
                        : undefined
                    }
                    room={s.room}
                    roomId={s.roomId}
                    title={s.name}
                    action={
                      <SaveButton
                        saved={sessionSaved}
                        name={s.name}
                        onToggle={() => toggleSession(s.id, s.name)}
                      />
                    }
                  >
                    <ul className="mt-3 divide-y divide-ink/30">
                      {s.contents.map((c) => {
                        const isHit = c.id === filter.contentId;
                        return (
                          <li
                            key={c.id}
                            ref={isHit ? highlightRef : undefined}
                            className={`py-3 first:pt-1 last:pb-0 ${isHit ? "-mx-3 bg-accent/25 px-3" : ""}`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`${tagSmall} font-medium text-paper`}
                                style={{ backgroundColor: c.color }}
                              >
                                {c.typeName}
                              </span>
                              {c.award && (
                                <span
                                  className={`${tagSmall} bg-accent font-semibold text-fg`}
                                >
                                  {c.award}
                                </span>
                              )}
                              {/* a saved session already covers its talks */}
                              {!sessionSaved && (
                                <SaveButton
                                  className="ml-auto"
                                  saved={isTalkSaved(saved, c.id, s.id)}
                                  name={c.title}
                                  onToggle={() =>
                                    toggleTalk(c.id, s.id, c.title)
                                  }
                                />
                              )}
                            </div>
                            <p className="mt-2 text-sm font-medium leading-snug text-fg">
                              {c.title}
                            </p>
                            {c.authors.length > 0 && (
                              <AuthorList authors={c.authors} />
                            )}
                            {c.abstract && (
                              <details className="group mt-2 text-sm">
                                <summary className="cursor-pointer select-none text-xs font-medium text-ink hover:underline">
                                  <span className="group-open:hidden">
                                    Show abstract
                                  </span>
                                  <span className="hidden group-open:inline">
                                    Hide abstract
                                  </span>
                                </summary>
                                <p className="mt-2 leading-relaxed text-body">
                                  {c.abstract}
                                </p>
                              </details>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </SessionBlock>
                );
              })}
            </ol>
          )}

          {visibleTalks < totalTalks && (
            <div className="mt-4 space-y-2 text-center">
              <p className="text-sm text-mute">
                Showing {visibleTalks} of {totalTalks} talks. Search above to
                find a specific one.
              </p>
              <button
                type="button"
                onClick={() => setLimit(visibleTalks + TALK_LIMIT)}
                className={`${btnSecondary} w-full`}
              >
                Show {Math.min(TALK_LIMIT, totalTalks - visibleTalks)} more
                talks
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
