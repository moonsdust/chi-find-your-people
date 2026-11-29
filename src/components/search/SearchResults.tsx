// "Search": the results page for a search typed in the map's search box (Enter or "See all results").
// Opens like the other panels: its own page on phones, the right half of the screen on desktop.
// People can be added to your people; tracks and rooms open that flower; talks can be expanded
// and added to My schedule.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import type { Track } from "../../types/tracks";
import { lookups, peopleCount, plural } from "../../utils/programme";
import { toPersonTalk } from "../../utils/people";
import { isPersonSaved, togglePerson, useSavedPeople, type SavedPerson } from "../../utils/savedPeople";
import { getTopicMap } from "../../utils/topicPeople";
import { PersonCard } from "../saved/PersonCard";
import { searchProgramme, type TalkResult } from "../../utils/search";
import {
  isSessionSaved,
  isTalkSaved,
  toggleTalk,
  useSavedSchedule,
  type SavedSchedule,
} from "../../utils/savedSchedule";
import { QuizFrame, TalkDetails } from "../quiz/QuizFrame";
import { SaveButton } from "../ui/SaveButton";
import { btnSecondary, chip, chipOff, focusRing } from "../ui/styles";

/** Talks shown at first; "Show more" adds another batch */
const TALKS_PER_PAGE = 30;
/** People shown at first; "Show more" adds another batch */
const PEOPLE_PER_PAGE = 10;

export interface SearchResultsProps {
  programme: ProgrammeData | null;
  tracks: Track[];
  /** What was typed in the map's search box */
  query: string;
  /** Open a flower, and optionally one of its rooms */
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
      <h4 className="border-b border-ink pb-1 text-base font-semibold text-ink">
        {title} <span className="font-normal text-mute">({count})</span>
      </h4>
      {children}
    </section>
  );
}

/** Add button for a talk; hidden when its whole session is already in My schedule (as in "Plan my schedule") */
function talkAction(saved: SavedSchedule, t: TalkResult) {
  if (t.sessionId === undefined || isSessionSaved(saved, t.sessionId))
    return undefined;
  const sessionId = t.sessionId;
  return (
    <SaveButton
      saved={isTalkSaved(saved, t.id, sessionId)}
      name={t.title}
      onToggle={() => toggleTalk(t.id, sessionId, t.title)}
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
  const [limit, setLimit] = useState(TALKS_PER_PAGE);
  const [peopleLimit, setPeopleLimit] = useState(PEOPLE_PER_PAGE);
  const saved = useSavedSchedule();
  const savedPeople = useSavedPeople();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new search from the map's box replaces what's here
  useEffect(() => {
    setText(query);
    setLimit(TALKS_PER_PAGE);
  }, [query]);

  // Start at the top and put screen-reader focus on the results heading
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [query]);

  // Results follow the box as you type; deferred so typing never waits on the search
  const deferred = useDeferredValue(text.trim());
  const results = useMemo(
    () =>
      programme
        ? searchProgramme(programme, tracks, deferred)
        : { people: [], tracks: [], rooms: [], talks: [] },
    [programme, tracks, deferred],
  );
  useEffect(() => {
    setLimit(TALKS_PER_PAGE);
    setPeopleLimit(PEOPLE_PER_PAGE);
  }, [deferred]);
  const total =
    results.people.length + results.tracks.length + results.rooms.length + results.talks.length;

  // The people on screen, with their talks and topics, as they'd be saved
  const shownPeople = useMemo((): SavedPerson[] => {
    if (!programme) return [];
    const { contents } = lookups(programme);
    const topicMap = getTopicMap(programme);
    return results.people.slice(0, peopleLimit).map((p) => ({
      id: p.id,
      name: p.name,
      affiliation: p.affiliation,
      reasons: (topicMap.topicsOf.get(p.id) ?? []).map((i) => topicMap.topics[i].label),
      talks: p.talkIds.flatMap((id) => {
        const c = contents.get(id);
        return c ? [toPersonTalk(programme, c)] : [];
      }),
    }));
  }, [programme, results.people, peopleLimit]);

  const summary = [
    results.people.length && peopleCount(results.people.length),
    results.tracks.length && plural(results.tracks.length, "track"),
    results.rooms.length && plural(results.rooms.length, "room"),
    results.talks.length && plural(results.talks.length, "talk"),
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
          placeholder="Search people, talks, rooms…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`min-h-12 w-full rounded-control border border-ink bg-paper px-4 text-base placeholder:text-ink/50 ${focusRing}`}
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
          ? "Type a person’s name, a talk title, a room or a topic."
          : total === 0
            ? "No matches. Try another spelling or fewer words."
            : `${summary}. ${
                results.talks.length
                  ? "Tap a talk for its abstract, authors and room."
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
                      {plural(t.sessions, "session")}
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

        {results.talks.length > 0 && (
          <Section title="Talks" count={results.talks.length}>
            <ul className="space-y-0.5">
              {results.talks.slice(0, limit).map((t) => (
                <TalkDetails
                  key={t.id}
                  talk={t}
                  where={t.where}
                  action={talkAction(saved, t)}
                />
              ))}
            </ul>
            {results.talks.length > limit && (
              <div className="space-y-2 pt-2 text-center">
                <p className="text-xs text-mute">
                  Showing {limit} of {results.talks.length} talks.
                </p>
                <button
                  type="button"
                  onClick={() => setLimit(limit + TALKS_PER_PAGE)}
                  className={`${btnSecondary} w-full text-sm`}
                >
                  Show {Math.min(TALKS_PER_PAGE, results.talks.length - limit)}{" "}
                  more talks
                </button>
              </div>
            )}
          </Section>
        )}
      </div>
    </QuizFrame>
  );
}
