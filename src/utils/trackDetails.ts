// Gathers everything the sidebar shows for one track (flower):
// its sessions, in time order, with the papers / talks inside each one.
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, roomName, trackLabel } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";

export interface DetailContent {
  id: ID;
  title: string;
  abstract?: string;
  typeId: ID;
  typeName: string;
  color: string;
  authors: string[];
  award?: string;
}

export interface DetailSession {
  id: ID;
  name: string;
  roomId: ID;
  room: string;
  description?: string;
  /* in milliseconds */
  startDate?: number;
  /* in milliseconds */
  endDate?: number;
  contents: DetailContent[];
}

export interface TrackDetails {
  id: ID;
  name: string;
  sessions: DetailSession[];
  contentCount: number;
}

export function getTrackDetails(programme: ProgrammeData, trackId: ID): TrackDetails | null {
  const track = programme.tracks.find((t) => t.id === trackId);
  if (!track) return null;

  // Lookup tables so we don't search the arrays over and over
  const L = lookups(programme);
  const { slots, types, contents } = L;

  const sessions: DetailSession[] = [];
  const seen = new Set<ID>();

  for (const session of programme.sessions) {
    const items: DetailContent[] = [];

    for (const contentId of session.contentIds) {
      const content = contents.get(contentId);
      if (!content || content.trackId !== trackId || content.isBreak) continue;

      const type = types.get(content.typeId);
      const authors = authorNames(L, content);

      seen.add(content.id);
      items.push({
        id: content.id,
        title: content.title,
        abstract: content.abstract,
        typeId: content.typeId,
        typeName: type?.displayName ?? type?.name ?? "Content",
        color: getContentTypeColor(content.typeId, type?.color),
        authors,
        award: awardLabel(content.award),
      });
    }

    if (items.length === 0) continue;

    const slot = slots.get(session.timeSlotId);
    sessions.push({
      id: session.id,
      name: session.name,
      roomId: session.roomId,
      room: roomName(L, session.roomId),
      description: session.description,
      startDate: slot?.startDate,
      endDate: slot?.endDate,
      contents: items,
    });
  }

  // Earliest first; sessions without a time slot go last
  sessions.sort(
    (a, b) =>
      (a.startDate ?? Infinity) - (b.startDate ?? Infinity) || a.name.localeCompare(b.name),
  );

  return {
    id: track.id,
    name: trackLabel(track.name, track.id),
    sessions,
    contentCount: seen.size,
  };
}

/** The programme's timestamps already hold the conference's local clock time
    (e.g. the CHI 2026 opening plenary is stored as 08:30 "UTC" and is at 08:30 in
    Barcelona), so they are shown exactly as stored: read as UTC, no conversion. */
function conferenceZone(_programme: ProgrammeData): { timeZone: string; shift: number } {
  return { timeZone: "UTC", shift: 0 };
}

/** Format a timestamp (ms) in the conference's local time. */
export function formatInConferenceTz(
  programme: ProgrammeData,
  ms: number,
  opts: Intl.DateTimeFormatOptions,
  locale?: string,
): string {
  const { timeZone, shift } = conferenceZone(programme);
  // 24-hour clock, as in the data and the official programme (13:15, not 1:15 PM)
  const clock: Intl.DateTimeFormatOptions = opts.hour ? { hourCycle: "h23" } : {};
  return new Intl.DateTimeFormat(locale, { ...opts, ...clock, timeZone }).format(ms + shift);
}

/** "Mon, Apr 13" */
export function formatShortDay(programme: ProgrammeData, ms: number): string {
  return formatInConferenceTz(programme, ms, { weekday: "short", day: "numeric", month: "short" });
}

/** "11:15–12:45" */
export function formatTimeRange(programme: ProgrammeData, start: number, end?: number): string {
  const clock = (ms: number) => formatInConferenceTz(programme, ms, { hour: "2-digit", minute: "2-digit" });
  return end == null ? clock(start) : `${clock(start)}–${clock(end)}`;
}

/** Award codes in the data, shown as readable names. */
const AWARDS: Record<string, string> = {
  HONORABLE_MENTION: "Honourable Mention",
  BEST_PAPER: "Best Paper",
};

/** "HONORABLE_MENTION" -> "Honourable Mention". Unknown codes: "SOME_AWARD" -> "Some Award". */
export function awardLabel(code?: string): string | undefined {
  if (!code) return undefined;
  return (
    AWARDS[code] ??
    code
      .toLowerCase()
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
  );
}
