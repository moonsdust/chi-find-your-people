// Your own flower maps, drawn from the same topics as the main one:
//   "My people":   the topics your saved people are in, each flower only holding your people.
//   "My schedule": the topics of the talks you've saved, each flower holding the people presenting them
//                  (only their saved talks).
// Topics with nobody left in them are dropped, so these maps only show what's yours.
import type { ID, ProgrammeData } from "../types/programmeData";
import type { SavedPerson } from "./savedPeople";
import type { SavedSchedule } from "./savedSchedule";
import type { TopicMap, TopicPerson } from "./topicPeople";

export type MapView = "all" | "people" | "schedule";

/** Keep only some people (and, optionally, only some of their talks) in each topic */
function filterTopicMap(map: TopicMap, keep: (p: TopicPerson) => TopicPerson | null): TopicMap {
  const topics = map.topics
    .map((t) => {
      const people = t.people.map(keep).filter((p): p is TopicPerson => p !== null);
      const talks = new Set(people.flatMap((p) => p.talks.map((k) => k.id)));
      return { ...t, people, talkCount: talks.size };
    })
    .filter((t) => t.people.length > 0);
  const topicsOf = new Map<ID, number[]>();
  topics.forEach((t, i) =>
    t.people.forEach((p) => {
      const list = topicsOf.get(p.id);
      if (list) list.push(i);
      else topicsOf.set(p.id, [i]);
    }),
  );
  return { topics, topicsOf };
}

export function myPeopleMap(map: TopicMap, saved: SavedPerson[]): TopicMap {
  const ids = new Set(saved.map((p) => p.id));
  return filterTopicMap(map, (p) => (ids.has(p.id) ? p : null));
}

/** Every talk in your schedule: single talks, and every talk in a whole session you added */
export function savedTalkIds(programme: ProgrammeData, saved: SavedSchedule): Set<ID> {
  const ids = new Set(saved.talks.map((t) => t.talkId));
  const sessions = new Set(saved.sessions);
  for (const s of programme.sessions) if (sessions.has(s.id)) for (const id of s.contentIds) ids.add(id);
  return ids;
}

export function myScheduleMap(map: TopicMap, programme: ProgrammeData, saved: SavedSchedule): TopicMap {
  const ids = savedTalkIds(programme, saved);
  return filterTopicMap(map, (p) => {
    const talks = p.talks.filter((t) => ids.has(t.id));
    return talks.length ? { ...p, talks } : null;
  });
}
