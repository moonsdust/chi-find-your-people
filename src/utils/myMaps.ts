// "My people": the topics your saved people are in, each topic only holding your people.
// Topics with nobody left in them are dropped.
import type { ID } from "../types/programmeData";
import type { SavedPerson } from "./savedPeople";
import type { TopicMap, TopicPerson } from "./topicPeople";

/** "card" isn't a map: it shows the My card builder in the map's place */
export type MapView = "all" | "people" | "card";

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
