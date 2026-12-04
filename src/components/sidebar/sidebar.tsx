// Track details panel. Half the screen on desktop, its own page on phones.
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
import { TimeslotBlock } from "../ui/TimeslotBlock";
import { SaveButton } from "../ui/SaveButton";
import {
  isTimeslotSaved,
  isSessionSaved,
  toggleTimeslot,
  toggleSession,
  useSavedSchedule,
} from "../../utils/savedSchedule";
import { btnBack, btnSecondary, chip, chipOff, chipOn, focusRing, iconBtn, tagSmall, input } from "../ui/styles";

// Sessions shown at first and per "Show more", so big tracks like Posters stay short
const SESSION_LIMIT = 20;

export interface SearchFilter {
  contentId: number | null;
  contentTypeId: number | null;
}

export interface SidebarProps {
  programme: ProgrammeData | null;
  track: Track;
  // null means all rooms
  selectedRoomId: number | null;
  // Set when a paper or content type was picked in search
  filter: SearchFilter;
  onClose: () => void;
  // -1 clears it
  onSelectLocation: (index: number) => void;
  onClearFilter: () => void;
  // Room of the time slot most in view while scrolling, or null
  onViewRoom?: (roomId: number | null) => void;
  className?: string;
}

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

  useEffect(() => setQuery(""), [track.id]);

  // On phones the panel replaces the map, so move focus to its title. Otherwise focus stays on
  // the hidden map and falls back to the body. Desktop keeps focus, since the map is still there.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches)
      titleRef.current?.focus({ preventScroll: true });
  }, [track.id]);

  // Scrolling from code ignores reduced motion, so jump when it is on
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

  const totalTimeslots = track.locations.reduce((sum, l) => sum + l.timeslots, 0);
  const selectedIndex = track.locations.findIndex(
    (l) => l.roomId === selectedRoomId,
  );
  const selectedRoom =
    selectedIndex >= 0 ? track.locations[selectedIndex].room : null;

  const allContents = details?.timeslots.flatMap((s) => s.contents) ?? [];
  const activeTypeName =
    filter.contentTypeId != null
      ? allContents.find((c) => c.typeId === filter.contentTypeId)?.typeName
      : undefined;

  // Fuzzy, so typos and partial words match
  const search = useMemo(() => {
    const keys: string[] = [];
    const docs = (details?.timeslots ?? []).flatMap((s) =>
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

  const timeslots = (details?.timeslots ?? [])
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

  // Search and the room filter still cover every session, not just the shown ones
  const [limit, setLimit] = useState(SESSION_LIMIT);
  useEffect(
    () => setLimit(SESSION_LIMIT),
    [track.id, q, selectedRoomId, filter.contentTypeId],
  );
  const totalSessions = timeslots.reduce((n, s) => n + s.contents.length, 0);
  // A session picked in the main search always shows, even past the limit
  let hitPosition = -1;
  if (filter.contentId != null) {
    let i = 0;
    for (const s of timeslots) {
      const j = s.contents.findIndex((c) => c.id === filter.contentId);
      if (j >= 0) {
        hitPosition = i + j;
        break;
      }
      i += s.contents.length;
    }
  }
  const visibleSessions = Math.min(totalSessions, Math.max(limit, hitPosition + 1));
  const shownTimeslots: typeof timeslots = [];
  let left = visibleSessions;
  for (const s of timeslots) {
    if (left <= 0) break;
    const contents = s.contents.slice(0, left);
    left -= contents.length;
    shownTimeslots.push({ ...s, contents });
  }

  // Finds the time slot filling most of the visible area (below the sticky header) and reports its
  // room, so its flower label highlights. At most once per frame.
  const listRef = useRef<HTMLOListElement>(null);
  const shownIds = shownTimeslots.map((s) => s.id).join(",");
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
    // Scroll events don't bubble, so listen in the capture phase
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
      className={`flex flex-col bg-paper font-sans text-body md:border-l md:border-default-medium ${className}`}
    >
      <header className="sticky top-0 z-10 flex items-start gap-4 border-b border-default-medium bg-paper px-5 py-5 md:px-8 md:py-7">
        <div className="min-w-0 flex-1">
          {/* Phones get a back button in place of the close button */}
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
            {plural(totalTimeslots, "time slot")} |{" "}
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
            className={`${input} pl-12`}
          />
        </div>

        {/* Closed by default */}
        <details
          key={track.id}
          className="accordion group overflow-hidden rounded-base border border-default-medium"
        >
          <summary
            className={`flex min-h-12 cursor-pointer list-none [&::-webkit-details-marker]:hidden items-center gap-3 px-4 font-medium hover:bg-neutral-tertiary-medium ${focusRing}`}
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
          <div className="flex flex-wrap gap-2 border-t border-default-medium p-3">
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
                <span className="text-xs opacity-70">{l.timeslots}</span>
              </button>
            ))}
          </div>
        </details>

        {activeTypeName && (
          <div className="flex items-center justify-between gap-3 rounded-base border border-default-medium bg-paper-dim px-4 py-2 text-sm">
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

        <section aria-labelledby="sidebar-timeslots">
          <h3
            id="sidebar-timeslots"
            className="mb-3 text-base font-semibold text-ink"
          >
            {selectedRoom ? `Time slots in ${selectedRoom}` : "Time slots"}
            <span className="ml-2 font-normal text-mute">
              ({timeslots.length}/{totalSessions} session{totalSessions === 1 ? "" : "s"})
            </span>
          </h3>

          {!details ? (
            <p className="text-sm text-mute">
              Programme details aren't available right now.
            </p>
          ) : timeslots.length === 0 ? (
            <p className="rounded-control bg-paper-dim p-6 text-center text-sm text-mute">
              {q
                ? `Nothing in this track matches “${q}”.`
                : "No time slots match these filters."}
            </p>
          ) : (
            <ol ref={listRef} className="space-y-5">
              {shownTimeslots.map((s) => {
                const timed = programme && s.startDate != null;
                const timeslotSaved = isTimeslotSaved(saved, s.id);
                return (
                  <TimeslotBlock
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
                        saved={timeslotSaved}
                        name={s.name}
                        onToggle={() => toggleTimeslot(s.id, s.name)}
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
                              {/* A saved time slot already covers its sessions */}
                              {!timeslotSaved && (
                                <SaveButton
                                  className="ml-auto"
                                  saved={isSessionSaved(saved, c.id, s.id)}
                                  name={c.title}
                                  onToggle={() =>
                                    toggleSession(c.id, s.id, c.title)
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
                  </TimeslotBlock>
                );
              })}
            </ol>
          )}

          {visibleSessions < totalSessions && (
            <div className="mt-4 space-y-2 text-center">
              <p className="text-sm text-mute">
                Showing {visibleSessions} of {totalSessions} talks. Search above to
                find a specific one.
              </p>
              <button
                type="button"
                onClick={() => setLimit(visibleSessions + SESSION_LIMIT)}
                className={`${btnSecondary} w-full`}
              >
                Show {Math.min(SESSION_LIMIT, totalSessions - visibleSessions)} more
                sessions
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
