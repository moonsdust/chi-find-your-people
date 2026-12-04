// Time slots of one track in time order, with their sessions, for the sidebar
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

export interface DetailTimeslot {
  id: ID;
  name: string;
  roomId: ID;
  room: string;
  description?: string;
  // ms
  startDate?: number;
  // ms
  endDate?: number;
  contents: DetailContent[];
}

export interface TrackDetails {
  id: ID;
  name: string;
  timeslots: DetailTimeslot[];
  contentCount: number;
}

export function getTrackDetails(programme: ProgrammeData, trackId: ID): TrackDetails | null {
  const track = programme.tracks.find((t) => t.id === trackId);
  if (!track) return null;

  const L = lookups(programme);
  const { slots, types, contents } = L;

  const timeslots: DetailTimeslot[] = [];
  const seen = new Set<ID>();

  for (const timeslot of programme.sessions) {
    const items: DetailContent[] = [];

    for (const contentId of timeslot.contentIds) {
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

    const slot = slots.get(timeslot.timeSlotId);
    timeslots.push({
      id: timeslot.id,
      name: timeslot.name,
      roomId: timeslot.roomId,
      room: roomName(L, timeslot.roomId),
      description: timeslot.description,
      startDate: slot?.startDate,
      endDate: slot?.endDate,
      contents: items,
    });
  }

  // Time slots with no start time go last
  timeslots.sort(
    (a, b) =>
      (a.startDate ?? Infinity) - (b.startDate ?? Infinity) || a.name.localeCompare(b.name),
  );

  return {
    id: track.id,
    name: trackLabel(track.name, track.id),
    timeslots,
    contentCount: seen.size,
  };
}

// Timestamps already hold the local conference time (e.g. a 08:30 plenary in Barcelona is
// stored as 08:30 "UTC"), so they're read as UTC with no conversion.
function conferenceZone(_programme: ProgrammeData): { timeZone: string; shift: number } {
  return { timeZone: "UTC", shift: 0 };
}

export function formatInConferenceTz(
  programme: ProgrammeData,
  ms: number,
  opts: Intl.DateTimeFormatOptions,
  locale?: string,
): string {
  const { timeZone, shift } = conferenceZone(programme);
  // 24 hour clock, as in the official programme
  const clock: Intl.DateTimeFormatOptions = opts.hour ? { hourCycle: "h23" } : {};
  return new Intl.DateTimeFormat(locale, { ...opts, ...clock, timeZone }).format(ms + shift);
}

// e.g. "Mon, Apr 13"
export function formatShortDay(programme: ProgrammeData, ms: number): string {
  return formatInConferenceTz(programme, ms, { weekday: "short", day: "numeric", month: "short" });
}

// e.g. "11:15–12:45"
export function formatTimeRange(programme: ProgrammeData, start: number, end?: number): string {
  const clock = (ms: number) => formatInConferenceTz(programme, ms, { hour: "2-digit", minute: "2-digit" });
  return end == null ? clock(start) : `${clock(start)}–${clock(end)}`;
}

const AWARDS: Record<string, string> = {
  HONORABLE_MENTION: "Honourable Mention",
  BEST_PAPER: "Best Paper",
};

// e.g. "HONORABLE_MENTION" to "Honourable Mention"; unknown codes are title cased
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
