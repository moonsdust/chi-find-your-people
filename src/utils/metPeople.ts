// People you've checked off as met. Kept apart from saved people so the saved list's format
// doesn't change, and synced across tabs the same way.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ID } from "../types/programmeData";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-met-people-v1";
const EMPTY: ID[] = [];

let current: ID[] = (() => {
  const stored = loadJSON<ID[]>(STORAGE_KEY);
  return Array.isArray(stored) ? stored : EMPTY;
})();
const listeners = new Set<() => void>();

function set(next: ID[]) {
  current = next;
  saveJSON(STORAGE_KEY, next);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    current = loadJSON<ID[]>(STORAGE_KEY) ?? EMPTY;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useMetPeople(): ID[] {
  return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}

export const isMet = (met: ID[], id: ID) => met.includes(id);

// How many of `people` are met
export const metCount = (met: ID[], people: { id: ID }[]) => people.filter((p) => met.includes(p.id)).length;

// `people` is the saved list, for the "3 of 10 met" count in the toast
export function toggleMet(person: { id: ID; name: string }, people: { id: ID }[]) {
  const before = current;
  const nowMet = !isMet(before, person.id);
  const next = nowMet ? [...before, person.id] : before.filter((id) => id !== person.id);
  set(next);
  const total = people.length;
  const done = metCount(next, people);
  const undo = { label: "Undo", onClick: () => set(before) };
  if (nowMet && total > 0 && done === total) {
    toast.success(`You've met all ${total} of your people!`, { description: person.name, action: undo });
  } else {
    toast(nowMet ? `Met ${person.name}` : `Unmarked ${person.name}`, {
      description: total > 0 ? `${done} of ${total} met` : undefined,
      action: undo,
    });
  }
}
