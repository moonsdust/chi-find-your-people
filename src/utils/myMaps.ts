// "My people" keeps the topics of saved people, each holding only saved people. Empty topics are dropped.
import type { ID } from "../types/programmeData";
import type { SavedPerson } from "./savedPeople";
import type { TopicMap, TopicPerson } from "./topicPeople";

// "card" isn't a map; it shows the card builder instead
export type MapView = "all" | "people" | "card";

// Keeps only some people, and optionally only some of their sessions, in each topic
function filterTopicMap(map: TopicMap, keep: (p: TopicPerson) => TopicPerson | null): TopicMap {
  const topics = map.topics
    .map((t) => {
      const people = t.people.map(keep).filter((p): p is TopicPerson => p !== null);
      const sessions = new Set(people.flatMap((p) => p.sessions.map((k) => k.id)));
      return { ...t, people, sessionCount: sessions.size };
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
