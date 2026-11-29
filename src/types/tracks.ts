// Each track holds sessions and rooms 
import type { ProgrammeData } from "./programmeData";
import { lookups, roomName, trackLabel } from "../utils/programme";

// Interface for Track's location
export interface TrackLocation {
  roomId: number;
  room: string;
  sessions: number;
}

/**
 * A track and the rooms its sessions are in. Tracks aren't drawn on the map;
 * search uses them to open the track details panel.
 */
export interface Track {
  id: number;
  name: string;
  locations: TrackLocation[];
}

export function buildTracks(programme: ProgrammeData): Track[] {
  // Format the programme data that's passed in. 
  // Stores into TrackLocation and Track for now.

  let tracks = new Map<number, Track>();

  // Get track info 
  for (let track of programme.tracks) {
    tracks.set(track.id, {
      id: track.id,
      name: trackLabel(track.name, track.id),
      locations: [],
    });
  }

  // Get track location info 
  let L = lookups(programme);
  let contentById = L.contents;

  for (let session of programme.sessions) {
    for (let contentId of session.contentIds) {
      let content = contentById.get(contentId);
      if (!content) continue;

      let track = tracks.get(content.trackId);
      if (!track) continue;

      let room = roomName(L, session.roomId);
      let location = track.locations.find((item) => item.room === room);

      if (location) {
        location.sessions += 1;
      } else {
        track.locations.push({ roomId: session.roomId, room, sessions: 1 });
      }
    }
  }

  let result: Track[] = [];
  // Only keep tracks with at least 1 location (so tracks that are not empty)
  for (let track of tracks.values()) {
    if (track.locations.length > 0) {
      result.push(track);
    }
  }
  return result;
}
