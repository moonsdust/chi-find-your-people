// "My schedule": the talks and sessions you've added, by day and time (Sessions tab),
// and the people you've added from "Find people like me" (People tab).
// Phones: its own page (the viz is hidden). Desktop: right half of the screen.
import { useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import { FuzzyIndex } from "../../utils/fuzzy";
import { peopleToText } from "../../utils/people";
import { togglePerson, useSavedPeople } from "../../utils/savedPeople";
import { PersonCard } from "./PersonCard";
import { peopleCount, plural } from "../../utils/programme";
import { buildSavedSchedule, scheduleToText } from "../../utils/schedule";
import { renderPeoplePdf, renderSchedulePdf } from "../../utils/schedulePdf";
import {
  isSessionSaved,
  toggleSession,
  useSavedSchedule,
} from "../../utils/savedSchedule";
import { canShareText, copyText, saveFile, shareText } from "../../utils/share";
import { QuizFrame } from "../quiz/QuizFrame";
import { SessionTalks } from "../quiz/SessionTalks";
import { SaveButton } from "../ui/SaveButton";
import { SearchBox } from "../ui/SearchBox";
import { SessionBlock } from "../ui/SessionBlock";
import { Tag } from "../ui/Tag";
import {
  btnPrimary,
  btnSecondary,
  chip,
  chipOff,
  chipOn,
  tagSmall,
} from "../ui/styles";

/** = the collapse transition on .session-collapse in index.css */
const SESSION_COLLAPSE_MS = 200;

export interface MyScheduleProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  /** Opens "Plan my schedule" (shown when the list is empty) */
  onOpenQuiz?: () => void;
  /** Opens "Find people like me" (shown when there are no people yet) */
  onOpenPeopleQuiz?: () => void;
  /** Which tab to open on, e.g. "people" from the people quiz */
  initialTab?: SavedTab;
  className?: string;
}

export type SavedTab = "sessions" | "people";
const TABS: { id: SavedTab; label: string }[] = [
  { id: "sessions", label: "Sessions" },
  { id: "people", label: "People" },
];

export default function MySchedule({
  programme,
  onClose,
  onOpenQuiz,
  onOpenPeopleQuiz,
  initialTab = "sessions",
  className = "",
}: MyScheduleProps) {
  const saved = useSavedSchedule();
  const people = useSavedPeople();
  const [tab, setTab] = useState<SavedTab>(initialTab);
  const [status, setStatus] = useState("");
  const [making, setMaking] = useState(false);
  const [query, setQuery] = useState("");
  const selectTab = (t: SavedTab) => {
    setTab(t);
    setStatus("");
    setQuery("");
  };
  // Tabs: arrow keys move between them and select them (standard tab keyboard behaviour)
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]
        .id;
    selectTab(next);
    document.getElementById(`saved-tab-${next}`)?.focus();
  };

  // Sessions being removed: they collapse first (.session-collapse in index.css), then leave the
  // list, so the sessions below slide up instead of jumping.
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const removeSession = (id: number, name: string) => {
    if (leaving.has(id)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      toggleSession(id, name);
      return;
    }
    setLeaving((l) => new Set(l).add(id));
    window.setTimeout(() => {
      toggleSession(id, name);
      setLeaving((l) => {
        const next = new Set(l);
        next.delete(id);
        return next;
      });
    }, SESSION_COLLAPSE_MS);
  };

  const days = useMemo(
    () => (programme ? buildSavedSchedule(programme, saved) : []),
    [programme, saved],
  );
  const sessions = days.flatMap((d) => d.sessions);

  // Search box: filters the open tab (typos and partial words are fine)
  const q = query.trim();
  const sessionHits = useMemo(() => {
    if (!q || tab !== "sessions") return null;
    const list = days.flatMap((d) => d.sessions);
    const index = new FuzzyIndex(
      list.map((s) => {
        const talks = [...s.matches, ...s.others];
        return [
          { text: s.name, weight: 3 },
          { text: talks.map((t) => t.title).join(" "), weight: 3 },
          { text: talks.flatMap((t) => t.authors).join(" "), weight: 2 },
          { text: `${s.room} ${s.floor ?? ""}`, weight: 2 },
        ];
      }),
    );
    return new Set([...index.search(q, { typing: true }).keys()].map((i) => list[i].id));
  }, [q, tab, days]);
  const shownDays = sessionHits
    ? days
        .map((d) => ({ ...d, sessions: d.sessions.filter((s) => sessionHits.has(s.id)) }))
        .filter((d) => d.sessions.length > 0)
    : days;
  const shownSessionCount = shownDays.reduce((n, d) => n + d.sessions.length, 0);

  const peopleHits = useMemo(() => {
    if (!q || tab !== "people") return null;
    const index = new FuzzyIndex(
      people.map((p) => [
        { text: p.name, weight: 3 },
        { text: p.affiliation, weight: 2 },
        { text: p.reasons.join(" "), weight: 2 },
        { text: p.talks.map((t) => t.title).join(" "), weight: 2 },
      ]),
    );
    return new Set([...index.search(q, { typing: true }).keys()].map((i) => people[i].id));
  }, [q, tab, people]);
  const shownPeople = peopleHits ? people.filter((p) => peopleHits.has(p.id)) : people;
  const talkCount = sessions.reduce((n, s) => n + s.matches.length, 0);
  const summary = `${plural(sessions.length, "session")} over ${plural(days.length, "day")}.`;
  const text = programme ? scheduleToText(programme, days) : "";
  const heading = text.split("\n")[0];

  const onCopy = async () =>
    setStatus(
      (await copyText(text))
        ? "Copied! Paste it into your notes app."
        : "Couldn’t copy. Try Share instead.",
    );
  const onShare = () => shareText(heading, text);
  const onSavePdf = async () => {
    setMaking(true);
    setStatus("Making your PDF…");
    try {
      const blob = await renderSchedulePdf(heading, summary, days);
      const how = await saveFile(blob, "my-chi-schedule.pdf", heading);
      setStatus(
        how === "downloaded"
          ? "PDF downloaded."
          : how === "shared"
            ? "Done! Choose “Save to Files” to keep it."
            : "",
      );
    } catch {
      setStatus("Couldn’t make the PDF. Try Copy text instead.");
    } finally {
      setMaking(false);
    }
  };

  // People tab: save as PDF, copy or share the list
  const peopleText =
    programme && people.length ? peopleToText(programme, people) : "";
  const onCopyPeople = async () =>
    setStatus(
      (await copyText(peopleText))
        ? "Copied! Paste it into your notes app."
        : "Couldn’t copy. Try Share instead.",
    );
  const onSavePeoplePdf = async () => {
    setMaking(true);
    setStatus("Making your PDF…");
    try {
      const title = peopleText.split("\n")[0];
      const blob = await renderPeoplePdf(
        title,
        `${peopleCount(people.length)} to meet.`,
        people,
      );
      const how = await saveFile(blob, "my-chi-people.pdf", title);
      setStatus(
        how === "downloaded"
          ? "PDF downloaded."
          : how === "shared"
            ? "Done! Choose “Save to Files” to keep it."
            : "",
      );
    } catch {
      setStatus("Couldn’t make the PDF. Try Copy list instead.");
    } finally {
      setMaking(false);
    }
  };

  const footer =
    tab === "people" ? (
      people.length > 0 ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onSavePeoplePdf}
            disabled={making}
            className={`${btnPrimary} flex-1 px-2 text-sm`}
          >
            Save PDF
          </button>
          <button
            type="button"
            onClick={onCopyPeople}
            className={`${btnSecondary} flex-1 px-2 text-sm`}
          >
            Copy list
          </button>
          {canShareText() && (
            <button
              type="button"
              onClick={() => shareText(peopleText.split("\n")[0], peopleText)}
              className={`${btnSecondary} flex-1 px-2 text-sm`}
            >
              Share
            </button>
          )}
        </div>
      ) : null
    ) : sessions.length > 0 ? (
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onSavePdf}
          disabled={making}
          className={`${btnPrimary} flex-1 px-2 text-sm`}
        >
          Save PDF
        </button>
        <button
          type="button"
          onClick={onCopy}
          className={`${btnSecondary} flex-1 px-2 text-sm`}
        >
          Copy text
        </button>
        {canShareText() && (
          <button
            type="button"
            onClick={onShare}
            className={`${btnSecondary} flex-1 px-2 text-sm`}
          >
            Share
          </button>
        )}
      </div>
    ) : null;

  return (
    <QuizFrame
      id="my-schedule"
      title="My schedule & people"
      step={1}
      total={0}
      onClose={onClose}
      footer={footer}
      status={status}
      className={className}
    >
      {/* Sessions you've added, and people you've added from "Find people like me" */}
      <div
        role="tablist"
        aria-label="Saved lists"
        className="mb-6 flex gap-2"
        onKeyDown={onTabKey}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`saved-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="saved-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => selectTab(t.id)}
            className={`${chip} ${tab === t.id ? chipOn : chipOff}`}
          >
            {t.label}
            <span className="text-xs opacity-70">
              {t.id === "people" ? people.length : sessions.length}
            </span>
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="saved-panel"
        aria-labelledby={`saved-tab-${tab}`}
      >
        {tab === "people" ? (
          people.length === 0 ? (
            <div className="rounded-control bg-paper-dim p-6 text-center text-sm text-mute">
              <p>
                No people yet. In “Find people like me”, tap Add on anyone you’d
                like to meet.
              </p>
              {onOpenPeopleQuiz && (
                <button
                  type="button"
                  onClick={onOpenPeopleQuiz}
                  className={`${btnSecondary} mt-4 min-h-11 text-sm`}
                >
                  Find people like me
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm text-mute">
                {peopleCount(people.length)} to meet. Saved on this device.
              </p>
              <SearchBox
                id="saved-people-search"
                className="mt-4"
                label="Search your people"
                placeholder="Search names, places, talks…"
                value={query}
                onChange={setQuery}
              />
              {peopleHits && (
                <p className="mt-3 text-sm text-mute" aria-live="polite">
                  {shownPeople.length === 0
                    ? `No one matches “${q}”.`
                    : `Showing ${shownPeople.length} of ${peopleCount(people.length)}.`}
                </p>
              )}
              <ol className="mt-6 space-y-5">
                {shownPeople.map((p) => (
                  <PersonCard
                    key={p.id}
                    person={p}
                    saved
                    onToggle={() => togglePerson(p)}
                  />
                ))}
              </ol>
            </>
          )
        ) : !programme ? (
          <p className="text-sm text-mute">The programme hasn’t loaded yet.</p>
        ) : sessions.length === 0 ? (
          <div className="rounded-control bg-paper-dim p-6 text-center text-sm text-mute">
            <p>
              Nothing here yet. Open a topic or search for a talk, then tap Add.
            </p>
            {onOpenQuiz && (
              <button
                type="button"
                onClick={onOpenQuiz}
                className={`${btnSecondary} mt-4 min-h-11 text-sm`}
              >
                Plan my schedule
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-mute">
              {summary} {plural(talkCount, "talk")}. Saved on this device.
            </p>
            <SearchBox
              id="saved-sessions-search"
              className="mt-4"
              label="Search your sessions"
              placeholder="Search sessions, talks or people…"
              value={query}
              onChange={setQuery}
            />
            {sessionHits && (
              <p className="mt-3 text-sm text-mute" aria-live="polite">
                {shownSessionCount === 0
                  ? `No sessions match “${q}”.`
                  : `Showing ${shownSessionCount} of ${plural(sessions.length, "session")}.`}
              </p>
            )}
            <div className="mt-6 space-y-8">
              {shownDays.map((day) => (
                <section key={day.key} aria-labelledby={`saved-day-${day.key}`}>
                  <h4
                    id={`saved-day-${day.key}`}
                    className="mb-3 border-b border-ink pb-1 text-base font-semibold text-ink"
                  >
                    {day.label}
                  </h4>
                  <ol className="space-y-5">
                    {day.sessions.map((s) => {
                      const room = `${s.room}${s.floor ? ` (${s.floor})` : ""}`;
                      const where = `${day.label}, ${s.timeLabel}, ${room}, ${s.name}`;
                      const whole = isSessionSaved(saved, s.id);
                      // other saved sessions at the same time
                      const clashes = sessions.filter(
                        (o) =>
                          o.id !== s.id && s.start < o.end && o.start < s.end,
                      );
                      return (
                        <SessionBlock
                          key={s.id}
                          time={s.timeLabel}
                          room={room}
                          title={s.name}
                          className={`session-collapse ${leaving.has(s.id) ? "is-leaving" : ""}`}
                          action={
                            <SaveButton
                              saved={whole}
                              name={s.name}
                              // removing a whole session collapses it; adding (when only some talks were saved) is instant
                              onToggle={() =>
                                whole
                                  ? removeSession(s.id, s.name)
                                  : toggleSession(s.id, s.name)
                              }
                            />
                          }
                        >
                          {(clashes.length > 0 || !whole) && (
                            <p className="mt-2 flex flex-wrap gap-2">
                              {!whole && (
                                <Tag dim>
                                  {plural(s.matches.length, "talk")} added
                                </Tag>
                              )}
                              {clashes.map((o) => (
                                <span
                                  key={o.id}
                                  className={`${tagSmall} bg-accent text-fg`}
                                >
                                  Same time as {o.name}
                                </span>
                              ))}
                            </p>
                          )}
                          <SessionTalks
                            session={s}
                            where={where}
                            saved={saved}
                          />
                        </SessionBlock>
                      );
                    })}
                  </ol>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </QuizFrame>
  );
}
