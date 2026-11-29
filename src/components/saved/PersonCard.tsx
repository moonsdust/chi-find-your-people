// One person in "Find people like me" results, a topic's people, and My schedule's People tab:
// name, affiliation, what you have in common, their talks, and an Add / Added button.
import type { Ref } from "react";
import type { PersonMatch } from "../../utils/people";
import type { SavedPerson } from "../../utils/savedPeople";
import { TalkDetails } from "../quiz/QuizFrame";
import { SaveButton } from "../ui/SaveButton";
import { Tag } from "../ui/Tag";
import { tagSmall } from "../ui/styles";

export function PersonCard({
  person: p,
  saved,
  onToggle,
  matched = false,
  className = "",
  ref,
}: {
  person: PersonMatch | SavedPerson;
  saved: boolean;
  onToggle: () => void;
  /** One of your matches from "Find people like me" (gold on the map) */
  matched?: boolean;
  className?: string;
  ref?: Ref<HTMLLIElement>;
}) {
  return (
    <li ref={ref} className={`border-t border-ink pt-5 first:border-t-0 first:pt-0 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{p.name}</p>
          {p.affiliation && <p className="mt-0.5 text-xs text-mute">{p.affiliation}</p>}
        </div>
        <SaveButton saved={saved} name={p.name} list="my people" onToggle={onToggle} />
      </div>
      {(matched || p.reasons.length > 0) && (
        <p className="mt-2 flex flex-wrap gap-2">
          {matched && <span className={`${tagSmall} bg-accent font-semibold text-fg`}>Your match</span>}
          {p.reasons.slice(0, 4).map((r) => (
            <Tag key={r} dim>
              {r}
            </Tag>
          ))}
        </p>
      )}
      <p className="mt-3 border-t border-ink/30 pt-3 text-xs text-mute">
        {p.talks.length === 1 ? "Presenting" : `Presenting ${p.talks.length} talks`}. Tap a talk for details.
      </p>
      <ul className="mt-1 space-y-0.5">
        {p.talks.map((t) => (
          <TalkDetails key={t.id} talk={t} where={[t.when, t.room, t.session].filter(Boolean).join(", ") || undefined} />
        ))}
      </ul>
    </li>
  );
}
