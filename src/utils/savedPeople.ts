// The people someone has added from "Find people like me", stored in localStorage.
// Works like the saved schedule: one shared list, a toast with Undo after each change,
// and synced across open tabs.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import type { PersonMatch } from "./people";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-saved-people-v1";

/** A saved person, as they were matched (so the list shows even if the quiz answers change) */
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

/** Add or remove a person, with a toast that can undo it */
export function togglePerson(person: PersonMatch | SavedPerson) {
  const before = current;
  const added = !isPersonSaved(before, person.id);
  if (added) {
    // drop the match score (only meaningful within one set of results)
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
