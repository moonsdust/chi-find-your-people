// Finds presenters whose sessions match someone's interests, for "Find people like me"
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, personName, roomName } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";
import { getSessionIndex, parseKeywords } from "./schedule";
import { getTermIndex, getTopicIndex, STRONG, type Topic } from "./topics";
import { formatInConferenceTz } from "./trackDetails";

// Method options, matched in titles and abstracts (same rules as topics.ts)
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

export interface PersonSession {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
  timeslot?: string;
  when?: string;
  room?: string;
}

export interface PersonMatch {
  id: ID;
  name: string;
  affiliation: string;
  reasons: string[];
  sessions: PersonSession[];
  score: number;
}

// Presented at its first time slot
export function toPersonSession(programme: ProgrammeData, c: ProgrammeData["contents"][number]): PersonSession {
  const L = lookups(programme);
  const { types, timeslots, slots, floorOf } = L;
  const timeslot = c.sessionIds.map((id) => timeslots.get(id)).find(Boolean);
  const slot = timeslot ? slots.get(timeslot.timeSlotId) : undefined;
  const type = types.get(c.typeId);
  return {
    id: c.id,
    title: c.title,
    typeName: type?.displayName ?? type?.name ?? "Session",
    color: getContentTypeColor(c.typeId, type?.color),
    authors: authorNames(L, c),
    abstract: c.abstract,
    timeslot: timeslot?.name,
    room: timeslot
      ? `${roomName(L, timeslot.roomId)}${floorOf.has(timeslot.roomId) ? ` (${floorOf.get(timeslot.roomId)})` : ""}`
      : undefined,
    when: slot
      ? formatInConferenceTz(programme, slot.startDate, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : undefined,
  };
}

// Uses the affiliation listed on this session, else the author's first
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

export const MAX_PEOPLE = 30;

// Topics and typed words say what someone works on; methods say how, so they count less
const WEIGHT = { topic: 1, keyword: 1, method: 0.5 };
// Bonus for the share of a person's sessions that match, so someone whose work centres on these
// interests beats someone with one match among many sessions
const FOCUS_WEIGHT = 0.5;

// Best fits first. A session matches a topic fully in its title or time slot name, partly in the
// abstract. A person's score adds up their best match per chosen item, so covering more
// interests ranks higher and many weak matches don't beat one strong one. The share of their
// sessions that match counts, not how many sessions they have.
export function findPeople(programme: ProgrammeData, answers: PeopleAnswers): PersonMatch[] {
  const topics = getTopicIndex(programme);
  const methods = getTermIndex(programme, METHODS);
  const topicLabels = new Map(topics.available.map((t) => [t.id, t.label]));
  const methodLabels = new Map(METHODS.map((m) => [m.id, m.label]));
  const chosenTopics = answers.topicIds.filter((id) => topicLabels.has(id));
  const chosenMethods = answers.methodIds.filter((id) => methodLabels.has(id));

  const keywords = parseKeywords(answers.keywords);
  const sessionIndex = keywords.length ? getSessionIndex(programme) : null;
  const keywordHits = keywords.map((k) => {
    const byId = new Map<ID, number>();
    if (sessionIndex) for (const [doc, s] of sessionIndex.index.search(k)) byId.set(sessionIndex.ids[doc], s);
    return byId;
  });
  const hasWhat = chosenTopics.length > 0 || keywords.length > 0;

  const { people } = lookups(programme);

  // Every session each person is an author on, matching or not
  const allSessions = new Map<ID, Set<ID>>();
  for (const c of programme.contents) {
    if (c.isBreak) continue;
    for (const a of c.authors) {
      let ids = allSessions.get(a.personId);
      if (!ids) allSessions.set(a.personId, (ids = new Set()));
      ids.add(c.id);
    }
  }

  type Found = Omit<PersonMatch, "score" | "sessions"> & {
    // Best match (0 to 1) per chosen item, keyed by label
    best: Map<string, { strength: number; weight: number }>;
    sessions: { session: PersonSession; fit: number }[];
  };
  const found = new Map<ID, Found>();

  for (const c of programme.contents) {
    if (c.isBreak || c.authors.length === 0) continue;

    const matched: { label: string; strength: number; weight: number }[] = [];
    const ts = topics.scores.get(c.id);
    for (const t of chosenTopics) {
      const s = ts?.get(t) ?? 0;
      if (s) matched.push({ label: topicLabels.get(t)!, strength: s >= STRONG ? 1 : 0.4, weight: WEIGHT.topic });
    }
    keywordHits.forEach((hits, k) => {
      const s = hits.get(c.id);
      // A title match scores about 3 in the search index
      if (s) matched.push({ label: `“${keywords[k]}”`, strength: Math.min(1, s / 3), weight: WEIGHT.keyword });
    });
    const ms = methods.scores.get(c.id);
    const howCount = chosenMethods.filter((m) => ms?.has(m)).length;
    for (const m of chosenMethods) if (ms?.has(m)) matched.push({ label: methodLabels.get(m)!, strength: 1, weight: WEIGHT.method });

    // With topics or words chosen, a method alone isn't enough
    if (hasWhat ? matched.length === howCount : howCount === 0) continue;
    const fit = matched.reduce((n, m) => n + m.strength * m.weight, 0);
    const session = toPersonSession(programme, c);

    for (const a of c.authors) {
      const p = people.get(a.personId);
      if (!p) continue;
      let f = found.get(p.id);
      if (!f) {
        f = { id: p.id, name: personName(p), affiliation: affiliationOf(a, p), reasons: [], sessions: [], best: new Map() };
        found.set(p.id, f);
      }
      if (f.sessions.some((t) => t.session.id === session.id)) continue; // listed twice as an author
      f.sessions.push({ session, fit });
      for (const m of matched) {
        const was = f.best.get(m.label);
        if (!was || was.strength < m.strength) f.best.set(m.label, { strength: m.strength, weight: m.weight });
      }
    }
  }

  return [...found.values()]
    .map(({ best, sessions, ...f }) => {
      const coverage = [...best.values()].reduce((n, b) => n + b.strength * b.weight, 0);
      const share = sessions.length / (allSessions.get(f.id)?.size || sessions.length);
      return {
        ...f,
        share,
        score: coverage + FOCUS_WEIGHT * share,
        reasons: [...best].sort((a, b) => b[1].strength * b[1].weight - a[1].strength * a[1].weight).map(([label]) => label),
        sessions: sessions.sort((a, b) => b.fit - a.fit || a.session.title.localeCompare(b.session.title)).map((t) => t.session),
      };
    })
    .sort((a, b) => b.score - a.score || b.share - a.share || a.name.localeCompare(b.name))
    .slice(0, MAX_PEOPLE)
    .map(({ share: _share, ...p }) => p);
}

export function peopleToText(programme: ProgrammeData, list: Omit<PersonMatch, "score">[]): string {
  const name = programme.conference.shortName || "conference";
  const lines = [`People to meet at ${name}`];
  for (const p of list) {
    lines.push("", p.affiliation ? `${p.name}, ${p.affiliation}` : p.name);
    if (p.reasons.length) lines.push(`In common: ${p.reasons.slice(0, 3).join("; ")}`);
    for (const t of p.sessions) {
      const where = [t.when, t.room].filter(Boolean).join(", ");
      lines.push(`  • ${t.title} (${t.typeName})${where ? `, ${where}` : ""}`);
    }
  }
  return lines.join("\n");
}
