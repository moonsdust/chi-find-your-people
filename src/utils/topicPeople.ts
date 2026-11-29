// The research topics drawn as flowers on the map, and the people in each.
//
// A topic (see topics.ts) holds the talks that name it in their title or session name. Everyone
// who is an author on one of those talks is a person in that topic, drawn as one filament on its
// flower. Someone can be in several topics; they get a filament in each.
import type { ID, ProgrammeData } from "../types/programmeData";
import { affiliationOf, toPersonTalk, type PersonTalk } from "./people";
import { lookups, personName } from "./programme";
import { getTopicIndex, STRONG } from "./topics";

export interface TopicPerson {
  id: ID;
  name: string;
  affiliation: string;
  /** Their talks on this topic */
  talks: PersonTalk[];
}

export interface TopicFlower {
  id: string;
  label: string;
  /** Sorted by how many talks they give on the topic, then by name */
  people: TopicPerson[];
  /** Talks on this topic */
  talkCount: number;
}

export interface TopicMap {
  topics: TopicFlower[];
  /** person id -> the topics they're in (indexes into `topics`), biggest share of their talks first */
  topicsOf: Map<ID, number[]>;
}

const cache = new WeakMap<ProgrammeData, TopicMap>();

export function getTopicMap(programme: ProgrammeData): TopicMap {
  const hit = cache.get(programme);
  if (hit) return hit;

  const index = getTopicIndex(programme);
  const { people } = lookups(programme);
  const byTopic = new Map(index.available.map((t) => [t.id, { talks: 0, people: new Map<ID, TopicPerson>() }]));

  for (const c of programme.contents) {
    if (c.isBreak) continue;
    const scores = index.scores.get(c.id);
    if (!scores) continue;
    let talk: PersonTalk | undefined;
    for (const [topicId, score] of scores) {
      const topic = byTopic.get(topicId);
      if (!topic || score < STRONG) continue; // only talks that name the topic in their title or session
      topic.talks += 1;
      talk ??= toPersonTalk(programme, c);
      for (const a of c.authors) {
        const p = people.get(a.personId);
        if (!p) continue;
        let person = topic.people.get(p.id);
        if (!person) {
          person = { id: p.id, name: personName(p), affiliation: affiliationOf(a, p), talks: [] };
          topic.people.set(p.id, person);
        }
        if (!person.talks.some((t) => t.id === c.id)) person.talks.push(talk); // listed twice as an author
      }
    }
  }

  const topics: TopicFlower[] = index.available
    .map((t) => {
      const found = byTopic.get(t.id)!;
      const list = [...found.people.values()].sort((a, b) => b.talks.length - a.talks.length || a.name.localeCompare(b.name));
      return { id: t.id, label: t.label, people: list, talkCount: found.talks };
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
  // a person's main topic first: the one with most of their talks
  const talkCounts = topics.map((t) => new Map(t.people.map((p) => [p.id, p.talks.length])));
  for (const [id, list] of topicsOf) {
    const talksIn = (i: number) => talkCounts[i].get(id) ?? 0;
    list.sort((a, b) => talksIn(b) - talksIn(a) || topics[b].people.length - topics[a].people.length);
  }

  const map = { topics, topicsOf };
  cache.set(programme, map);
  return map;
}
