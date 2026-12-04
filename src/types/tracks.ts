import type { ProgrammeData } from "./programmeData";
import { lookups, roomName, trackLabel } from "../utils/programme";

export interface TrackLocation {
  roomId: number;
  room: string;
  timeslots: number;
}

// Tracks aren't drawn on the map; search uses them to open the track details panel
export interface Track {
  id: number;
  name: string;
  locations: TrackLocation[];
}

export function buildTracks(programme: ProgrammeData): Track[] {

  let tracks = new Map<number, Track>();

  for (let track of programme.tracks) {
    tracks.set(track.id, {
      id: track.id,
      name: trackLabel(track.name, track.id),
      locations: [],
    });
  }

  let L = lookups(programme);
  let contentById = L.contents;

  for (let timeslot of programme.sessions) {
    for (let contentId of timeslot.contentIds) {
      let content = contentById.get(contentId);
      if (!content) continue;

      let track = tracks.get(content.trackId);
      if (!track) continue;

      let room = roomName(L, timeslot.roomId);
      let location = track.locations.find((item) => item.room === room);

      if (location) {
        location.timeslots += 1;
      } else {
        track.locations.push({ roomId: timeslot.roomId, room, timeslots: 1 });
      }
    }
  }

  let result: Track[] = [];
  // Drop tracks with no rooms
  for (let track of tracks.values()) {
    if (track.locations.length > 0) {
      result.push(track);
    }
  }
  return result;
}
