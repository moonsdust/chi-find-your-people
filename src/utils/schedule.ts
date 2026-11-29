// Turns quiz answers into a personal schedule: scores every session by how
// well its talks match the chosen topics and keywords, then picks the best
// sessions that don't clash in time.
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, plural, roomName } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";
import { FuzzyIndex } from "./fuzzy";
import { getTopicIndex, type Topic } from "./topics";
import { formatInConferenceTz, formatTimeRange } from "./trackDetails";

export type Pace = "relaxed" | "balanced" | "packed";

export interface QuizAnswers {
  topicIds: string[];
  /** empty = any type */
  typeIds: ID[];
  /** "YYYY-MM-DD" in conference time */
  days: string[];
  pace: Pace;
  /** free text, comma separated; typos are OK */
  keywords: string;
}

/** Max sessions per day for each pace */
export const PACE_LIMIT: Record<Pace, number> = { relaxed: 2, balanced: 4, packed: Infinity };

export interface QuizOptions {
  topics: (Topic & { count: number })[];
  types: { id: ID; name: string; color: string }[];
  days: { key: string; label: string }[];
}

export interface PlannedTalk {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
}

export interface PlannedSession {
  id: ID;
  name: string;
  room: string;
  /** Floor the room is on, if the programme says */
  floor?: string;
  start: number;
  end: number;
  dayKey: string;
  timeLabel: string;
  /** Why it was picked, e.g. "3 talks on Accessibility & disability" */
  reasons: string[];
  /** Matching talks, best first */
  matches: PlannedTalk[];
  /** The rest of the talks in the session, in programme order */
  others: PlannedTalk[];
  /** How many talks the whole session has */
  talkCount: number;
  score: number;
}

export interface PlannedDay {
  key: string;
  label: string;
  sessions: PlannedSession[];
}


const dayKeyOf = (programme: ProgrammeData, ms: number) =>
  formatInConferenceTz(programme, ms, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA");

const dayLabelOf = (programme: ProgrammeData, ms: number) =>
  formatInConferenceTz(programme, ms, { weekday: "long", day: "numeric", month: "long" });


export const parseKeywords = (text: string) =>
  text
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 1);

/* ---------- keyword search over talks (built once per programme) ---------- */

interface TalkIndex {
  ids: ID[];
  index: FuzzyIndex;
}
const talkIndexCache = new WeakMap<ProgrammeData, TalkIndex>();

export function getTalkIndex(programme: ProgrammeData): TalkIndex {
  const hit = talkIndexCache.get(programme);
  if (hit) return hit;
  const { sessionNames } = lookups(programme);
  const talks = programme.contents.filter((c) => !c.isBreak);
  const built = {
    ids: talks.map((c) => c.id),
    index: new FuzzyIndex(
      talks.map((c) => [
        { text: c.title, weight: 3 },
        { text: sessionNames.get(c.id) ?? "", weight: 3 },
        { text: [...(c.keywords ?? []), ...(c.tags ?? [])].join(" "), weight: 2 },
        { text: c.abstract ?? "", weight: 0.5 },
      ]),
    ),
  };
  talkIndexCache.set(programme, built);
  return built;
}

/* ---------- quiz choices ---------- */

/** The choices the quiz offers: only topics, types and days that actually have sessions. */
export function getQuizOptions(programme: ProgrammeData): QuizOptions {
  const { contents, slots } = lookups(programme);
  const usedTypes = new Set<ID>();
  const days = new Map<string, { key: string; label: string; start: number }>();

  for (const session of programme.sessions) {
    let hasContent = false;
    for (const id of session.contentIds) {
      const c = contents.get(id);
      if (!c || c.isBreak) continue;
      hasContent = true;
      usedTypes.add(c.typeId);
    }
    const slot = slots.get(session.timeSlotId);
    if (hasContent && slot) {
      const key = dayKeyOf(programme, slot.startDate);
      if (!days.has(key)) days.set(key, { key, label: dayLabelOf(programme, slot.startDate), start: slot.startDate });
    }
  }

  return {
    topics: getTopicIndex(programme).available,
    types: programme.contentTypes
      .filter((t) => usedTypes.has(t.id))
      .map((t) => ({ id: t.id, name: t.displayName ?? t.name, color: getContentTypeColor(t.id, t.color) })),
    days: [...days.values()].sort((a, b) => a.start - b.start).map(({ key, label }) => ({ key, label })),
  };
}

/* ---------- building the schedule ---------- */

export function buildSchedule(programme: ProgrammeData, answers: QuizAnswers): PlannedDay[] {
  const limit = PACE_LIMIT[answers.pace] ?? 4;
  const typeIds = new Set(answers.typeIds);
  const days = new Set(answers.days);
  const topicIndex = getTopicIndex(programme);
  const topicLabels = new Map(topicIndex.available.map((t) => [t.id, t.label]));
  const chosenTopics = answers.topicIds.filter((id) => topicLabels.has(id));

  // Each keyword -> content id -> score (fuzzy, so "visulisation" still works)
  const keywords = parseKeywords(answers.keywords);
  const talkIndex = keywords.length ? getTalkIndex(programme) : null;
  const keywordHits = keywords.map((k) => {
    const byId = new Map<ID, number>();
    if (talkIndex) for (const [doc, s] of talkIndex.index.search(k)) byId.set(talkIndex.ids[doc], s);
    return byId;
  });

  const L = lookups(programme);
  const { contents, slots, types, floorOf } = L;

  // 1. Score every session
  const candidates: PlannedSession[] = [];
  for (const session of programme.sessions) {
    const slot = slots.get(session.timeSlotId);
    if (!slot) continue;
    const dayKey = dayKeyOf(programme, slot.startDate);
    if (days.size > 0 && !days.has(dayKey)) continue;

    let score = 0;
    let talkCount = 0;
    const perTopic = new Map<string, number>();
    const matchedWords = new Set<string>();
    const matches: (PlannedTalk & { score: number })[] = [];
    const others: PlannedTalk[] = [];
    const toTalk = (c: (typeof programme.contents)[number]): PlannedTalk => {
      const type = types.get(c.typeId);
      return {
        id: c.id,
        title: c.title,
        typeName: type?.displayName ?? type?.name ?? "Talk",
        color: getContentTypeColor(c.typeId, type?.color),
        authors: authorNames(L, c),
        abstract: c.abstract,
      };
    };

    for (const id of session.contentIds) {
      const c = contents.get(id);
      if (!c || c.isBreak) continue;
      talkCount++;
      if (typeIds.size > 0 && !typeIds.has(c.typeId)) {
        others.push(toTalk(c));
        continue;
      }

      let s = 0;
      const topicScores = topicIndex.scores.get(c.id);
      for (const t of chosenTopics) {
        const ts = topicScores?.get(t) ?? 0;
        if (ts > 0) {
          s += ts;
          perTopic.set(t, (perTopic.get(t) ?? 0) + 1);
        }
      }
      keywordHits.forEach((hits, k) => {
        const ks = hits.get(c.id);
        if (ks) {
          s += ks * 1.5; // something they typed themselves counts a bit more
          matchedWords.add(keywords[k]);
        }
      });
      if (s === 0) {
        others.push(toTalk(c));
        continue;
      }

      score += s;
      matches.push({ ...toTalk(c), score: s });
    }
    if (score === 0) continue;

    candidates.push({
      id: session.id,
      name: session.name,
      room: roomName(L, session.roomId),
      floor: floorOf.get(session.roomId),
      start: slot.startDate,
      end: slot.endDate,
      dayKey,
      timeLabel: formatTimeRange(programme, slot.startDate, slot.endDate),
      reasons: [
        ...[...perTopic]
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => `${plural(n, "talk")} on ${topicLabels.get(id)}`),
        ...[...matchedWords].map((w) => `Mentions “${w}”`),
      ],
      matches: matches.sort((a, b) => b.score - a.score).map(({ score: _s, ...t }) => t),
      others,
      talkCount,
      score,
    });
  }

  // 2. Best first; take each one unless it clashes or the day is full
  candidates.sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen: PlannedSession[] = [];
  const perDay = new Map<string, number>();
  for (const c of candidates) {
    if ((perDay.get(c.dayKey) ?? 0) >= limit) continue;
    if (chosen.some((o) => c.start < o.end && o.start < c.end)) continue;
    chosen.push(c);
    perDay.set(c.dayKey, (perDay.get(c.dayKey) ?? 0) + 1);
  }

  // 3. Back into time order, grouped by day
  chosen.sort((a, b) => a.start - b.start);
  const out: PlannedDay[] = [];
  for (const s of chosen) {
    let day = out[out.length - 1];
    if (!day || day.key !== s.dayKey) {
      day = { key: s.dayKey, label: dayLabelOf(programme, s.start), sessions: [] };
      out.push(day);
    }
    day.sessions.push(s);
  }
  return out;
}

/** Plain text version for pasting into a notes app or sharing. */
export function scheduleToText(programme: ProgrammeData, days: PlannedDay[]): string {
  const name = programme.conference.shortName || "conference";
  const lines = [`My ${name} schedule`];
  for (const day of days) {
    lines.push("", `== ${day.label} ==`);
    for (const s of day.sessions) {
      lines.push("", `${s.timeLabel}, ${s.room}${s.floor ? ` (${s.floor})` : ""}`, s.name);
      if (s.reasons.length) lines.push(`Why: ${s.reasons.join("; ")}`);
      if (s.matches.length) {
        lines.push("Talks to catch:");
        for (const t of s.matches.slice(0, 20)) { // top 20 per session
          const by = t.authors.length
            ? `, ${t.authors.slice(0, 3).join(", ")}${t.authors.length > 3 ? " et al." : ""}`
            : "";
          lines.push(`  • ${t.title} (${t.typeName})${by}`);
        }
        const others = s.talkCount - Math.min(s.matches.length, 20);
        if (others > 0) lines.push(`  + ${plural(others, "more talk")} in this session`);
      }
    }
  }
  return lines.join("\n");
}

/* ---------- the schedule you've saved ---------- */

/**
 * Turns the saved talks and sessions (see savedSchedule.ts) into days of sessions, in time order,
 * so they can be shown, copied and saved as a PDF like a planned schedule.
 * A whole saved session lists all its talks; otherwise only the talks that were added.
 */
export function buildSavedSchedule(programme: ProgrammeData, saved: { sessions: ID[]; talks: { talkId: ID; sessionId: ID }[] }): PlannedDay[] {
  const L = lookups(programme);
  const { contents, sessions, slots, types, floorOf } = L;
  const toTalk = (c: (typeof programme.contents)[number]): PlannedTalk => {
    const type = types.get(c.typeId);
    return {
      id: c.id,
      title: c.title,
      typeName: type?.displayName ?? type?.name ?? "Talk",
      color: getContentTypeColor(c.typeId, type?.color),
      authors: authorNames(L, c),
      abstract: c.abstract,
    };
  };

  // session id -> talk ids to list (null = the whole session)
  const picked = new Map<ID, Set<ID> | null>();
  for (const id of saved.sessions) picked.set(id, null);
  for (const { talkId, sessionId } of saved.talks) {
    const set = picked.get(sessionId);
    if (set === null) continue;
    picked.set(sessionId, (set ?? new Set<ID>()).add(talkId));
  }

  const list: PlannedSession[] = [];
  for (const [id, talkIds] of picked) {
    const session = sessions.get(id);
    const slot = session && slots.get(session.timeSlotId);
    if (!session || !slot) continue; // no longer in the programme
    const talks = session.contentIds
      .map((cid) => contents.get(cid))
      .filter((c) => c !== undefined && !c.isBreak && (talkIds === null || talkIds.has(c.id)))
      .map((c) => toTalk(c!));
    if (talkIds !== null && talks.length === 0) continue;
    list.push({
      id: session.id,
      name: session.name,
      room: roomName(L, session.roomId),
      floor: floorOf.get(session.roomId),
      start: slot.startDate,
      end: slot.endDate,
      dayKey: dayKeyOf(programme, slot.startDate),
      timeLabel: formatTimeRange(programme, slot.startDate, slot.endDate),
      reasons: [],
      matches: talks,
      others: [],
      talkCount: session.contentIds.filter((cid) => !contents.get(cid)?.isBreak).length,
      score: 0,
    });
  }

  list.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  const out: PlannedDay[] = [];
  for (const s of list) {
    let day = out[out.length - 1];
    if (!day || day.key !== s.dayKey) {
      day = { key: s.dayKey, label: dayLabelOf(programme, s.start), sessions: [] };
      out.push(day);
    }
    day.sessions.push(s);
  }
  return out;
}
