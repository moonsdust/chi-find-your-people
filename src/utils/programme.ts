import type { Content, ContentType, ID, People, ProgrammeData, Session, TimeSlot } from "../types/programmeData";

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const peopleCount = (n: number) => (n === 1 ? "1 person" : `${n.toLocaleString("en-US")} people`);

// e.g. "CHI 2026 Papers" to "Papers". Feed track names include the year, which would be
// wrong while last year's data shows under the "CHI 2027" title.
export const trackLabel = (name: string | undefined, id: ID) => (name ?? `Track ${id}`).replace(/^CHI\s*\d{4}\s+/i, "");

export const personName = (p: People) => [p.firstName, p.middleInitial, p.lastName].filter(Boolean).join(" ");

export interface Lookups {
  contents: Map<ID, Content>;
  timeslots: Map<ID, Session>;
  slots: Map<ID, TimeSlot>;
  types: Map<ID, ContentType>;
  people: Map<ID, People>;
  roomNames: Map<ID, string>;
  // Only when the programme lists floors
  floorOf: Map<ID, string>;
  // Content id to the names of its time slots
  timeslotNames: Map<ID, string>;
}

const cache = new WeakMap<ProgrammeData, Lookups>();

// Lookup tables, built once per programme revision
export function lookups(programme: ProgrammeData): Lookups {
  const hit = cache.get(programme);
  if (hit) return hit;
  const floorOf = new Map<ID, string>();
  for (const f of programme.floors ?? []) for (const r of f.roomIds) floorOf.set(r, f.name);
  const timeslotNames = new Map<ID, string>();
  for (const s of programme.sessions) {
    for (const id of s.contentIds) timeslotNames.set(id, `${timeslotNames.get(id) ?? ""} ${s.name}`.trim());
  }
  const built: Lookups = {
    contents: new Map(programme.contents.map((c) => [c.id, c])),
    timeslots: new Map(programme.sessions.map((s) => [s.id, s])),
    slots: new Map(programme.timeSlots.map((t) => [t.id, t])),
    types: new Map(programme.contentTypes.map((t) => [t.id, t])),
    people: new Map(programme.people.map((p) => [p.id, p])),
    roomNames: new Map(programme.rooms.map((r) => [r.id, r.name])),
    floorOf,
    timeslotNames,
  };
  cache.set(programme, built);
  return built;
}

// Falls back to "Room 12" when the programme has no name
export const roomName = (L: Lookups, roomId: ID) => L.roomNames.get(roomId) ?? `Room ${roomId}`;

export const typeName = (L: Lookups, typeId: ID, fallback = "Session") => {
  const t = L.types.get(typeId);
  return t?.displayName ?? t?.name ?? fallback;
};

export const authorNames = (L: Lookups, c: Content) =>
  c.authors
    .map(({ personId }) => L.people.get(personId))
    .filter((p) => p !== undefined)
    .map(personName);
