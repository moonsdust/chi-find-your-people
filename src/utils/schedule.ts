// Turns quiz answers into a schedule. Time slots are scored by how well their sessions match, and
// the best ones that don't clash are picked.
import type { ID, ProgrammeData } from "../types/programmeData";
import { authorNames, lookups, plural, roomName } from "./programme";
import { getContentTypeColor } from "./contentTypeColor";
import { FuzzyIndex } from "./fuzzy";
import { getTopicIndex, type Topic } from "./topics";
import { formatInConferenceTz, formatTimeRange } from "./trackDetails";

export type Pace = "relaxed" | "balanced" | "packed";

export interface QuizAnswers {
  topicIds: string[];
  // Empty means any type
  typeIds: ID[];
  // `YYYY-MM-DD` in conference time
  days: string[];
  pace: Pace;
  // Comma separated; typos are OK
  keywords: string;
}

// Most time slots per day for each pace
export const PACE_LIMIT: Record<Pace, number> = { relaxed: 2, balanced: 4, packed: Infinity };

export interface QuizOptions {
  topics: (Topic & { count: number })[];
  types: { id: ID; name: string; color: string }[];
  days: { key: string; label: string }[];
}

export interface PlannedSession {
  id: ID;
  title: string;
  typeName: string;
  color: string;
  authors: string[];
  abstract?: string;
}

export interface PlannedTimeslot {
  id: ID;
  name: string;
  room: string;
  floor?: string;
  start: number;
  end: number;
  dayKey: string;
  timeLabel: string;
  // e.g. "3 sessions on Accessibility & disability"
  reasons: string[];
  matches: PlannedSession[];
  // In programme order
  others: PlannedSession[];
  sessionCount: number;
  score: number;
}

export interface PlannedDay {
  key: string;
  label: string;
  timeslots: PlannedTimeslot[];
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

// Built once per programme

interface SessionIndex {
  ids: ID[];
  index: FuzzyIndex;
}
const sessionIndexCache = new WeakMap<ProgrammeData, SessionIndex>();

export function getSessionIndex(programme: ProgrammeData): SessionIndex {
  const hit = sessionIndexCache.get(programme);
  if (hit) return hit;
  const { timeslotNames } = lookups(programme);
  const sessions = programme.contents.filter((c) => !c.isBreak);
  const built = {
    ids: sessions.map((c) => c.id),
    index: new FuzzyIndex(
      sessions.map((c) => [
        { text: c.title, weight: 3 },
        { text: timeslotNames.get(c.id) ?? "", weight: 3 },
        { text: [...(c.keywords ?? []), ...(c.tags ?? [])].join(" "), weight: 2 },
        { text: c.abstract ?? "", weight: 0.5 },
      ]),
    ),
  };
  sessionIndexCache.set(programme, built);
  return built;
}

// Only topics, types and days that have time slots
export function getQuizOptions(programme: ProgrammeData): QuizOptions {
  const { contents, slots } = lookups(programme);
  const usedTypes = new Set<ID>();
  const days = new Map<string, { key: string; label: string; start: number }>();

  for (const timeslot of programme.sessions) {
    let hasContent = false;
    for (const id of timeslot.contentIds) {
      const c = contents.get(id);
      if (!c || c.isBreak) continue;
      hasContent = true;
      usedTypes.add(c.typeId);
    }
    const slot = slots.get(timeslot.timeSlotId);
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

export function buildSchedule(programme: ProgrammeData, answers: QuizAnswers): PlannedDay[] {
  const limit = PACE_LIMIT[answers.pace] ?? 4;
  const typeIds = new Set(answers.typeIds);
  const days = new Set(answers.days);
  const topicIndex = getTopicIndex(programme);
  const topicLabels = new Map(topicIndex.available.map((t) => [t.id, t.label]));
  const chosenTopics = answers.topicIds.filter((id) => topicLabels.has(id));

  // Keyword to content id to score (fuzzy, so "visulisation" still works)
  const keywords = parseKeywords(answers.keywords);
  const sessionIndex = keywords.length ? getSessionIndex(programme) : null;
  const keywordHits = keywords.map((k) => {
    const byId = new Map<ID, number>();
    if (sessionIndex) for (const [doc, s] of sessionIndex.index.search(k)) byId.set(sessionIndex.ids[doc], s);
    return byId;
  });

  const L = lookups(programme);
  const { contents, slots, types, floorOf } = L;

  const candidates: PlannedTimeslot[] = [];
  for (const timeslot of programme.sessions) {
    const slot = slots.get(timeslot.timeSlotId);
    if (!slot) continue;
    const dayKey = dayKeyOf(programme, slot.startDate);
    if (days.size > 0 && !days.has(dayKey)) continue;

    let score = 0;
    let sessionCount = 0;
    const perTopic = new Map<string, number>();
    const matchedWords = new Set<string>();
    const matches: (PlannedSession & { score: number })[] = [];
    const others: PlannedSession[] = [];
    const toSession = (c: (typeof programme.contents)[number]): PlannedSession => {
      const type = types.get(c.typeId);
      return {
        id: c.id,
        title: c.title,
        typeName: type?.displayName ?? type?.name ?? "Session",
        color: getContentTypeColor(c.typeId, type?.color),
        authors: authorNames(L, c),
        abstract: c.abstract,
      };
    };

    for (const id of timeslot.contentIds) {
      const c = contents.get(id);
      if (!c || c.isBreak) continue;
      sessionCount++;
      if (typeIds.size > 0 && !typeIds.has(c.typeId)) {
        others.push(toSession(c));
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
          s += ks * 1.5; // typed keywords count a bit more
          matchedWords.add(keywords[k]);
        }
      });
      if (s === 0) {
        others.push(toSession(c));
        continue;
      }

      score += s;
      matches.push({ ...toSession(c), score: s });
    }
    if (score === 0) continue;

    candidates.push({
      id: timeslot.id,
      name: timeslot.name,
      room: roomName(L, timeslot.roomId),
      floor: floorOf.get(timeslot.roomId),
      start: slot.startDate,
      end: slot.endDate,
      dayKey,
      timeLabel: formatTimeRange(programme, slot.startDate, slot.endDate),
      reasons: [
        ...[...perTopic]
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => `${plural(n, "session")} on ${topicLabels.get(id)}`),
        ...[...matchedWords].map((w) => `Mentions “${w}”`),
      ],
      matches: matches.sort((a, b) => b.score - a.score).map(({ score: _s, ...t }) => t),
      others,
      sessionCount,
      score,
    });
  }

  // Best first; skip clashes and full days
  candidates.sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen: PlannedTimeslot[] = [];
  const perDay = new Map<string, number>();
  for (const c of candidates) {
    if ((perDay.get(c.dayKey) ?? 0) >= limit) continue;
    if (chosen.some((o) => c.start < o.end && o.start < c.end)) continue;
    chosen.push(c);
    perDay.set(c.dayKey, (perDay.get(c.dayKey) ?? 0) + 1);
  }

  // Back into time order, grouped by day
  chosen.sort((a, b) => a.start - b.start);
  const out: PlannedDay[] = [];
  for (const s of chosen) {
    let day = out[out.length - 1];
    if (!day || day.key !== s.dayKey) {
      day = { key: s.dayKey, label: dayLabelOf(programme, s.start), timeslots: [] };
      out.push(day);
    }
    day.timeslots.push(s);
  }
  return out;
}

// Plain text for notes apps and sharing
export function scheduleToText(programme: ProgrammeData, days: PlannedDay[]): string {
  const name = programme.conference.shortName || "conference";
  const lines = [`My ${name} schedule`];
  for (const day of days) {
    lines.push("", `== ${day.label} ==`);
    for (const s of day.timeslots) {
      lines.push("", `${s.timeLabel}, ${s.room}${s.floor ? ` (${s.floor})` : ""}`, s.name);
      if (s.reasons.length) lines.push(`Why: ${s.reasons.join("; ")}`);
      if (s.matches.length) {
        lines.push("Sessions to catch:");
        for (const t of s.matches.slice(0, 20)) { // top 20 per time slot
          const by = t.authors.length
            ? `, ${t.authors.slice(0, 3).join(", ")}${t.authors.length > 3 ? " et al." : ""}`
            : "";
          lines.push(`  • ${t.title} (${t.typeName})${by}`);
        }
        const others = s.sessionCount - Math.min(s.matches.length, 20);
        if (others > 0) lines.push(`  + ${plural(others, "more session")} in this time slot`);
      }
    }
  }
  return lines.join("\n");
}

// Saved items as days of time slots, so they can be shown and exported like a planned schedule.
// A whole saved time slot lists all its sessions; otherwise only the added sessions.
export function buildSavedSchedule(programme: ProgrammeData, saved: { timeslots: ID[]; sessions: { sessionId: ID; timeslotId: ID }[] }): PlannedDay[] {
  const L = lookups(programme);
  const { contents, timeslots, slots, types, floorOf } = L;
  const toSession = (c: (typeof programme.contents)[number]): PlannedSession => {
    const type = types.get(c.typeId);
    return {
      id: c.id,
      title: c.title,
      typeName: type?.displayName ?? type?.name ?? "Session",
      color: getContentTypeColor(c.typeId, type?.color),
      authors: authorNames(L, c),
      abstract: c.abstract,
    };
  };

  // Time slot id to session ids (null means the whole time slot)
  const picked = new Map<ID, Set<ID> | null>();
  for (const id of saved.timeslots) picked.set(id, null);
  for (const { sessionId, timeslotId } of saved.sessions) {
    const set = picked.get(timeslotId);
    if (set === null) continue;
    picked.set(timeslotId, (set ?? new Set<ID>()).add(sessionId));
  }

  const list: PlannedTimeslot[] = [];
  for (const [id, sessionIds] of picked) {
    const timeslot = timeslots.get(id);
    const slot = timeslot && slots.get(timeslot.timeSlotId);
    if (!timeslot || !slot) continue; // no longer in the programme
    const sessions = timeslot.contentIds
      .map((cid) => contents.get(cid))
      .filter((c) => c !== undefined && !c.isBreak && (sessionIds === null || sessionIds.has(c.id)))
      .map((c) => toSession(c!));
    if (sessionIds !== null && sessions.length === 0) continue;
    list.push({
      id: timeslot.id,
      name: timeslot.name,
      room: roomName(L, timeslot.roomId),
      floor: floorOf.get(timeslot.roomId),
      start: slot.startDate,
      end: slot.endDate,
      dayKey: dayKeyOf(programme, slot.startDate),
      timeLabel: formatTimeRange(programme, slot.startDate, slot.endDate),
      reasons: [],
      matches: sessions,
      others: [],
      sessionCount: timeslot.contentIds.filter((cid) => !contents.get(cid)?.isBreak).length,
      score: 0,
    });
  }

  list.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  const out: PlannedDay[] = [];
  for (const s of list) {
    let day = out[out.length - 1];
    if (!day || day.key !== s.dayKey) {
      day = { key: s.dayKey, label: dayLabelOf(programme, s.start), timeslots: [] };
      out.push(day);
    }
    day.timeslots.push(s);
  }
  return out;
}
