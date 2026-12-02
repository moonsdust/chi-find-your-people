// Saved talks and sessions in localStorage, shared through useSavedSchedule()
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-schedule-v1";

export interface SavedTalk {
  talkId: ID;
  // Session it was added from, since a talk can be in more than one
  sessionId: ID;
}

export interface SavedSchedule {
  sessions: ID[];
  talks: SavedTalk[];
}

const EMPTY: SavedSchedule = { sessions: [], talks: [] };

let current: SavedSchedule = (() => {
  const stored = loadJSON<SavedSchedule>(STORAGE_KEY);
  return stored && Array.isArray(stored.sessions) && Array.isArray(stored.talks) ? stored : EMPTY;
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

export const isSessionSaved = (saved: SavedSchedule, sessionId: ID) => saved.sessions.includes(sessionId);
export const isTalkSaved = (saved: SavedSchedule, talkId: ID, sessionId: ID) =>
  saved.talks.some((t) => t.talkId === talkId && t.sessionId === sessionId);

// A whole session counts once
export const savedCount = (saved: SavedSchedule) => saved.sessions.length + saved.talks.length;

function notify(added: boolean, name: string, before: SavedSchedule) {
  toast(added ? "Added to your schedule" : "Removed from your schedule", {
    description: name,
    action: { label: "Undo", onClick: () => set(before) },
  });
}

export function toggleSession(sessionId: ID, name: string) {
  const before = current;
  const added = !before.sessions.includes(sessionId);
  set({
    sessions: added ? [...before.sessions, sessionId] : before.sessions.filter((id) => id !== sessionId),
    // The whole session now covers any single talks saved from it
    talks: added ? before.talks.filter((t) => t.sessionId !== sessionId) : before.talks,
  });
  notify(added, name, before);
}

export function toggleTalk(talkId: ID, sessionId: ID, title: string) {
  const before = current;
  const added = !isTalkSaved(before, talkId, sessionId);
  set({
    sessions: before.sessions,
    talks: added
      ? [...before.talks, { talkId, sessionId }]
      : before.talks.filter((t) => !(t.talkId === talkId && t.sessionId === sessionId)),
  });
  notify(added, title, before);
}

// e.g. a whole planned schedule, with one toast
export function addSessions(sessionIds: ID[]) {
  const before = current;
  const toAdd = sessionIds.filter((id) => !before.sessions.includes(id));
  if (toAdd.length === 0) {
    toast("Already in your schedule");
    return;
  }
  set({
    sessions: [...before.sessions, ...toAdd],
    talks: before.talks.filter((t) => !toAdd.includes(t.sessionId)),
  });
  toast("Added to your schedule", {
    description: toAdd.length === 1 ? "1 time slot" : `${toAdd.length} time slots`,
    action: { label: "Undo", onClick: () => set(before) },
  });
}
