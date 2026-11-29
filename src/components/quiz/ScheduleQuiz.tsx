// "Plan my schedule": a short quiz that builds a personal list of sessions.
// Phones: shown as its own page (the viz is hidden). Desktop: right half of the screen.
//
// Results screen: the answers are shown as chips at the top. Tapping one opens that question,
// and "Update schedule" returns to the results. The footer's main button adds the plan to
// My schedule; image / copy / share are under "Export".
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { lookups, plural } from "../../utils/programme";
import type { ProgrammeData } from "../../types/programmeData";
import {
  buildSchedule,
  getQuizOptions,
  parseKeywords,
  scheduleToText,
  type Pace,
  type PlannedDay,
  type PlannedSession,
  type QuizAnswers,
} from "../../utils/schedule";
import { formatTimeRange } from "../../utils/trackDetails";
import { renderSchedulePdf } from "../../utils/schedulePdf";
import { SessionBlock } from "../ui/SessionBlock";
import { SaveButton } from "../ui/SaveButton";
import { CheckIcon } from "../ui/CheckIcon";
import { RedoIcon } from "../ui/RedoIcon";
import { Chevron } from "../ui/Chevron";
import { addSessions, isSessionSaved, toggleSession, useSavedSchedule } from "../../utils/savedSchedule";
import { SessionTalks } from "./SessionTalks";
import { canShareText, copyText, loadJSON, removeJSON, saveFile, saveJSON, shareText } from "../../utils/share";
import { btnPrimary, btnSecondary, chip, chipOff, chipOn, focusRing } from "../ui/styles";
import { ChoiceChips, QuizFrame, QuizQuestion, toggleIn } from "./QuizFrame";

const STORAGE_KEY = "chi-schedule-quiz-v2"; // v2: topics replaced tracks
const QUESTIONS = 5;
const RESULTS = QUESTIONS; // step index of the results screen
/** Answer summary chips: how many names to show before "+N" */
const SUMMARY_NAMES = 2;

const PACES: { id: Pace; label: string; detail: string }[] = [
  { id: "relaxed", label: "Relaxed", detail: "Up to 2 sessions a day, with time for hallway chats" },
  { id: "balanced", label: "Balanced", detail: "Up to 4 sessions a day" },
  { id: "packed", label: "Packed", detail: "As many as fit without clashes" },
];

/** What's kept between visits: the answers, plus when the schedule was made */
type StoredAnswers = QuizAnswers & { savedAt?: number };

const countSessions = (days: PlannedDay[]) => days.reduce((n, d) => n + d.sessions.length, 0);

/** "Accessibility, VR +2" */
const shortList = (names: string[]) =>
  names.length <= SUMMARY_NAMES
    ? names.join(", ")
    : `${names.slice(0, SUMMARY_NAMES).join(", ")} +${names.length - SUMMARY_NAMES}`;

/** ["3 talks on Accessibility", "Mentions “VR”", "Mentions “haptics”"]
 *  -> "3 talks on Accessibility, mentions “VR” and “haptics”" */
const reasonText = (reasons: string[]) => {
  const MENTIONS = "Mentions ";
  const words = reasons.filter((r) => r.startsWith(MENTIONS)).map((r) => r.slice(MENTIONS.length));
  const parts = reasons.filter((r) => !r.startsWith(MENTIONS));
  if (words.length) {
    const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
    parts.push(`${parts.length ? "mentions" : "Mentions"} ${list}`);
  }
  return parts.join(", ");
};

/** Selected rows (days, pace) use the same on/off style as the chips */
const rowChoice = (on: boolean) => `${chip} ${on ? chipOn : chipOff} min-h-12 w-full justify-between gap-4 text-left text-base`;

export interface ScheduleQuizProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  className?: string;
}

export default function ScheduleQuiz({ programme, onClose, className = "" }: ScheduleQuizProps) {
  const options = useMemo(() => (programme ? getQuizOptions(programme) : null), [programme]);
  const allDays = useMemo(() => options?.days.map((d) => d.key) ?? [], [options]);
  const [stored] = useState(() => loadJSON<StoredAnswers>(STORAGE_KEY));
  const [answers, setAnswers] = useState<QuizAnswers>(() => {
    if (stored) {
      const { savedAt: _at, ...rest } = stored;
      return rest;
    }
    return { topicIds: [], typeIds: [], days: allDays, pace: "balanced", keywords: "" };
  });
  const [plannedAt, setPlannedAt] = useState(stored?.savedAt);
  /** True while showing the results from a previous visit (until the answers change) */
  const [fromLastVisit, setFromLastVisit] = useState(!!stored);
  const [step, setStep] = useState(stored ? RESULTS : 0);
  /** Set while changing one answer from the results: the answers to go back to on "Back to schedule" */
  const [beforeEdit, setBeforeEdit] = useState<QuizAnswers | null>(null);
  const editing = beforeEdit !== null;
  const [exportOpen, setExportOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const savedSchedule = useSavedSchedule();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  // Drop answers that no longer exist in the (possibly updated) programme
  const validDays = answers.days.filter((d) => allDays.includes(d));
  const validTopics = answers.topicIds.filter((id) => options?.topics.some((t) => t.id === id));
  const hasPick = validTopics.length > 0 || parseKeywords(answers.keywords).length > 0;

  /** The answers as the planner should see them */
  const effective = (a: QuizAnswers): QuizAnswers => {
    const days = a.days.filter((d) => allDays.includes(d));
    return {
      ...a,
      topicIds: a.topicIds.filter((id) => options?.topics.some((t) => t.id === id)),
      days: days.length ? days : allDays,
    };
  };

  const schedule = useMemo(
    () => (programme && step === RESULTS ? buildSchedule(programme, effective(answers)) : []),
    [programme, step, answers, options],
  );
  const sessionCount = countSessions(schedule);
  const summary = `${plural(sessionCount, "session")} over ${plural(schedule.length, "day")}.`;
  const text = programme ? scheduleToText(programme, schedule) : "";
  const heading = text.split("\n")[0];

  // Sessions already in My schedule (whole, or a talk from them), to warn about clashes
  const savedSlots = useMemo(() => {
    if (!programme) return [];
    const L = lookups(programme);
    const ids = new Set([...savedSchedule.sessions, ...savedSchedule.talks.map((t) => t.sessionId)]);
    return [...ids].flatMap((id) => {
      const s = L.sessions.get(id);
      const slot = s && L.slots.get(s.timeSlotId);
      return s && slot ? [{ id, name: s.name, start: slot.startDate, end: slot.endDate }] : [];
    });
  }, [programme, savedSchedule]);
  const clashWith = (s: PlannedSession) => savedSlots.find((o) => o.id !== s.id && s.start < o.end && o.start < s.end);

  // Nothing matched: try each quick fix and only offer the ones that return results
  const fixes = useMemo(() => {
    if (!programme || !options || step !== RESULTS || sessionCount > 0) return [];
    const out: { label: string; patch: Partial<QuizAnswers>; count: number }[] = [];
    const tryFix = (label: string, patch: Partial<QuizAnswers>) => {
      const count = countSessions(buildSchedule(programme, effective({ ...answers, ...patch })));
      if (count > 0) out.push({ label, patch, count });
    };
    const someTypes = answers.typeIds.length > 0;
    const someDays = validDays.length < allDays.length;
    if (someTypes) tryFix("Include every session type", { typeIds: [] });
    if (someDays) tryFix("Include every day", { days: allDays });
    if (out.length === 0 && someTypes && someDays) tryFix("Include every type and day", { typeIds: [], days: allDays });
    return out;
  }, [programme, options, step, answers, sessionCount]);

  // New step: start at the top and move screen-reader focus to the question
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    bodyRef.current?.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
    setStatus("");
    setExportOpen(false);
  }, [step]);

  const persist = (a: QuizAnswers) => {
    const at = Date.now();
    saveJSON(STORAGE_KEY, { ...a, savedAt: at } satisfies StoredAnswers);
    setPlannedAt(at);
    setFromLastVisit(false);
  };

  const finish = () => {
    persist(answers);
    setBeforeEdit(null);
    setStep(RESULTS);
  };

  const editStep = (i: number) => {
    setBeforeEdit(answers);
    setStep(i);
  };

  // Clear every answer (and the saved copy) and go back to question 1. My schedule isn't touched.
  const startOver = () => {
    removeJSON(STORAGE_KEY);
    setAnswers({ topicIds: [], typeIds: [], days: allDays, pace: "balanced", keywords: "" });
    setPlannedAt(undefined);
    setFromLastVisit(false);
    setBeforeEdit(null);
    setStep(0);
  };

  const cancelEdit = () => {
    if (beforeEdit) setAnswers(beforeEdit);
    setBeforeEdit(null);
    setStep(RESULTS);
  };

  const applyFix = (f: (typeof fixes)[number]) => {
    const a = { ...answers, ...f.patch };
    setAnswers(a);
    persist(a);
    setStatus(`Updated: found ${plural(f.count, "session")}.`);
  };

  // Step 0 is skippable (keywords at the end also count); the last step needs a topic or a word
  const canFinish = hasPick && validDays.length > 0;
  const canContinue = editing ? canFinish : step === 2 ? validDays.length > 0 : step === QUESTIONS - 1 ? hasPick : true;

  const next = () => {
    if (!canContinue) return;
    if (editing || step === QUESTIONS - 1) finish();
    else setStep(step + 1);
  };

  /** Shown above the footer buttons: progress on the current question, or why you can't go on */
  const hint = (() => {
    if (step >= RESULTS) return "";
    if (!canContinue) {
      if (step === 2 || (editing && validDays.length === 0)) return "Pick at least one day.";
      return editing ? "Pick a topic or type a word to look for." : "Pick a topic in question 1, or type a word here.";
    }
    if (step === 0) {
      return validTopics.length
        ? `${plural(validTopics.length, "topic")} picked`
        : editing
          ? ""
          : "None picked? That’s fine, you can type your own words at the end.";
    }
    return "";
  })();

  const onCopy = async () =>
    setStatus((await copyText(text)) ? "Copied! Paste it into your notes app." : "Couldn’t copy. Try Share instead.");
  const onShare = () => shareText(heading, text);
  const onSavePdf = async () => {
    setSaving(true);
    setStatus("Making your PDF…");
    try {
      const blob = await renderSchedulePdf(heading, summary, schedule);
      const how = await saveFile(blob, "my-chi-schedule.pdf", heading);
      setStatus(how === "downloaded" ? "PDF downloaded." : how === "shared" ? "Done! Choose “Save to Files” to keep it." : "");
    } catch {
      setStatus("Couldn’t make the PDF. Try Copy text instead.");
    } finally {
      setSaving(false);
    }
  };

  // Pace is a radio group: arrow keys move the choice, Tab leaves the group
  const onPaceKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const i = PACES.findIndex((p) => p.id === answers.pace);
    const n = (i + delta + PACES.length) % PACES.length;
    setAnswers((a) => ({ ...a, pace: PACES[n].id }));
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[n]?.focus();
  };

  let content: ReactNode = null;
  if (!programme || !options) {
    content = <p className="text-sm text-mute">The programme hasn’t loaded yet.</p>;
  } else if (step === 0) {
    content = (
      <QuizQuestion
        headingRef={headingRef}
        title="What are you interested in?"
        help={editing ? "Pick as many topics as you like." : "Pick as many topics as you like, or skip this and type your own words at the end."}
      >
        <ChoiceChips
          label="Topics"
          options={options.topics}
          selected={answers.topicIds}
          onToggle={(id) => setAnswers((a) => ({ ...a, topicIds: toggleIn(a.topicIds, id) }))}
        />
      </QuizQuestion>
    );
  } else if (step === 1) {
    const any = answers.typeIds.length === 0;
    content = (
      <QuizQuestion headingRef={headingRef} title="What kinds of sessions?" help="Leave it on “Anything” if you don’t mind.">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={any}
            onClick={() => setAnswers((a) => ({ ...a, typeIds: [] }))}
            className={`${chip} ${any ? chipOn : chipOff}`}
          >
            Anything
          </button>
          <ChoiceChips
            label="Session types"
            className="contents"
            options={options.types.map((t) => ({ id: t.id, label: t.name, color: t.color }))}
            selected={answers.typeIds}
            onToggle={(id) => setAnswers((a) => ({ ...a, typeIds: toggleIn(a.typeIds, id) }))}
          />
        </div>
      </QuizQuestion>
    );
  } else if (step === 2) {
    content = (
      <QuizQuestion headingRef={headingRef} title="Which days are you there?" help="Untick any days you’re not attending.">
        <div role="group" aria-label="Days" className="grid gap-2">
          {options.days.map((d) => {
            const on = answers.days.includes(d.key);
            return (
              <button
                key={d.key}
                type="button"
                aria-pressed={on}
                onClick={() => setAnswers((a) => ({ ...a, days: toggleIn(a.days, d.key) }))}
                className={rowChoice(on)}
              >
                {d.label}
                <span className="grid size-5 shrink-0 place-items-center">{on && <CheckIcon className="size-4" />}</span>
              </button>
            );
          })}
        </div>
      </QuizQuestion>
    );
  } else if (step === 3) {
    content = (
      <QuizQuestion headingRef={headingRef} title="How busy do you want to be?" help="We’ll never put two sessions at the same time.">
        <div role="radiogroup" aria-label="Pace" className="grid gap-2" onKeyDown={onPaceKey}>
          {PACES.map((p) => {
            const on = answers.pace === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => setAnswers((a) => ({ ...a, pace: p.id }))}
                className={`${rowChoice(on)} py-3`}
              >
                <span>
                  <span className="block font-semibold">{p.label}</span>
                  <span className="mt-0.5 block text-sm opacity-80">{p.detail}</span>
                </span>
                <span className="grid size-5 shrink-0 place-items-center">{on && <CheckIcon className="size-4" />}</span>
              </button>
            );
          })}
        </div>
      </QuizQuestion>
    );
  } else if (step === 4) {
    content = (
      <QuizQuestion
        headingRef={headingRef}
        title="Anything specific?"
        help={`${hasPick && !parseKeywords(answers.keywords).length ? "Optional. " : ""}Words to look for in talk titles, sessions and abstracts, separated by commas. Spelling doesn’t have to be perfect.`}
      >
        <label htmlFor="quiz-keywords" className="sr-only">
          Keywords
        </label>
        <input
          id="quiz-keywords"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="e.g. VR, older adults, haptics"
          value={answers.keywords}
          onChange={(e) => setAnswers((a) => ({ ...a, keywords: e.target.value }))}
          onKeyDown={(e) => e.key === "Enter" && next()}
          className={`min-h-12 w-full rounded-control border border-ink bg-paper px-4 text-base placeholder:text-ink/50 ${focusRing}`}
        />
      </QuizQuestion>
    );
  } else {
    /* ----- results ----- */
    const topicNames = validTopics.map((id) => options.topics.find((t) => t.id === id)?.label ?? "");
    const typeNames = answers.typeIds.flatMap((id) => options.types.find((t) => t.id === id)?.name ?? []);
    const words = parseKeywords(answers.keywords);
    const answerChips = [
      { step: 0, label: "Topics", value: topicNames.length ? shortList(topicNames) : "None" },
      { step: 1, label: "Types", value: typeNames.length ? shortList(typeNames) : "Anything" },
      {
        step: 2,
        label: "Days",
        value: validDays.length === 0 || validDays.length === allDays.length ? "All days" : `${validDays.length} of ${allDays.length}`,
      },
      { step: 3, label: "Pace", value: PACES.find((p) => p.id === answers.pace)?.label ?? "" },
      { step: 4, label: "Words", value: words.length ? shortList(words.map((w) => `“${w}”`)) : "None" },
    ];
    const plannedOn =
      fromLastVisit &&
      (plannedAt
        ? `Planned on ${new Date(plannedAt).toLocaleDateString(undefined, { day: "numeric", month: "long" })} from your last answers.`
        : "Planned from your last answers.");

    content = (
      <div>
        <h3 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold leading-tight tracking-tight outline-none">
          Your schedule
        </h3>
        <p className="mt-2 text-sm text-mute">
          {sessionCount === 0 ? "Nothing matched your answers." : `${summary} Tap a talk for its abstract, authors and room.`}
          {plannedOn && ` ${plannedOn}`}
        </p>

        <div className="mt-4">
          <p id="quiz-answers-label" className="text-xs text-mute">
            Your answers (tap one to change it)
          </p>
          <ul aria-labelledby="quiz-answers-label" className="mt-2 flex flex-wrap gap-2">
            {answerChips.map((c) => (
              <li key={c.step} className="max-w-full">
                <button
                  type="button"
                  onClick={() => editStep(c.step)}
                  aria-label={`Change ${c.label.toLowerCase()}: ${c.value}`}
                  className={`${chip} ${chipOff} max-w-full`}
                >
                  <span className="text-mute">{c.label}</span>
                  <span className="truncate">{c.value}</span>
                </button>
              </li>
            ))}
          </ul>
          {/* clears every answer and goes back to question 1 */}
          <button type="button" onClick={startOver} className={`${btnSecondary} mt-3 min-h-11 text-sm`}>
            <RedoIcon /> Redo the quiz
          </button>
        </div>

        {sessionCount === 0 ? (
          <div className="mt-6 border border-ink/30 p-6 text-center">
            <p className="text-sm text-mute">
              {fixes.length
                ? "One change would find some sessions:"
                : "Try more topics, or a few words to look for in talk titles."}
            </p>
            <div className="mt-4 grid gap-2">
              {fixes.map((f) => (
                <button key={f.label} type="button" onClick={() => applyFix(f)} className={`${btnSecondary} text-sm`}>
                  {f.label} ({plural(f.count, "session")})
                </button>
              ))}
              {fixes.length === 0 && (
                <button type="button" onClick={() => editStep(0)} className={`${btnSecondary} text-sm`}>
                  Change topics
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-8 space-y-10">
            {schedule.map((day) => {
              const dayEnd = Math.max(...day.sessions.map((s) => s.end));
              return (
                <section key={day.key} aria-labelledby={`day-${day.key}`} className="quiz-reveal">
                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink pb-2">
                    <h4 id={`day-${day.key}`} className="text-lg font-semibold tracking-tight text-ink">
                      {day.label}
                    </h4>
                    <p className="text-sm text-mute">
                      {plural(day.sessions.length, "session")}, {formatTimeRange(programme, day.sessions[0].start, dayEnd)}
                    </p>
                  </div>
                  <ol className="space-y-5">
                    {day.sessions.map((s) => {
                      const room = `${s.room}${s.floor ? ` (${s.floor})` : ""}`;
                      const where = `${day.label}, ${s.timeLabel}, ${room}, ${s.name}`;
                      const clash = clashWith(s);
                      return (
                        <SessionBlock
                          key={s.id}
                          divider="soft"
                          time={s.timeLabel}
                          room={room}
                          title={s.name}
                          action={
                            <SaveButton
                              saved={isSessionSaved(savedSchedule, s.id)}
                              name={s.name}
                              onToggle={() => toggleSession(s.id, s.name)}
                            />
                          }
                        >
                          {/* why it's here: plain text, so it doesn't look like the time and room boxes */}
                          {s.reasons.length > 0 && <p className="mt-1 text-sm text-mute">Why: {reasonText(s.reasons)}</p>}
                          {clash && (
                            <p className="mt-2 text-sm text-ink">
                              <span className="font-semibold">Clash:</span> same time as “{clash.name}”, already in your schedule.
                            </p>
                          )}
                          <SessionTalks session={s} where={where} saved={savedSchedule} />
                        </SessionBlock>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const hintLine = hint && <p className="mb-2 text-center text-xs text-mute">{hint}</p>;

  let footer: ReactNode = null;
  if (programme && editing && step < RESULTS) {
    footer = (
      <>
        {hintLine}
        <div className="flex gap-3">
          <button type="button" onClick={cancelEdit} className={btnSecondary}>
            Back to schedule
          </button>
          <button type="button" onClick={next} disabled={!canContinue} className={`${btnPrimary} flex-1`}>
            Update schedule
          </button>
        </div>
      </>
    );
  } else if (programme && step < RESULTS) {
    footer = (
      <>
        {hintLine}
        <div className="flex gap-3">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className={btnSecondary}>
              Back
            </button>
          )}
          <button type="button" onClick={next} disabled={!canContinue} className={`${btnPrimary} flex-1`}>
            {step === QUESTIONS - 1 ? "See my schedule" : "Next"}
          </button>
        </div>
      </>
    );
  } else if (programme && sessionCount > 0) {
    const ids = schedule.flatMap((d) => d.sessions.map((s) => s.id));
    const notYet = ids.filter((id) => !isSessionSaved(savedSchedule, id)).length;
    footer = (
      <>
        {exportOpen && (
          <div id="schedule-export" className="mb-2 flex gap-2">
            <button type="button" onClick={onSavePdf} disabled={saving} className={`${btnSecondary} min-h-11 flex-1 whitespace-nowrap px-2 text-sm`}>
              Save PDF
            </button>
            <button type="button" onClick={onCopy} className={`${btnSecondary} min-h-11 flex-1 whitespace-nowrap px-2 text-sm`}>
              Copy text
            </button>
            {canShareText() && (
              <button type="button" onClick={onShare} className={`${btnSecondary} min-h-11 flex-1 whitespace-nowrap px-2 text-sm`}>
                Share
              </button>
            )}
          </div>
        )}
        <div className="flex gap-2">
          {notYet === 0 ? (
            <button type="button" onClick={() => addSessions(ids)} className={`${btnSecondary} flex-1 px-3 text-sm`}>
              <CheckIcon /> {sessionCount === 1 ? "In my schedule" : sessionCount === 2 ? "Both in my schedule" : `All ${sessionCount} in my schedule`}
            </button>
          ) : (
            <button type="button" onClick={() => addSessions(ids)} className={`${btnPrimary} flex-1 px-3 text-sm`}>
              {notYet < sessionCount
                ? `Add the other ${notYet} to my schedule`
                : sessionCount === 1
                  ? "Add it to my schedule"
                  : sessionCount === 2
                    ? "Add both to my schedule"
                    : `Add all ${sessionCount} to my schedule`}
            </button>
          )}
          <button
            type="button"
            aria-expanded={exportOpen}
            aria-controls="schedule-export"
            onClick={() => setExportOpen((o) => !o)}
            className={`${btnSecondary} px-4 text-sm`}
          >
            Export
            <Chevron className={exportOpen ? "rotate-180" : ""} />
          </button>
        </div>
      </>
    );
  }

  return (
    <QuizFrame
      id="schedule-quiz"
      title="Plan my schedule"
      step={step}
      total={QUESTIONS}
      onClose={onClose}
      footer={footer}
      status={status}
      bodyRef={bodyRef}
      className={className}
    >
      {content}
    </QuizFrame>
  );
}
