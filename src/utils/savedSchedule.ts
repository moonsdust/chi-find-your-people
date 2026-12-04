// Saved sessions and time slots in localStorage, shared through useSavedSchedule()
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import { loadJSON, removeJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-schedule-v2";
// v1 called sessions talks and time slots sessions
const V1_KEY = "chi-saved-schedule-v1";
interface V1Schedule {
  sessions: ID[];
  talks: { talkId: ID; sessionId: ID }[];
}

export interface SavedSession {
  sessionId: ID;
  // Time slot it was added from, since a session can be in more than one
  timeslotId: ID;
}

export interface SavedSchedule {
  timeslots: ID[];
  sessions: SavedSession[];
}

const EMPTY: SavedSchedule = { timeslots: [], sessions: [] };

function fromV1(): SavedSchedule | null {
  const old = loadJSON<V1Schedule>(V1_KEY);
  if (!old || !Array.isArray(old.sessions) || !Array.isArray(old.talks)) return null;
  const moved = { timeslots: old.sessions, sessions: old.talks.map((t) => ({ sessionId: t.talkId, timeslotId: t.sessionId })) };
  saveJSON(STORAGE_KEY, moved);
  removeJSON(V1_KEY);
  return moved;
}

let current: SavedSchedule = (() => {
  const stored = loadJSON<SavedSchedule>(STORAGE_KEY) ?? fromV1();
  return stored && Array.isArray(stored.timeslots) && Array.isArray(stored.sessions) ? stored : EMPTY;
})();
const listeners = new Set<() => void>();

function set(next: SavedSchedule) {
  current = next;
  saveJSON(STORAGE_KEY, next);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Keep other open tabs in step
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    current = loadJSON<SavedSchedule>(STORAGE_KEY) ?? EMPTY;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSavedSchedule(): SavedSchedule {
  return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}

export const isTimeslotSaved = (saved: SavedSchedule, timeslotId: ID) => saved.timeslots.includes(timeslotId);
export const isSessionSaved = (saved: SavedSchedule, sessionId: ID, timeslotId: ID) =>
  saved.sessions.some((t) => t.sessionId === sessionId && t.timeslotId === timeslotId);

// A whole time slot counts once
export const savedCount = (saved: SavedSchedule) => saved.timeslots.length + saved.sessions.length;

function notify(added: boolean, name: string, before: SavedSchedule) {
  toast(added ? "Added to your schedule" : "Removed from your schedule", {
    description: name,
    action: { label: "Undo", onClick: () => set(before) },
  });
}

export function toggleTimeslot(timeslotId: ID, name: string) {
  const before = current;
  const added = !before.timeslots.includes(timeslotId);
  set({
    timeslots: added ? [...before.timeslots, timeslotId] : before.timeslots.filter((id) => id !== timeslotId),
    // The whole time slot now covers any single sessions saved from it
    sessions: added ? before.sessions.filter((t) => t.timeslotId !== timeslotId) : before.sessions,
  });
  notify(added, name, before);
}

export function toggleSession(sessionId: ID, timeslotId: ID, title: string) {
  const before = current;
  const added = !isSessionSaved(before, sessionId, timeslotId);
  set({
    timeslots: before.timeslots,
    sessions: added
      ? [...before.sessions, { sessionId, timeslotId }]
      : before.sessions.filter((t) => !(t.sessionId === sessionId && t.timeslotId === timeslotId)),
  });
  notify(added, title, before);
}

// e.g. a whole planned schedule, with one toast
export function addTimeslots(timeslotIds: ID[]) {
  const before = current;
  const toAdd = timeslotIds.filter((id) => !before.timeslots.includes(id));
  if (toAdd.length === 0) {
    toast("Already in your schedule");
    return;
  }
  set({
    timeslots: [...before.timeslots, ...toAdd],
    sessions: before.sessions.filter((t) => !toAdd.includes(t.timeslotId)),
  });
  toast("Added to your schedule", {
    description: toAdd.length === 1 ? "1 time slot" : `${toAdd.length} time slots`,
    action: { label: "Undo", onClick: () => set(before) },
  });
}
