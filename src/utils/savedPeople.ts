// Saved people. Works like the saved schedule: a toast with Undo, synced across tabs.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import type { PersonMatch } from "./people";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-people-v1";

// Stored as matched, so the list survives changed quiz answers
export type SavedPerson = Omit<PersonMatch, "score">;

const EMPTY: SavedPerson[] = [];

let current: SavedPerson[] = (() => {
  const stored = loadJSON<SavedPerson[]>(STORAGE_KEY);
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
    const { id, name, affiliation, reasons, talks } = person;
    set([...before, { id, name, affiliation, reasons, talks }]);
  } else {
    set(before.filter((p) => p.id !== person.id));
  }
  toast(added ? "Added to your people" : "Removed from your people", {
    description: person.name,
    action: { label: "Undo", onClick: () => set(before) },
  });
}
