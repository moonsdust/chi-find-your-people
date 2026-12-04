// Saved time slots by day and time, and saved people
import { useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import { FuzzyIndex } from "../../utils/fuzzy";
import { peopleToText } from "../../utils/people";
import { togglePerson, useSavedPeople } from "../../utils/savedPeople";
import { PersonCard } from "./PersonCard";
import { peopleCount, plural } from "../../utils/programme";
import { isMet, metCount, toggleMet, useMetPeople } from "../../utils/metPeople";
import { buildSavedSchedule, scheduleToText } from "../../utils/schedule";
import { renderPeoplePdf, renderSchedulePdf } from "../../utils/schedulePdf";
import {
  isTimeslotSaved,
  toggleTimeslot,
  useSavedSchedule,
} from "../../utils/savedSchedule";
import { canShareText, copyText, saveFile, shareText } from "../../utils/share";
import { QuizFrame } from "../quiz/QuizFrame";
import { TimeslotSessions } from "../quiz/TimeslotSessions";
import { SaveButton } from "../ui/SaveButton";
import { SearchBox } from "../ui/SearchBox";
import { TimeslotBlock } from "../ui/TimeslotBlock";
import { Tag } from "../ui/Tag";
import { btnPrimary, btnSecondary, tagSmall, focusRing } from "../ui/styles";

// Matches the `.timeslot-collapse` transition in index.css
const TIMESLOT_COLLAPSE_MS = 200;

export interface MyScheduleProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  onOpenQuiz?: () => void;
  onOpenPeopleQuiz?: () => void;
  onShowCards?: () => void;
  className?: string;
}

type SavedTab = "sessions" | "people";
const TABS: { id: SavedTab; label: string }[] = [
  { id: "sessions", label: "Schedule" },
  { id: "people", label: "People list" },
];

export default function MySchedule({
  programme,
  onClose,
  onOpenQuiz,
  onOpenPeopleQuiz,
  onShowCards,
  className = "",
}: MyScheduleProps) {
  const saved = useSavedSchedule();
  const people = useSavedPeople();
  const met = useMetPeople();
  const metTotal = metCount(met, people);
  const [tab, setTab] = useState<SavedTab>("sessions");
  const [status, setStatus] = useState("");
  const [making, setMaking] = useState(false);
  const [query, setQuery] = useState("");
  const selectTab = (t: SavedTab) => {
    setTab(t);
    setStatus("");
    setQuery("");
  };
  // Standard tab keyboard behaviour, where arrow keys move and select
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

  // Removed time slots collapse first (`.timeslot-collapse` in index.css), so the ones below slide up
  const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
  const removeTimeslot = (id: number, name: string) => {
    if (leaving.has(id)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      toggleTimeslot(id, name);
      return;
    }
    setLeaving((l) => new Set(l).add(id));
    window.setTimeout(() => {
      toggleTimeslot(id, name);
      setLeaving((l) => {
        const next = new Set(l);
        next.delete(id);
        return next;
      });
    }, TIMESLOT_COLLAPSE_MS);
  };

  const days = useMemo(
    () => (programme ? buildSavedSchedule(programme, saved) : []),
    [programme, saved],
  );
  const timeslots = days.flatMap((d) => d.timeslots);

  // Fuzzy, so typos and partial words match
  const q = query.trim();
  const timeslotHits = useMemo(() => {
    if (!q || tab !== "sessions") return null;
    const list = days.flatMap((d) => d.timeslots);
    const index = new FuzzyIndex(
      list.map((s) => {
        const sessions = [...s.matches, ...s.others];
        return [
          { text: s.name, weight: 3 },
          { text: sessions.map((t) => t.title).join(" "), weight: 3 },
          { text: sessions.flatMap((t) => t.authors).join(" "), weight: 2 },
          { text: `${s.room} ${s.floor ?? ""}`, weight: 2 },
        ];
      }),
    );
    return new Set([...index.search(q, { typing: true }).keys()].map((i) => list[i].id));
  }, [q, tab, days]);
  const shownDays = timeslotHits
    ? days
        .map((d) => ({ ...d, timeslots: d.timeslots.filter((s) => timeslotHits.has(s.id)) }))
        .filter((d) => d.timeslots.length > 0)
    : days;
  const shownTimeslotCount = shownDays.reduce((n, d) => n + d.timeslots.length, 0);

  const peopleHits = useMemo(() => {
    if (!q || tab !== "people") return null;
    const index = new FuzzyIndex(
      people.map((p) => [
        { text: p.name, weight: 3 },
        { text: p.affiliation, weight: 2 },
        { text: p.reasons.join(" "), weight: 2 },
        { text: p.sessions.map((t) => t.title).join(" "), weight: 2 },
      ]),
    );
    return new Set([...index.search(q, { typing: true }).keys()].map((i) => people[i].id));
  }, [q, tab, people]);
  const shownPeople = peopleHits ? people.filter((p) => peopleHits.has(p.id)) : people;
  const sessionCount = timeslots.reduce((n, s) => n + s.matches.length, 0);
  const summary = `${plural(timeslots.length, "time slot")} over ${plural(days.length, "day")}.`;
  const text = programme ? scheduleToText(programme, days) : "";
  const heading = text.split("\n")[0];

  const onCopy = async () =>
    setStatus(
      (await copyText(text))
        ? "Copied! Paste it into your notes app."
        : "Couldn't copy. Try Share instead.",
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
      setStatus("Couldn't make the PDF. Try Copy text instead.");
    } finally {
      setMaking(false);
    }
  };

  const peopleText =
    programme && people.length ? peopleToText(programme, people) : "";
  const onCopyPeople = async () =>
    setStatus(
      (await copyText(peopleText))
        ? "Copied! Paste it into your notes app."
        : "Couldn't copy. Try Share instead.",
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
      setStatus("Couldn't make the PDF. Try Copy list instead.");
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
    ) : timeslots.length > 0 ? (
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
      title="Saved"
      step={1}
      total={0}
      onClose={onClose}
      footer={footer}
      status={status}
      className={className}
    >
      <div
        role="tablist"
        aria-label="Saved lists"
        className="mb-6 flex border-b border-default text-center text-sm font-medium text-body"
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
            className={`-mb-px inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-t-base border-b-2 px-4 ${
              tab === t.id ? "border-brand text-fg-brand" : "border-transparent hover:border-brand-subtle hover:text-heading"
            } ${focusRing}`}
          >
            {t.label}
            <span className="text-xs opacity-70">
              {t.id === "people" ? people.length : timeslots.length}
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
                No people yet. In “Find people like me”, tap Add on anyone you'd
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
                {peopleCount(people.length)} to meet, and you've met{" "}
                <strong className="text-body">{metTotal === people.length ? `all of them` : `${metTotal} so far`}</strong>. They're also on the “My people” map as cards.{" "}
                {onShowCards && (
                  <button
                    type="button"
                    onClick={onShowCards}
                    className={`cursor-pointer text-ink underline underline-offset-2 ${focusRing}`}
                  >
                    See as cards
                  </button>
                )}
              </p>
              <SearchBox
                id="saved-people-search"
                className="mt-4"
                label="Search your people"
                placeholder="Search names, places, sessions…"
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
                    met={isMet(met, p.id)}
                    onToggleMet={() => toggleMet(p, people)}
                  />
                ))}
              </ol>
            </>
          )
        ) : !programme ? (
          <p className="text-sm text-mute">The programme hasn't loaded yet.</p>
        ) : timeslots.length === 0 ? (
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
              {summary} {plural(sessionCount, "session")}.
            </p>
            <SearchBox
              id="saved-sessions-search"
              className="mt-4"
              label="Search the schedule"
              placeholder="Search time slots, sessions or people…"
              value={query}
              onChange={setQuery}
            />
            {timeslotHits && (
              <p className="mt-3 text-sm text-mute" aria-live="polite">
                {shownTimeslotCount === 0
                  ? `No time slots match “${q}”.`
                  : `Showing ${shownTimeslotCount} of ${plural(timeslots.length, "time slot")}.`}
              </p>
            )}
            <div className="mt-6 space-y-8">
              {shownDays.map((day) => (
                <section key={day.key} aria-labelledby={`saved-day-${day.key}`}>
                  <h4
                    id={`saved-day-${day.key}`}
                    className="mb-3 text-base font-semibold text-ink"
                  >
                    {day.label}
                  </h4>
                  <ol className="space-y-5">
                    {day.timeslots.map((s) => {
                      const room = `${s.room}${s.floor ? ` (${s.floor})` : ""}`;
                      const where = `${day.label}, ${s.timeLabel}, ${room}, ${s.name}`;
                      const whole = isTimeslotSaved(saved, s.id);
                      const clashes = timeslots.filter(
                        (o) =>
                          o.id !== s.id && s.start < o.end && o.start < s.end,
                      );
                      return (
                        <TimeslotBlock
                          key={s.id}
                          time={s.timeLabel}
                          room={room}
                          title={s.name}
                          className={`timeslot-collapse ${leaving.has(s.id) ? "is-leaving" : ""}`}
                          action={
                            <SaveButton
                              saved={whole}
                              name={s.name}
                              // Removing collapses the time slot; adding (when only some sessions were saved) is instant
                              onToggle={() =>
                                whole
                                  ? removeTimeslot(s.id, s.name)
                                  : toggleTimeslot(s.id, s.name)
                              }
                            />
                          }
                        >
                          {(clashes.length > 0 || !whole) && (
                            <p className="mt-2 flex flex-wrap gap-2">
                              {!whole && (
                                <Tag dim>
                                  {plural(s.matches.length, "session")} added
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
                          <TimeslotSessions
                            timeslot={s}
                            where={where}
                            saved={saved}
                          />
                        </TimeslotBlock>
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
