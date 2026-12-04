// Search for the results page. Indexes are built once per programme and cached.
import type { ID, ProgrammeData } from "../types/programmeData";
import type { Track } from "../types/tracks";
import { getContentTypeColor } from "./contentTypeColor";
import { FuzzyIndex } from "./fuzzy";
import { authorNames, lookups, personName, roomName, typeName } from "./programme";
import { affiliationOf } from "./people";
import { formatShortDay, formatTimeRange } from "./trackDetails";

export interface TrackResult {
  trackIndex: number;
  name: string;
  timeslots: number;
}

export interface RoomResult {
  trackIndex: number;
  // Index of the room on that track's flower
  roomIndex: number;
  room: string;
  trackName: string;
}

export interface SessionResult {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
  // First time slot it's in, for the Add button
  timeslotId?: ID;
  // e.g. "Mon, Apr 13, 11:15–12:45, Room 118 (P1), Time slot name"
  where?: string;
}

export interface PersonResult {
  id: ID;
  name: string;
  affiliation: string;
  // In programme order
  sessionIds: ID[];
}

export interface SearchResults {
  people: PersonResult[];
  tracks: TrackResult[];
  rooms: RoomResult[];
  sessions: SessionResult[];
}

interface Indexes {
  people: PersonResult[];
  peopleIndex: FuzzyIndex;
  tracks: Track[];
  trackIndex: FuzzyIndex;
  rooms: RoomResult[];
  roomIndex: FuzzyIndex;
  sessions: SessionResult[];
  sessionIndex: FuzzyIndex;
}

const cache = new WeakMap<ProgrammeData, Indexes>();

function build(programme: ProgrammeData, tracks: Track[]): Indexes {
  const hit = cache.get(programme);
  if (hit && hit.tracks === tracks) return hit;
  const L = lookups(programme);

  const rooms: RoomResult[] = tracks.flatMap((t, trackIndex) =>
    t.locations.map((l, roomIndex) => ({ trackIndex, roomIndex, room: l.room, trackName: t.name })),
  );

  const contents = programme.contents.filter((c) => !c.isBreak);
  const sessions: SessionResult[] = contents.map((c) => {
    const timeslot = c.sessionIds.map((id) => L.timeslots.get(id)).find(Boolean);
    const slot = timeslot && L.slots.get(timeslot.timeSlotId);
    let where: string | undefined;
    if (timeslot && slot) {
      const floor = L.floorOf.get(timeslot.roomId);
      where = `${formatShortDay(programme, slot.startDate)}, ${formatTimeRange(programme, slot.startDate, slot.endDate)}, ${roomName(L, timeslot.roomId)}${floor ? ` (${floor})` : ""}, ${timeslot.name}`;
    }
    const type = L.types.get(c.typeId);
    return {
      id: c.id,
      title: c.title,
      typeName: typeName(L, c.typeId),
      color: getContentTypeColor(c.typeId, type?.color),
      authors: authorNames(L, c),
      abstract: c.abstract,
      timeslotId: timeslot?.id,
      where,
    };
  });

  // Each presenter once, with the affiliation from their first session
  const byPerson = new Map<ID, PersonResult>();
  for (const c of contents) {
    for (const a of c.authors) {
      const p = L.people.get(a.personId);
      if (!p) continue;
      const known = byPerson.get(p.id);
      if (known) {
        if (!known.sessionIds.includes(c.id)) known.sessionIds.push(c.id);
      } else {
        byPerson.set(p.id, { id: p.id, name: personName(p), affiliation: affiliationOf(a, p), sessionIds: [c.id] });
      }
    }
  }
  const people = [...byPerson.values()];

  const built: Indexes = {
    people,
    peopleIndex: new FuzzyIndex(
      people.map((p) => [
        { text: p.name, weight: 3 },
        { text: p.affiliation, weight: 1.5 },
      ]),
    ),
    tracks,
    trackIndex: new FuzzyIndex(tracks.map((t) => [{ text: t.name, weight: 3 }])),
    rooms,
    roomIndex: new FuzzyIndex(rooms.map((r) => [{ text: r.room, weight: 3 }])),
    sessions,
    sessionIndex: new FuzzyIndex(
      contents.map((c, i) => [
        { text: c.title, weight: 3 },
        { text: sessions[i].authors.join(" "), weight: 2.5 },
        { text: L.timeslotNames.get(c.id) ?? "", weight: 2 },
        { text: [...(c.keywords ?? []), ...(c.tags ?? [])].join(" "), weight: 2 },
        { text: sessions[i].typeName, weight: 1 },
        { text: c.abstract ?? "", weight: 0.5 },
      ]),
    ),
  };
  cache.set(programme, built);
  return built;
}

// Best first. An empty query returns nothing.
export function searchProgramme(programme: ProgrammeData, tracks: Track[], query: string): SearchResults {
  if (!query.trim()) return { people: [], tracks: [], rooms: [], sessions: [] };
  const ix = build(programme, tracks);
  const ranked = <T,>(index: FuzzyIndex, items: T[], label: (t: T) => string) =>
    [...index.search(query)]
      .sort((a, b) => b[1] - a[1] || label(items[a[0]]).localeCompare(label(items[b[0]])))
      .map(([doc]) => items[doc]);
  return {
    people: ranked(ix.peopleIndex, ix.people, (p) => p.name),
    tracks: ranked(ix.trackIndex, tracks, (t) => t.name).map((t) => ({
      trackIndex: tracks.indexOf(t),
      name: t.name,
      timeslots: t.locations.reduce((n, l) => n + l.timeslots, 0),
    })),
    rooms: ranked(ix.roomIndex, ix.rooms, (r) => r.room),
    sessions: ranked(ix.sessionIndex, ix.sessions, (t) => t.title),
  };
}
