// "Find people like me": suggests presenters whose talks match someone's interests.
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, personName, roomName } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";
import { getTalkIndex, parseKeywords } from "./schedule";
import { getTermIndex, getTopicIndex, STRONG, type Topic } from "./topics";
import { formatInConferenceTz } from "./trackDetails";

/** "How do you work?" options, matched in titles and abstracts (same rules as topics.ts). */
export const METHODS: Topic[] = [
  { id: "systems", label: "Building systems & tools", terms: ["we present", "we built", "we developed", "we introduce", "toolkit", "prototype", "open source", "we implemented"] },
  { id: "qual", label: "Interviews & qualitative research", terms: ["interview", "qualitative", "thematic analysis", "focus group", "ethnograph", "diary study", "grounded theory"] },
  { id: "survey", label: "Surveys & large-scale data", terms: ["survey", "questionnaire", "large scale", "log data", "dataset", "computational analysis", "crowdsourc"] },
  { id: "experiments", label: "Experiments & user studies", terms: ["controlled experiment", "user study", "lab study", "within subject", "between subject", "=experiment", "experiments"] },
  { id: "codesign", label: "Co-design & participatory design", terms: ["co design", "participatory", "design workshop", "workshops with", "research through design", "speculative", "design fiction", "autoethnograph"] },
  { id: "theory", label: "Theory, critique & reviews", terms: ["critical", "theoretical", "=theory", "literature review", "systematic review", "scoping review", "we argue"] },
  { id: "field", label: "Field deployments & long-term studies", terms: ["deployment", "deployed", "in the wild", "field study", "longitudinal"] },
  { id: "sensing", label: "Sensing, signals & machine learning", terms: ["sensor", "sensing", "classifier", "deep learning", "neural network", "machine learning model"] },
];

export interface PeopleAnswers {
  topicIds: string[];
  methodIds: string[];
  keywords: string;
}

export interface PersonTalk {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
  session?: string;
  when?: string;
  room?: string;
  /** Start time (ms, conference clock), for finding someone's first talk */
  start?: number;
}

export interface PersonMatch {
  id: ID;
  name: string;
  affiliation: string;
  /** e.g. "Accessibility & disability", "interviews" */
  reasons: string[];
  talks: PersonTalk[];
  score: number;
}

/** A talk as shown under a person: what it is, and where and when it's presented (first session). */
export function toPersonTalk(programme: ProgrammeData, c: ProgrammeData["contents"][number]): PersonTalk {
  const L = lookups(programme);
  const { types, sessions, slots, floorOf } = L;
  const session = c.sessionIds.map((id) => sessions.get(id)).find(Boolean);
  const slot = session ? slots.get(session.timeSlotId) : undefined;
  const type = types.get(c.typeId);
  return {
    id: c.id,
    title: c.title,
    typeName: type?.displayName ?? type?.name ?? "Talk",
    color: getContentTypeColor(c.typeId, type?.color),
    authors: authorNames(L, c),
    abstract: c.abstract,
    session: session?.name,
    room: session
      ? `${roomName(L, session.roomId)}${floorOf.has(session.roomId) ? ` (${floorOf.get(session.roomId)})` : ""}`
      : undefined,
    start: slot?.startDate,
    when: slot
      ? formatInConferenceTz(programme, slot.startDate, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : undefined,
  };
}

/** "Name, Institution, Country" parts for one author: the affiliation listed on this talk, else their first. */
export function affiliationOf(
  author: ProgrammeData["contents"][number]["authors"][number],
  person: ProgrammeData["people"][number],
): string {
  const aff = author.affiliations[0] ?? person.affiliations[0];
  return aff ? [aff.institution, aff.country].filter(Boolean).join(", ") : "";
}

export const getMethodOptions = (programme: ProgrammeData) => {
  const idx = getTermIndex(programme, METHODS);
  return METHODS.map((m) => ({ ...m, count: idx.anyCounts.get(m.id) ?? 0 })).filter((m) => m.count > 0);
};

/** Most people "Find people like me" suggests */
export const MAX_PEOPLE = 30;

/**
 * How much each kind of answer counts. Topics and typed words say what someone works on; methods
 * say how, and count for less.
 */
const WEIGHT = { topic: 1, keyword: 1, method: 0.5 };
/** Small bonus for having more matching talks, so it mostly breaks ties */
const DEPTH_BONUS = 0.15;

/**
 * The people whose talks best fit the answers, best first (at most MAX_PEOPLE).
 *
 * Each chosen topic, typed word and method is one thing to match. A talk matches a topic fully when
 * the topic is in its title or session name, and partly when it's only in the abstract. A person's
 * fit is, for each thing you chose, their best talk's match, added up: so someone who covers more
 * of your interests ranks higher, and many weak matches don't beat one strong one. More matching
 * talks add a small bonus.
 */
export function findPeople(programme: ProgrammeData, answers: PeopleAnswers): PersonMatch[] {
  const topics = getTopicIndex(programme);
  const methods = getTermIndex(programme, METHODS);
  const topicLabels = new Map(topics.available.map((t) => [t.id, t.label]));
  const methodLabels = new Map(METHODS.map((m) => [m.id, m.label]));
  const chosenTopics = answers.topicIds.filter((id) => topicLabels.has(id));
  const chosenMethods = answers.methodIds.filter((id) => methodLabels.has(id));

  const keywords = parseKeywords(answers.keywords);
  const talkIndex = keywords.length ? getTalkIndex(programme) : null;
  const keywordHits = keywords.map((k) => {
    const byId = new Map<ID, number>();
    if (talkIndex) for (const [doc, s] of talkIndex.index.search(k)) byId.set(talkIndex.ids[doc], s);
    return byId;
  });
  const hasWhat = chosenTopics.length > 0 || keywords.length > 0;

  const { people } = lookups(programme);

  type Found = Omit<PersonMatch, "score" | "talks"> & {
    /** best match (0-1) for each thing chosen, keyed by its label */
    best: Map<string, { strength: number; weight: number }>;
    talks: { talk: PersonTalk; fit: number }[];
  };
  const found = new Map<ID, Found>();

  for (const c of programme.contents) {
    if (c.isBreak || c.authors.length === 0) continue;

    // How well this talk matches each thing chosen (0-1)
    const matched: { label: string; strength: number; weight: number }[] = [];
    const ts = topics.scores.get(c.id);
    for (const t of chosenTopics) {
      const s = ts?.get(t) ?? 0;
      if (s) matched.push({ label: topicLabels.get(t)!, strength: s >= STRONG ? 1 : 0.4, weight: WEIGHT.topic });
    }
    keywordHits.forEach((hits, k) => {
      const s = hits.get(c.id);
      // a title match scores about 3 in the search index
      if (s) matched.push({ label: `“${keywords[k]}”`, strength: Math.min(1, s / 3), weight: WEIGHT.keyword });
    });
    const ms = methods.scores.get(c.id);
    const howCount = chosenMethods.filter((m) => ms?.has(m)).length;
    for (const m of chosenMethods) if (ms?.has(m)) matched.push({ label: methodLabels.get(m)!, strength: 1, weight: WEIGHT.method });

    // When topics or words were chosen, a talk has to match one of them (a method alone isn't enough)
    if (hasWhat ? matched.length === howCount : howCount === 0) continue;
    const fit = matched.reduce((n, m) => n + m.strength * m.weight, 0);
    const talk = toPersonTalk(programme, c);

    for (const a of c.authors) {
      const p = people.get(a.personId);
      if (!p) continue;
      let f = found.get(p.id);
      if (!f) {
        f = { id: p.id, name: personName(p), affiliation: affiliationOf(a, p), reasons: [], talks: [], best: new Map() };
        found.set(p.id, f);
      }
      if (f.talks.some((t) => t.talk.id === talk.id)) continue; // listed twice as an author
      f.talks.push({ talk, fit });
      for (const m of matched) {
        const was = f.best.get(m.label);
        if (!was || was.strength < m.strength) f.best.set(m.label, { strength: m.strength, weight: m.weight });
      }
    }
  }

  return [...found.values()]
    .map(({ best, talks, ...f }) => {
      const coverage = [...best.values()].reduce((n, b) => n + b.strength * b.weight, 0);
      return {
        ...f,
        score: coverage + DEPTH_BONUS * Math.log2(talks.length),
        // strongest reasons first
        reasons: [...best].sort((a, b) => b[1].strength * b[1].weight - a[1].strength * a[1].weight).map(([label]) => label),
        // best-matching talks first
        talks: talks.sort((a, b) => b.fit - a.fit || a.talk.title.localeCompare(b.talk.title)).map((t) => t.talk),
      };
    })
    .sort((a, b) => b.score - a.score || b.talks.length - a.talks.length || a.name.localeCompare(b.name))
    .slice(0, MAX_PEOPLE);
}

export function peopleToText(programme: ProgrammeData, list: Omit<PersonMatch, "score">[]): string {
  const name = programme.conference.shortName || "conference";
  const lines = [`People to meet at ${name}`];
  for (const p of list) {
    lines.push("", p.affiliation ? `${p.name}, ${p.affiliation}` : p.name);
    if (p.reasons.length) lines.push(`In common: ${p.reasons.slice(0, 3).join("; ")}`);
    for (const t of p.talks) {
      const where = [t.when, t.room].filter(Boolean).join(", ");
      lines.push(`  • ${t.title} (${t.typeName})${where ? `, ${where}` : ""}`);
    }
  }
  return lines.join("\n");
}
