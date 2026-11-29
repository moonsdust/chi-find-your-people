// "Find people like me": suggests presenters whose talks match someone's interests.
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, personName, roomName } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";
import { getTalkIndex, parseKeywords } from "./schedule";
import { getTermIndex, getTopicIndex, type Topic } from "./topics";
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

  const { people } = lookups(programme);

  const found = new Map<ID, PersonMatch & { reasonCounts: Map<string, number> }>();

  for (const c of programme.contents) {
    if (c.isBreak || c.authors.length === 0) continue;

    // How well does this talk match? Topics/keywords match the subject, methods match how the work was done.
    let what = 0;
    const why: string[] = [];
    const ts = topics.scores.get(c.id);
    for (const t of chosenTopics) {
      const s = ts?.get(t) ?? 0;
      if (s) {
        what += s;
        why.push(topicLabels.get(t)!);
      }
    }
    keywordHits.forEach((hits, k) => {
      const s = hits.get(c.id);
      if (s) {
        what += s * 1.5;
        why.push(`“${keywords[k]}”`);
      }
    });
    const ms = methods.scores.get(c.id);
    const how = chosenMethods.filter((m) => ms?.has(m));
    how.forEach((m) => why.push(methodLabels.get(m)!));

    const hasWhat = chosenTopics.length > 0 || keywords.length > 0;
    const score = hasWhat ? (what > 0 ? what * (1 + 0.5 * how.length) : 0) : how.length;
    if (score === 0) continue;

    const talk = toPersonTalk(programme, c);

    for (const a of c.authors) {
      const p = people.get(a.personId);
      if (!p) continue;
      let m = found.get(p.id);
      if (!m) {
        m = {
          id: p.id,
          name: personName(p),
          affiliation: affiliationOf(a, p),
          reasons: [],
          talks: [],
          score: 0,
          reasonCounts: new Map(),
        };
        found.set(p.id, m);
      }
      m.score += score;
      m.talks.push(talk);
      for (const r of why) m.reasonCounts.set(r, (m.reasonCounts.get(r) ?? 0) + 1);
    }
  }

  return [...found.values()]
    .map(({ reasonCounts, ...m }) => ({
      ...m,
      reasons: [...reasonCounts].sort((a, b) => b[1] - a[1]).map(([r]) => r),
      talks: m.talks.sort((a, b) => a.title.localeCompare(b.title)),
    }))
    .sort((a, b) => b.score - a.score || b.talks.length - a.talks.length || a.name.localeCompare(b.name));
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
