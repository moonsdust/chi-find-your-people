// Map topics and their people. A topic holds the sessions naming it in their title or time slot.
// Their authors are its people, and the flower size follows the count. People can be in
// several topics.
import type { ID, ProgrammeData } from "../types/programmeData";
import { affiliationOf, toPersonSession, type PersonSession } from "./people";
import { lookups, personName } from "./programme";
import { getTopicIndex, STRONG } from "./topics";

export interface TopicPerson {
  id: ID;
  name: string;
  affiliation: string;
  sessions: PersonSession[];
}

export interface TopicFlower {
  id: string;
  label: string;
  // By sessions on the topic, then name
  people: TopicPerson[];
  sessionCount: number;
}

export interface TopicMap {
  topics: TopicFlower[];
  // Person id to topic indexes, biggest share of their sessions first
  topicsOf: Map<ID, number[]>;
}

const cache = new WeakMap<ProgrammeData, TopicMap>();

export function getTopicMap(programme: ProgrammeData): TopicMap {
  const hit = cache.get(programme);
  if (hit) return hit;

  const index = getTopicIndex(programme);
  const { people } = lookups(programme);
  const byTopic = new Map(index.available.map((t) => [t.id, { sessions: 0, people: new Map<ID, TopicPerson>() }]));

  for (const c of programme.contents) {
    if (c.isBreak) continue;
    const scores = index.scores.get(c.id);
    if (!scores) continue;
    let session: PersonSession | undefined;
    for (const [topicId, score] of scores) {
      const topic = byTopic.get(topicId);
      if (!topic || score < STRONG) continue; // only sessions naming the topic in their title or time slot
      topic.sessions += 1;
      session ??= toPersonSession(programme, c);
      for (const a of c.authors) {
        const p = people.get(a.personId);
        if (!p) continue;
        let person = topic.people.get(p.id);
        if (!person) {
          person = { id: p.id, name: personName(p), affiliation: affiliationOf(a, p), sessions: [] };
          topic.people.set(p.id, person);
        }
        if (!person.sessions.some((t) => t.id === c.id)) person.sessions.push(session); // listed twice as an author
      }
    }
  }

  const topics: TopicFlower[] = index.available
    .map((t) => {
      const found = byTopic.get(t.id)!;
      const list = [...found.people.values()].sort((a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name));
      return { id: t.id, label: t.label, people: list, sessionCount: found.sessions };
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
  // Main topic first, the one with most of their sessions
  const sessionCounts = topics.map((t) => new Map(t.people.map((p) => [p.id, p.sessions.length])));
  for (const [id, list] of topicsOf) {
    const sessionsIn = (i: number) => sessionCounts[i].get(id) ?? 0;
    list.sort((a, b) => sessionsIn(b) - sessionsIn(a) || topics[b].people.length - topics[a].people.length);
  }

  const map = { topics, topicsOf };
  cache.set(programme, map);
  return map;
}
