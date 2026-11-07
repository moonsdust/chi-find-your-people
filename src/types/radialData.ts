// Each track holds sessions and rooms 
import type { ProgrammeData } from "./programmeData";

// Interface for Track's location
export interface TrackLocation {
  room: string;
  sessions: number;
}

/**
 * A track is drawn as one flower.
 * - Flower size (area) = total sessions across its locations.
 * - Each filament / tip on the flower = one location.
 */
export interface Track {
  name: string;
  locations: TrackLocation[];
}

export function toRadialTracks(programme: ProgrammeData): Track[] {
  // Format the programme data that's passed in. 
  // Stores into TrackLocation and Track for now.

  let tracks = new Map<number, Track>();

  // Get track info 
  for (let track of programme.tracks) {
    tracks.set(track.id, {
      name: track.name ?? `Track ${track.id}`,
      locations: [],
    });
  }

  // Get track location info 
  let rooms = new Map(programme.rooms.map((room) => [room.id, room.name]));
  let contentById = new Map(programme.contents.map((content) => [content.id, content]));

  for (let session of programme.sessions) {
    for (let contentId of session.contentIds) {
      let content = contentById.get(contentId);
      if (!content) continue;

      let track = tracks.get(content.trackId);
      if (!track) continue;

      let room = rooms.get(session.roomId) ?? `Room ${session.roomId}`;
      let location = track.locations.find((item) => item.room === room);

      if (location) {
        location.sessions += 1;
      } else {
        track.locations.push({ room, sessions: 1 });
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
