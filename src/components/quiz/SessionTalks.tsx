// The first few talks of a session show on the card, the rest in a "Show more" dropdown
import { Fragment, useState } from "react";
import { plural } from "../../utils/programme";
import type { PlannedSession } from "../../utils/schedule";
import { isSessionSaved, isTalkSaved, toggleTalk, type SavedSchedule } from "../../utils/savedSchedule";
import { Chevron } from "../ui/Chevron";
import { SaveButton } from "../ui/SaveButton";
import { btnSecondary, focusRing } from "../ui/styles";
import { TalkDetails } from "./QuizFrame";

// Big poster sessions can have 90+ talks
const TALK_LIMIT = 20;
const SHOWN_ON_CARD = 3;

// Hidden when the whole session is already saved
function talkAction(saved: SavedSchedule, s: PlannedSession, t: { id: number; title: string }) {
  if (isSessionSaved(saved, s.id)) return undefined;
  return <SaveButton saved={isTalkSaved(saved, t.id, s.id)} name={t.title} onToggle={() => toggleTalk(t.id, s.id, t.title)} />;
}

// Matching talks first (best first), then the rest of the session
function MoreTalks({ session: s, where, saved }: { session: PlannedSession; where: string; saved: SavedSchedule }) {
  const [limit, setLimit] = useState(TALK_LIMIT);
  const all = [...s.matches.map((t) => ({ t, match: true })), ...s.others.map((t) => ({ t, match: false }))];
  // The card already shows up to SHOWN_ON_CARD matches; the dropdown starts after those
  const onCard = Math.min(SHOWN_ON_CARD, s.matches.length);
  const rest = all.slice(onCard, limit);
  const hidden = all.length - Math.max(limit, onCard);
  if (all.length <= onCard) return null;
  const restTotal = all.length - onCard;
  const firstOther = rest.findIndex((r) => !r.match);
  return (
    <details className="group mt-2">
      <summary className={`flex min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden items-center gap-2 text-sm text-ink ${focusRing}`}>
        <Chevron className="group-open:rotate-180" />
        <span className="group-open:hidden">Show {plural(restTotal, "more session")}</span>
        <span className="hidden group-open:inline">Hide sessions</span>
      </summary>
      <ul className="space-y-0.5 pb-2">
        {rest.map(({ t }, i) => (
          <Fragment key={t.id}>
            {i === firstOther && <li className="mt-2 mb-1 text-xs text-mute">Also in this time slot</li>}
            <TalkDetails talk={t} where={where} action={talkAction(saved, s, t)} />
          </Fragment>
        ))}
      </ul>
      {hidden > 0 && (
        <div className="space-y-2 pb-1 text-center">
          <p className="text-xs text-mute">
            Showing {limit} of {all.length} sessions in this time slot.
          </p>
          <button type="button" onClick={() => setLimit(limit + TALK_LIMIT)} className={`${btnSecondary} w-full text-sm`}>
            Show {Math.min(TALK_LIMIT, hidden)} more sessions
          </button>
        </div>
      )}
    </details>
  );
}

export function SessionTalks({ session: s, where, saved }: { session: PlannedSession; where: string; saved: SavedSchedule }) {
  return (
    <>
      {s.matches.length > 0 && (
        <ul className="mt-3 space-y-0.5 border-t border-default-subtle pt-2">
          {s.matches.slice(0, SHOWN_ON_CARD).map((t) => (
            <TalkDetails key={t.id} talk={t} where={where} action={talkAction(saved, s, t)} />
          ))}
        </ul>
      )}
      {/* Closed by default, capped at TALK_LIMIT */}
      <MoreTalks session={s} where={where} saved={saved} />
    </>
  );
}
