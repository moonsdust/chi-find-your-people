// Shared helpers for reading the programme data.
import type { Content, ContentType, ID, People, ProgrammeData, Session, TimeSlot } from "../types/programmeData";

/** "1 talk", "3 talks" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "1 person", "3 people" */
export const peopleCount = (n: number) => (n === 1 ? "1 person" : `${n.toLocaleString("en-US")} people`);

/** "CHI 2026 Papers" -> "Papers". Track names in the feed include the year, which would be wrong
    while the app shows last year's data under its "CHI 2027" title. */
export const trackLabel = (name: string | undefined, id: ID) => (name ?? `Track ${id}`).replace(/^CHI\s*\d{4}\s+/i, "");

/** "Ana B. Smith" */
export const personName = (p: People) => [p.firstName, p.middleInitial, p.lastName].filter(Boolean).join(" ");

export interface Lookups {
  contents: Map<ID, Content>;
  sessions: Map<ID, Session>;
  slots: Map<ID, TimeSlot>;
  types: Map<ID, ContentType>;
  people: Map<ID, People>;
  /** room id -> room name */
  roomNames: Map<ID, string>;
  /** room id -> floor name, when the programme lists floors */
  floorOf: Map<ID, string>;
  /** content id -> the names of the sessions it's presented in */
  sessionNames: Map<ID, string>;
}

const cache = new WeakMap<ProgrammeData, Lookups>();

/** id -> item tables for one programme. Built once per programme revision and reused everywhere. */
export function lookups(programme: ProgrammeData): Lookups {
  const hit = cache.get(programme);
  if (hit) return hit;
  const floorOf = new Map<ID, string>();
  for (const f of programme.floors ?? []) for (const r of f.roomIds) floorOf.set(r, f.name);
  const sessionNames = new Map<ID, string>();
  for (const s of programme.sessions) {
    for (const id of s.contentIds) sessionNames.set(id, `${sessionNames.get(id) ?? ""} ${s.name}`.trim());
  }
  const built: Lookups = {
    contents: new Map(programme.contents.map((c) => [c.id, c])),
    sessions: new Map(programme.sessions.map((s) => [s.id, s])),
    slots: new Map(programme.timeSlots.map((t) => [t.id, t])),
    types: new Map(programme.contentTypes.map((t) => [t.id, t])),
    people: new Map(programme.people.map((p) => [p.id, p])),
    roomNames: new Map(programme.rooms.map((r) => [r.id, r.name])),
    floorOf,
    sessionNames,
  };
  cache.set(programme, built);
  return built;
}

/** Room name, or "Room 12" if the programme doesn't name it. */
export const roomName = (L: Lookups, roomId: ID) => L.roomNames.get(roomId) ?? `Room ${roomId}`;

/** Display name of a talk type, e.g. "Papers". */
export const typeName = (L: Lookups, typeId: ID, fallback = "Talk") => {
  const t = L.types.get(typeId);
  return t?.displayName ?? t?.name ?? fallback;
};

/** Author names of a talk, in order. */
export const authorNames = (L: Lookups, c: Content) =>
  c.authors
    .map(({ personId }) => L.people.get(personId))
    .filter((p) => p !== undefined)
    .map(personName);
