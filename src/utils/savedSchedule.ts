// The talks and sessions someone has added to their schedule.
// Kept in localStorage so the list is still there next time, and shared with every
// component through useSavedSchedule(). Adding or removing shows a toast with Undo.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-schedule-v1";

export interface SavedTalk {
  talkId: ID;
  /** The session the talk was added from (a talk can be presented in more than one) */
  sessionId: ID;
}

export interface SavedSchedule {
  /** Whole sessions */
  sessions: ID[];
  /** Single talks */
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
  // keep other open tabs in step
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

/** Number of items in the list (a whole session counts once) */
export const savedCount = (saved: SavedSchedule) => saved.sessions.length + saved.talks.length;

/** Toast after a change, with Undo putting the list back how it was. */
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
    // the whole session now covers any single talks saved from it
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

/** Add several sessions at once (e.g. a whole planned schedule), with one toast. */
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
    description: toAdd.length === 1 ? "1 session" : `${toAdd.length} sessions`,
    action: { label: "Undo", onClick: () => set(before) },
  });
}
