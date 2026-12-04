// Saved people work like the saved schedule, with an Undo toast and sync across tabs
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import type { PersonMatch, PersonSession } from "./people";
import { loadJSON, removeJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-people-v2";
// v1 called sessions talks, and each one's time slot its session
const V1_KEY = "chi-saved-people-v1";
type V1Person = Omit<SavedPerson, "sessions"> & { talks: (Omit<PersonSession, "timeslot"> & { session?: string })[] };

// Stored as matched, so the list survives changed quiz answers
export type SavedPerson = Omit<PersonMatch, "score">;

const EMPTY: SavedPerson[] = [];

function fromV1(): SavedPerson[] | null {
  const old = loadJSON<V1Person[]>(V1_KEY);
  if (!Array.isArray(old)) return null;
  const moved = old.map(({ talks, ...p }) => ({
    ...p,
    sessions: (talks ?? []).map(({ session, ...t }) => ({ ...t, timeslot: session })),
  }));
  saveJSON(STORAGE_KEY, moved);
  removeJSON(V1_KEY);
  return moved;
}

let current: SavedPerson[] = (() => {
  const stored = loadJSON<SavedPerson[]>(STORAGE_KEY) ?? fromV1();
  return Array.isArray(stored) ? stored : EMPTY;
})();
const listeners = new Set<() => void>();

function set(next: SavedPerson[]) {
  current = next;
  saveJSON(STORAGE_KEY, next);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    current = loadJSON<SavedPerson[]>(STORAGE_KEY) ?? EMPTY;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSavedPeople(): SavedPerson[] {
  return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}

export const isPersonSaved = (list: SavedPerson[], id: ID) => list.some((p) => p.id === id);

export function togglePerson(person: PersonMatch | SavedPerson) {
  const before = current;
  const added = !isPersonSaved(before, person.id);
  if (added) {
    // The score only means something within one set of results
    const { id, name, affiliation, reasons, sessions } = person;
    set([...before, { id, name, affiliation, reasons, sessions }]);
  } else {
    set(before.filter((p) => p.id !== person.id));
  }
  const undo = { label: "Undo", onClick: () => set(before) };
  toast(added ? "Added to your people" : "Removed from your people", {
    description: person.name,
    ...(added && showCards ? { cancel: undo, action: { label: "See cards", onClick: showCards } } : { action: undo }),
  });
}

// Set by App, since only it can switch the map to "My people"
let showCards: (() => void) | null = null;
export function setShowCards(fn: (() => void) | null) {
  showCards = fn;
}
