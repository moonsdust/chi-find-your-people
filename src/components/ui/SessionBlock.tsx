// One session: details (date, time, room) on the left, the session title and its talks on the right.
// Used for every track in the sidebar and in "Plan my schedule". The columns follow the panel's
// width (container query), so on narrow screens the details sit above the session instead.
import type { ReactNode } from "react";
import { tagSmall } from "./styles";

const info = `${tagSmall} bg-paper-dim text-fg`;

export interface SessionBlockProps {
  /** e.g. "Mon, Apr 13" (leave out when a day heading already says it) */
  date?: string;
  /** e.g. "14:15–15:45" */
  time?: string;
  room: string;
  /** Room id, used to highlight that room's label on the flower while this session is in view */
  roomId?: number;
  title: string;
  /** Shown beside the title, e.g. the "Add" button */
  action?: ReactNode;
  children?: ReactNode;
  /** "soft": a lighter line between sessions, for lists that already have strong day headings */
  divider?: "strong" | "soft";
  className?: string;
}

export function SessionBlock({ date, time, room, roomId, title, action, children, divider = "strong", className = "" }: SessionBlockProps) {
  const line = divider === "soft" ? "border-ink/30" : "border-ink";
  return (
    <li data-room={roomId} className={`@container border-t ${line} pt-5 first:border-t-0 first:pt-0 ${className}`}>
      <div className="grid gap-x-6 gap-y-3 @lg:grid-cols-[10.5rem_minmax(0,1fr)]">
        {/* the details, each in a box (same style as tags); time in bold */}
        <p className="flex flex-wrap items-start gap-2 @lg:flex-col">
          {date && <span className={info}>{date}</span>}
          {time && <span className={`${info} font-semibold`}>{time}</span>}
          <span className={`${info} max-w-full`}>{room}</span>
        </p>
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            <h4 className="min-w-0 flex-1 text-base font-semibold leading-snug">{title}</h4>
            {action}
          </div>
          {children}
        </div>
      </div>
    </li>
  );
}
