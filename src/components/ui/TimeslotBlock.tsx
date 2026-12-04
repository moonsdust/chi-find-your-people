// Columns follow the panel width (container query), so on narrow screens the details sit above
import type { ReactNode } from "react";
import { tagSmall } from "./styles";

const info = `${tagSmall} bg-paper-dim text-fg`;

export interface TimeslotBlockProps {
  // e.g. "Mon, Apr 13". Leave out when a day heading already says it.
  date?: string;
  time?: string;
  room: string;
  // Highlights this room's flower label while the time slot is in view
  roomId?: number;
  title: string;
  // e.g. an "Add" button
  action?: ReactNode;
  children?: ReactNode;
  // "soft" draws a lighter divider, for lists with strong day headings
  divider?: "strong" | "soft";
  className?: string;
}

export function TimeslotBlock({ date, time, room, roomId, title, action, children, divider = "strong", className = "" }: TimeslotBlockProps) {
  const line = divider === "soft" ? "border-default-subtle" : "border-default-medium";
  return (
    <li data-room={roomId} className={`@container border-t ${line} pt-5 first:border-t-0 first:pt-0 ${className}`}>
      <div className="grid gap-x-6 gap-y-3 @lg:grid-cols-[10.5rem_minmax(0,1fr)]">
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
