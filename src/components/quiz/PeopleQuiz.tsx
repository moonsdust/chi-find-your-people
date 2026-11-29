// "Find people like me": a few questions about someone's interests and how they
// work, then a list of presenters whose talks at the conference match.
// Phones: shown as its own page (the viz is hidden). Desktop: right half of the screen.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ID, ProgrammeData } from "../../types/programmeData";
import {
  findPeople,
  getMethodOptions,
  MAX_PEOPLE,
  peopleToText,
  type PeopleAnswers,
} from "../../utils/people";
import {
  canShareText,
  copyText,
  loadJSON,
  removeJSON,
  saveJSON,
  shareText,
} from "../../utils/share";
import { getTopicIndex } from "../../utils/topics";
import { btnPrimary, btnQuiet, btnSecondary, focusRing } from "../ui/styles";
import { RedoIcon } from "../ui/RedoIcon";
import { peopleCount } from "../../utils/programme";
import {
  isPersonSaved,
  togglePerson,
  useSavedPeople,
} from "../../utils/savedPeople";
import { PersonCard } from "../saved/PersonCard";
import { ChoiceChips, QuizFrame, QuizQuestion, toggleIn } from "./QuizFrame";

const STORAGE_KEY = "chi-people-quiz-v1";
const QUESTIONS = 3;
const RESULTS = QUESTIONS;
const PAGE = 15; // people shown at a time

export interface PeopleQuizProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  /** Opens My schedule on its People tab */
  onOpenSavedPeople?: () => void;
  /** Your top matches (person ids), drawn in gold on the map; [] after "Redo the quiz" */
  onMatchesChange?: (ids: ID[]) => void;
  className?: string;
}

export default function PeopleQuiz({
  programme,
  onClose,
  onOpenSavedPeople,
  onMatchesChange,
  className = "",
}: PeopleQuizProps) {
  const savedPeople = useSavedPeople();
  const topics = useMemo(
    () => (programme ? getTopicIndex(programme).available : []),
    [programme],
  );
  const methods = useMemo(
    () => (programme ? getMethodOptions(programme) : []),
    [programme],
  );
  const [saved] = useState(() => loadJSON<PeopleAnswers>(STORAGE_KEY));
  const [answers, setAnswers] = useState<PeopleAnswers>(
    () => saved ?? { topicIds: [], methodIds: [], keywords: "" },
  );
  const [step, setStep] = useState(saved ? RESULTS : 0);
  const [shown, setShown] = useState(PAGE);
  const [status, setStatus] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  const validTopics = answers.topicIds.filter((id) =>
    topics.some((t) => t.id === id),
  );

  const matches = useMemo(
    () =>
      programme && step === RESULTS
        ? findPeople(programme, { ...answers, topicIds: validTopics })
        : [],
    [programme, step, answers, topics],
  );
  const visible = matches.slice(0, shown);

  // The first page of matches is "your matches" on the map
  useEffect(() => {
    if (step === RESULTS)
      onMatchesChange?.(matches.slice(0, PAGE).map((m) => m.id));
  }, [step, matches, onMatchesChange]);
  const text = programme ? peopleToText(programme, visible) : "";

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    bodyRef.current?.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
    setStatus("");
    setShown(PAGE);
  }, [step]);

  // Need at least one thing to match on
  const canContinue =
    step === 0
      ? true // topics are optional if they describe their work later
      : step === QUESTIONS - 1
        ? validTopics.length > 0 ||
          answers.methodIds.length > 0 ||
          answers.keywords.trim() !== ""
        : true;

  const next = () => {
    if (step === QUESTIONS - 1) {
      saveJSON(STORAGE_KEY, answers);
      setStep(RESULTS);
    } else {
      setStep(step + 1);
    }
  };

  // Clear every answer (and the saved copy) and go back to question 1
  const startOver = () => {
    removeJSON(STORAGE_KEY);
    onMatchesChange?.([]);
    setAnswers({ topicIds: [], methodIds: [], keywords: "" });
    setStep(0);
  };

  const onCopy = async () =>
    setStatus(
      (await copyText(text))
        ? "Copied! Paste it into your notes app."
        : "Couldn’t copy. Try Share instead.",
    );

  let content: ReactNode = null;
  if (!programme) {
    content = (
      <p className="text-sm text-mute">The programme hasn’t loaded yet.</p>
    );
  } else if (step === 0) {
    content = (
      <QuizQuestion
        headingRef={headingRef}
        title="What do you work on?"
        help={`Pick the topics closest to your own work.${validTopics.length ? ` ${validTopics.length} picked.` : ""}`}
      >
        <ChoiceChips
          label="Topics"
          options={topics}
          selected={answers.topicIds}
          onToggle={(id) =>
            setAnswers((a) => ({ ...a, topicIds: toggleIn(a.topicIds, id) }))
          }
        />
      </QuizQuestion>
    );
  } else if (step === 1) {
    content = (
      <QuizQuestion
        headingRef={headingRef}
        title="How do you work?"
        help="Optional. Pick the kinds of research you do, so we can find people with similar approaches."
      >
        <ChoiceChips
          label="Research approaches"
          options={methods.map((m) => ({ id: m.id, label: m.label }))}
          selected={answers.methodIds}
          onToggle={(id) =>
            setAnswers((a) => ({ ...a, methodIds: toggleIn(a.methodIds, id) }))
          }
        />
      </QuizQuestion>
    );
  } else if (step === 2) {
    content = (
      <QuizQuestion
        headingRef={headingRef}
        title="Describe your work in a few words"
        help="Optional. Separate ideas with commas, e.g. the things your thesis or project is about. Spelling doesn’t have to be perfect."
      >
        <label htmlFor="people-keywords" className="sr-only">
          Your work
        </label>
        <input
          id="people-keywords"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="e.g. screen readers, charts, older adults"
          value={answers.keywords}
          onChange={(e) =>
            setAnswers((a) => ({ ...a, keywords: e.target.value }))
          }
          onKeyDown={(e) => e.key === "Enter" && canContinue && next()}
          className={`min-h-12 w-full rounded-control border border-ink bg-paper px-4 text-base placeholder:text-ink/50 ${focusRing}`}
        />
        {!canContinue && (
          <p className="mt-3 text-sm text-mute">
            Pick a topic or type something here.
          </p>
        )}
      </QuizQuestion>
    );
  } else {
    content = (
      <div>
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold leading-tight tracking-tight outline-none"
        >
          People to meet
        </h3>
        <p className="mt-2 text-sm text-mute">
          {matches.length === 0
            ? "No presenters matched your answers."
            : `The following are presenters whose work is closest to your interests. The top ${Math.min(PAGE, matches.length)} are gold on the map.`}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {/* keeps your answers so you can tweak them */}
          <button
            type="button"
            onClick={() => setStep(0)}
            className={`${btnSecondary} min-h-11 text-sm`}
          >
            Change answers
          </button>
          {/* clears every answer and goes back to question 1 */}
          <button
            type="button"
            onClick={startOver}
            className={btnQuiet}
          >
            <RedoIcon /> Redo the quiz
          </button>
        </div>

        {matches.length === 0 ? (
          <p className="mt-6 rounded-control bg-paper-dim p-6 text-center text-sm text-mute">
            Try picking more topics, or describe your work in different words.
          </p>
        ) : (
          <>
            <p className="mt-6 text-sm text-mute">
              {matches.length === MAX_PEOPLE
                ? `Your ${MAX_PEOPLE} best matches, best first.`
                : `${peopleCount(matches.length)} matched, best first.`}
            </p>
            {/* how many are saved so far, and where to find them */}
            <p className="mt-2 text-sm text-mute" aria-live="polite">
              {savedPeople.length === 0
                ? "Tap Add on anyone you’d like to meet to keep them in your list."
                : `${peopleCount(savedPeople.length)} in your list.`}{" "}
              {savedPeople.length > 0 && onOpenSavedPeople && (
                <button
                  type="button"
                  onClick={onOpenSavedPeople}
                  className={`cursor-pointer text-ink underline underline-offset-2 ${focusRing}`}
                >
                  See your people
                </button>
              )}
            </p>
            <ol className="mt-4 space-y-5">
              {visible.map((p) => (
                <PersonCard
                  key={p.id}
                  person={p}
                  saved={isPersonSaved(savedPeople, p.id)}
                  onToggle={() => togglePerson(p)}
                />
              ))}
            </ol>
            {matches.length > shown && (
              <button
                type="button"
                onClick={() => setShown(shown + PAGE)}
                className={`${btnSecondary} mt-4 w-full`}
              >
                Show {Math.min(PAGE, matches.length - shown)} more people
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const footer = !programme ? null : step < RESULTS ? (
    <div className="flex gap-3">
      {step > 0 && (
        <button
          type="button"
          onClick={() => setStep(step - 1)}
          className={btnSecondary}
        >
          Back
        </button>
      )}
      <button
        type="button"
        onClick={next}
        disabled={!canContinue}
        className={`${btnPrimary} flex-1`}
      >
        {step === QUESTIONS - 1 ? "Find people" : "Next"}
      </button>
    </div>
  ) : matches.length > 0 ? (
    <div className="flex gap-3">
      <button type="button" onClick={onCopy} className={`${btnPrimary} flex-1`}>
        Copy list
      </button>
      {canShareText() && (
        <button
          type="button"
          onClick={() => shareText(text.split("\n")[0], text)}
          className={`${btnSecondary} flex-1`}
        >
          Share
        </button>
      )}
    </div>
  ) : null;

  return (
    <QuizFrame
      id="people-quiz"
      title="Find people like me"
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
