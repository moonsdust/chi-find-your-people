// Results page for a search typed in the map's search box (Enter or "See all results")
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import type { Track } from "../../types/tracks";
import { lookups, peopleCount, plural } from "../../utils/programme";
import { toPersonSession } from "../../utils/people";
import { isPersonSaved, togglePerson, useSavedPeople, type SavedPerson } from "../../utils/savedPeople";
import { getTopicMap } from "../../utils/topicPeople";
import { PersonCard } from "../saved/PersonCard";
import { searchProgramme, type SessionResult } from "../../utils/search";
import {
  isTimeslotSaved,
  isSessionSaved,
  toggleSession,
  useSavedSchedule,
  type SavedSchedule,
} from "../../utils/savedSchedule";
import { QuizFrame, SessionDetails } from "../quiz/QuizFrame";
import { SaveButton } from "../ui/SaveButton";
import { btnSecondary, chip, chipOff, input } from "../ui/styles";

const SESSIONS_PER_PAGE = 30;
const PEOPLE_PER_PAGE = 10;

export interface SearchResultsProps {
  programme: ProgrammeData | null;
  tracks: Track[];
  query: string;
  // Optionally opens one of its rooms
  onOpenTrack: (trackIndex: number, roomIndex?: number) => void;
  onClose: () => void;
  className?: string;
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h4 className="text-base font-semibold text-ink">
        {title} <span className="font-normal text-mute">({count})</span>
      </h4>
      {children}
    </section>
  );
}

// Hidden when the whole time slot is already saved, as in "Plan my schedule"
function sessionAction(saved: SavedSchedule, t: SessionResult) {
  if (t.timeslotId === undefined || isTimeslotSaved(saved, t.timeslotId))
    return undefined;
  const timeslotId = t.timeslotId;
  return (
    <SaveButton
      saved={isSessionSaved(saved, t.id, timeslotId)}
      name={t.title}
      onToggle={() => toggleSession(t.id, timeslotId, t.title)}
    />
  );
}

export default function SearchResults({
  programme,
  tracks,
  query,
  onOpenTrack,
  onClose,
  className = "",
}: SearchResultsProps) {
  const [text, setText] = useState(query);
  const [limit, setLimit] = useState(SESSIONS_PER_PAGE);
  const [peopleLimit, setPeopleLimit] = useState(PEOPLE_PER_PAGE);
  const saved = useSavedSchedule();
  const savedPeople = useSavedPeople();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new search from the map replaces what's here
  useEffect(() => {
    setText(query);
    setLimit(SESSIONS_PER_PAGE);
  }, [query]);

  // Start at the top and focus the heading for screen readers
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [query]);

  // Deferred so typing never waits on the search
  const deferred = useDeferredValue(text.trim());
  const results = useMemo(
    () =>
      programme
        ? searchProgramme(programme, tracks, deferred)
        : { people: [], tracks: [], rooms: [], sessions: [] },
    [programme, tracks, deferred],
  );
  useEffect(() => {
    setLimit(SESSIONS_PER_PAGE);
    setPeopleLimit(PEOPLE_PER_PAGE);
  }, [deferred]);
  const total =
    results.people.length + results.tracks.length + results.rooms.length + results.sessions.length;

  const shownPeople = useMemo((): SavedPerson[] => {
    if (!programme) return [];
    const { contents } = lookups(programme);
    const topicMap = getTopicMap(programme);
    return results.people.slice(0, peopleLimit).map((p) => ({
      id: p.id,
      name: p.name,
      affiliation: p.affiliation,
      reasons: (topicMap.topicsOf.get(p.id) ?? []).map((i) => topicMap.topics[i].label),
      sessions: p.sessionIds.flatMap((id) => {
        const c = contents.get(id);
        return c ? [toPersonSession(programme, c)] : [];
      }),
    }));
  }, [programme, results.people, peopleLimit]);

  const summary = [
    results.people.length && peopleCount(results.people.length),
    results.tracks.length && plural(results.tracks.length, "track"),
    results.rooms.length && plural(results.rooms.length, "room"),
    results.sessions.length && plural(results.sessions.length, "session"),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <QuizFrame
      id="search"
      title="Search"
      step={1}
      total={0}
      onClose={onClose}
      className={className}
    >
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="search-page-input" className="sr-only">
          Search the programme
        </label>
        <input
          id="search-page-input"
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          placeholder="Search people, sessions, rooms…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={input}
        />
      </form>

      <h3
        ref={headingRef}
        tabIndex={-1}
        className="mt-6 text-2xl font-semibold leading-tight tracking-tight outline-none"
      >
        {deferred ? <>Results for “{deferred}”</> : "Search the programme"}
      </h3>
      <p className="mt-2 text-sm text-mute" aria-live="polite">
        {!deferred
          ? "Type a person's name, a session title, a room or a topic."
          : total === 0
            ? "No matches. Try another spelling or fewer words."
            : `${summary}. ${
                results.sessions.length
                  ? "Tap a session for its abstract, authors and room."
                  : "Tap one to open it on the map."
              }`}
      </p>

      <div className="mt-8 space-y-10">
        {results.people.length > 0 && (
          <Section title="People" count={results.people.length}>
            <ol className="space-y-5">
              {shownPeople.map((p) => (
                <PersonCard
                  key={p.id}
                  person={p}
                  reasonsLabel="Topics"
                  saved={isPersonSaved(savedPeople, p.id)}
                  onToggle={() => togglePerson(p)}
                />
              ))}
            </ol>
            {results.people.length > peopleLimit && (
              <div className="space-y-2 pt-2 text-center">
                <p className="text-xs text-mute">
                  Showing {peopleLimit} of {results.people.length} people.
                </p>
                <button
                  type="button"
                  onClick={() => setPeopleLimit(peopleLimit + PEOPLE_PER_PAGE)}
                  className={`${btnSecondary} w-full text-sm`}
                >
                  Show {Math.min(PEOPLE_PER_PAGE, results.people.length - peopleLimit)} more people
                </button>
              </div>
            )}
          </Section>
        )}

        {results.tracks.length > 0 && (
          <Section title="Tracks" count={results.tracks.length}>
            <ul className="flex flex-wrap gap-2">
              {results.tracks.map((t) => (
                <li key={t.trackIndex}>
                  <button
                    type="button"
                    onClick={() => onOpenTrack(t.trackIndex)}
                    className={`${chip} ${chipOff}`}
                  >
                    {t.name}
                    <span className="text-xs opacity-60">
                      {plural(t.timeslots, "time slot")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {results.rooms.length > 0 && (
          <Section title="Rooms" count={results.rooms.length}>
            <ul className="flex flex-wrap gap-2">
              {results.rooms.map((r) => (
                <li
                  key={`${r.trackIndex}-${r.roomIndex}`}
                  className="max-w-full"
                >
                  <button
                    type="button"
                    onClick={() => onOpenTrack(r.trackIndex, r.roomIndex)}
                    className={`${chip} ${chipOff} max-w-full`}
                  >
                    <span className="truncate">{r.room}</span>
                    <span className="shrink-0 text-xs opacity-60">
                      {r.trackName}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {results.sessions.length > 0 && (
          <Section title="Sessions" count={results.sessions.length}>
            <ul className="space-y-0.5">
              {results.sessions.slice(0, limit).map((t) => (
                <SessionDetails
                  key={t.id}
                  session={t}
                  where={t.where}
                  action={sessionAction(saved, t)}
                />
              ))}
            </ul>
            {results.sessions.length > limit && (
              <div className="space-y-2 pt-2 text-center">
                <p className="text-xs text-mute">
                  Showing {limit} of {results.sessions.length} talks.
                </p>
                <button
                  type="button"
                  onClick={() => setLimit(limit + SESSIONS_PER_PAGE)}
                  className={`${btnSecondary} w-full text-sm`}
                >
                  Show {Math.min(SESSIONS_PER_PAGE, results.sessions.length - limit)}{" "}
                  more sessions
                </button>
              </div>
            )}
          </Section>
        )}
      </div>
    </QuizFrame>
  );
}
