// Interfaces based off the programme data
// Based off of https://chidigitalexperience.org/data/schema/v1.json
// and 2026 conference data

export type ID = number;

export interface ProgrammeData {
  schemeVersion: number;
  cc_licence: string;
  conference: Conference;
  publicationInfo: PublicationInfo;
  sponsors: Sponsor[];
  sponsorLevels: SponsorLevel[];
  floors: Floor[];
  rooms: Room[];
  tracks: Track[];
  contentTypes: ContentType[];
  timeSlots: TimeSlot[];
  sessions: Session[];
  events: Event[];
  contents: Content[];
  people: People[];
  recognitions: Recognitions[];
}

// Conference Detail
export interface Conference {
  id: ID;
  shortName: string;
  year: number;
  /* in milliseconds */
  startDate: number;
  /* in milliseconds */
  endDate: number;
  fullName: string;
  url: string;
  location: string;
  /* time-zone offset in minutes */
  timeZoneOffset: number;
  timeZoneName: string;
  name: string;
  /* Additional info */
  logoUrl: string;
  accessibilityFaqUrl: string;
  addons: Record<string, unknown>; // For Zoom Links for example
}

// Publication Info
export interface PublicationInfo {
  isDraft: boolean;
  isProgramEnabled: boolean;
  publicationDate: string;
  publicationStatus: string;
  version: number;
}

// Sponsors & Levels
export interface Sponsor {
  id: ID;
  name: string;
  logoUrl: string;
  levelId: ID;
  url: string;
  description: string;
  order: number;
  extraPadding: number;
}

export interface SponsorLevel {
  id: ID;
  name: string;
  rank: number;
  isDefault: boolean;
}

// Floors
export interface Floor {
  id: ID;
  name: string;
  mapImageUrl: string;
  roomIds: ID[];
}

// Rooms
export interface Room {
  id: ID;
  name: string;
  setup: string;
  typeId: ID;
  capacity?: number;
  note?: string;
}

// Tracks
export interface Track {
  id: ID;
  name?: string;
  typeId?: ID;
}

// Content Types & Time Slots
export interface ContentType {
  id: ID;
  name: string;
  displayName?: string;
  color?: string;
  duration: number;
}

export interface TimeSlot {
  id: ID;
  type: string;
  /* in milliseconds */
  startDate: number;
  /* in milliseconds */
  endDate: number;
}

// Sessions
export interface Session {
  id: ID;
  name: string;
  description?: string;
  isParallelPresentation: boolean;
  typeId: ID;
  roomId: ID;
  chairIds: ID[];
  contentIds: ID[];
  source: string;
  timeSlotId: ID;
  addons?: Record<string, Addon>;
}

// Event
export interface Event {
  id: ID;
  name: string;
  description?: string;
  typeId: ID;
  roomId: ID;
  chairIds: ID[];
  contentIds: ID[];
  isParallelPresentation: boolean;
  /* in milliseconds */
  startDate: number;
  /* in milliseconds */
  endDate: number;
  presenterIds: ID[];
  source: string;
}

// Contents
export interface Content {
  id: ID;
  typeId: ID;
  title: string;
  addons?: Record<string, Addon>;
  recognitionIds: ID[];
  isBreak: boolean;
  importedId: string;
  source: string;
  trackId: ID;
  tags: string[];
  keywords: string[];
  sessionIds: ID[];
  eventIds: ID[];
  abstract?: string;
  authors: ContentAuthor[];
  award?: string;
  durationOverride?: number;
}

// People
export interface People {
  id: ID;
  firstName: string;
  lastName: string;
  middleInitial?: string;
  importedId: string;
  source: string;
  affiliations: Affiliation[];
}

export interface ContentAuthor {
  personId: ID;
  affiliations: Affiliation[];
}

export interface Affiliation {
  country: string;
  state?: string;
  city: string;
  institution: string;
  dsl?: string;
}

export interface Addon {
  name: string;
  title: string;
  type: string;
  url: string;
}

// Recognitions
export interface Recognitions {
  type: string;
  description: string;
}
