// One person in "Find people like me" results, a topic's people, and My schedule's People tab:
// name, affiliation, what you have in common, their talks, and an Add / Added button.
// Only the first few talks show (they're listed best match first); the rest are one tap away.
import { useState } from "react";
import type { Ref } from "react";
import type { PersonMatch } from "../../utils/people";
import type { SavedPerson } from "../../utils/savedPeople";
import { TalkDetails } from "../quiz/QuizFrame";
import { SaveButton } from "../ui/SaveButton";
import { btnQuiet, tagSmall } from "../ui/styles";

/** Talks shown before "Show N more talks" */
const TALKS_SHOWN = 2;
/** Reasons listed before "+N" */
const REASONS_SHOWN = 4;

export function PersonCard({
  person: p,
  saved,
  onToggle,
  matched = false,
  reasonsLabel = "In common",
  className = "",
  ref,
}: {
  person: PersonMatch | SavedPerson;
  saved: boolean;
  onToggle: () => void;
  /** One of your matches from "Find people like me" (gold on the map) */
  matched?: boolean;
  /** Words before the list of reasons, e.g. "Also in" for a topic's other topics */
  reasonsLabel?: string;
  className?: string;
  ref?: Ref<HTMLLIElement>;
}) {
  const [allTalks, setAllTalks] = useState(false);
  const talks = allTalks ? p.talks : p.talks.slice(0, TALKS_SHOWN);
  const hidden = p.talks.length - talks.length;
  const extraReasons = p.reasons.length - REASONS_SHOWN;

  return (
    <li ref={ref} className={`border-t border-ink pt-5 first:border-t-0 first:pt-0 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold leading-snug">
            {p.name}
            {matched && <span className={`${tagSmall} bg-accent py-0.5 text-xs font-semibold text-fg`}>Your match</span>}
          </p>
          {p.affiliation && <p className="mt-0.5 text-xs text-mute">{p.affiliation}</p>}
        </div>
        <SaveButton saved={saved} name={p.name} list="my people" onToggle={onToggle} />
      </div>
      {p.reasons.length > 0 && (
        <p className="mt-2 text-sm text-mute">
          <span className="font-semibold text-body">{reasonsLabel}:</span> {p.reasons.slice(0, REASONS_SHOWN).join(", ")}
          {extraReasons > 0 && ` +${extraReasons}`}
        </p>
      )}
      <p className="mt-3 border-t border-ink/30 pt-3 text-xs text-mute">
        {p.talks.length === 1 ? "Presenting" : `Presenting ${p.talks.length} talks`}. Tap a talk for details.
      </p>
      <ul className="mt-1 space-y-0.5">
        {talks.map((t) => (
          <TalkDetails key={t.id} talk={t} where={[t.when, t.room, t.session].filter(Boolean).join(", ") || undefined} />
        ))}
      </ul>
      {(hidden > 0 || allTalks) && p.talks.length > TALKS_SHOWN && (
        <button type="button" className={`${btnQuiet} -ml-3 mt-1`} aria-expanded={allTalks} onClick={() => setAllTalks(!allTalks)}>
          {allTalks ? "Show fewer talks" : `Show ${hidden} more talk${hidden === 1 ? "" : "s"}`}
        </button>
      )}
    </li>
  );
}
