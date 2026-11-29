// Full search for the search results page: tracks, rooms and talks matching a query.
// The indexes are built once per programme and cached.
import type { ID, ProgrammeData } from "../types/programmeData";
import type { Track } from "../types/tracks";
import { getContentTypeColor } from "./contentTypeColor";
import { FuzzyIndex } from "./fuzzy";
import { authorNames, lookups, roomName, typeName } from "./programme";
import { formatShortDay, formatTimeRange } from "./trackDetails";

export interface TrackResult {
  trackIndex: number;
  name: string;
  sessions: number;
}

export interface RoomResult {
  trackIndex: number;
  /** index of the room on that track's flower */
  roomIndex: number;
  room: string;
  trackName: string;
}

export interface TalkResult {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
  /** the first session it's presented in, for the Add button; undefined if it has none */
  sessionId?: ID;
  /** "Mon, Apr 13, 11:15–12:45, Room 118 (P1), Session name" */
  where?: string;
}

export interface SearchResults {
  tracks: TrackResult[];
  rooms: RoomResult[];
  talks: TalkResult[];
}

interface Indexes {
  tracks: Track[];
  trackIndex: FuzzyIndex;
  rooms: RoomResult[];
  roomIndex: FuzzyIndex;
  talks: TalkResult[];
  talkIndex: FuzzyIndex;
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
  const talks: TalkResult[] = contents.map((c) => {
    const session = c.sessionIds.map((id) => L.sessions.get(id)).find(Boolean);
    const slot = session && L.slots.get(session.timeSlotId);
    let where: string | undefined;
    if (session && slot) {
      const floor = L.floorOf.get(session.roomId);
      where = `${formatShortDay(programme, slot.startDate)}, ${formatTimeRange(programme, slot.startDate, slot.endDate)}, ${roomName(L, session.roomId)}${floor ? ` (${floor})` : ""}, ${session.name}`;
    }
    const type = L.types.get(c.typeId);
    return {
      id: c.id,
      title: c.title,
      typeName: typeName(L, c.typeId),
      color: getContentTypeColor(c.typeId, type?.color),
      authors: authorNames(L, c),
      abstract: c.abstract,
      sessionId: session?.id,
      where,
    };
  });

  const built: Indexes = {
    tracks,
    trackIndex: new FuzzyIndex(tracks.map((t) => [{ text: t.name, weight: 3 }])),
    rooms,
    roomIndex: new FuzzyIndex(rooms.map((r) => [{ text: r.room, weight: 3 }])),
    talks,
    talkIndex: new FuzzyIndex(
      contents.map((c, i) => [
        { text: c.title, weight: 3 },
        { text: talks[i].authors.join(" "), weight: 2.5 },
        { text: L.sessionNames.get(c.id) ?? "", weight: 2 },
        { text: [...(c.keywords ?? []), ...(c.tags ?? [])].join(" "), weight: 2 },
        { text: talks[i].typeName, weight: 1 },
        { text: c.abstract ?? "", weight: 0.5 },
      ]),
    ),
  };
  cache.set(programme, built);
  return built;
}

/** Best matches first. An empty query returns nothing. */
export function searchProgramme(programme: ProgrammeData, tracks: Track[], query: string): SearchResults {
  if (!query.trim()) return { tracks: [], rooms: [], talks: [] };
  const ix = build(programme, tracks);
  const ranked = <T,>(index: FuzzyIndex, items: T[], label: (t: T) => string) =>
    [...index.search(query)]
      .sort((a, b) => b[1] - a[1] || label(items[a[0]]).localeCompare(label(items[b[0]])))
      .map(([doc]) => items[doc]);
  return {
    tracks: ranked(ix.trackIndex, tracks, (t) => t.name).map((t) => ({
      trackIndex: tracks.indexOf(t),
      name: t.name,
      sessions: t.locations.reduce((n, l) => n + l.sessions, 0),
    })),
    rooms: ranked(ix.roomIndex, ix.rooms, (r) => r.room),
    talks: ranked(ix.talkIndex, ix.talks, (t) => t.title),
  };
}
