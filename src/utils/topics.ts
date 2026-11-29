// Topics offered in the schedule quiz.
//
// The programme's "tracks" are venue types (Papers, Posters, Workshops…) and its
// keyword fields are empty, so topics are found by looking for these terms in each
// talk's title, session name and abstract. Term rules:
//   - a term matches the start of a word: "accessib" finds "accessible", "accessibility"
//   - a term starting with "=" must be the whole word: "=art" finds "art" but not "artifact"
//   - multi-word terms must appear together: "older adult"
// Topics with very few matching talks are hidden automatically.
import type { ID, ProgrammeData } from "../types/programmeData";
import { lookups } from "./programme";
import { normalize } from "./fuzzy";

export interface Topic {
  id: string;
  label: string;
  terms: string[];
}

export const TOPICS: Topic[] = [
  { id: "accessibility", label: "Accessibility & disability", terms: ["accessib", "disabilit", "disabled", "blind", "low vision", "deaf", "hard of hearing", "screen reader", "wheelchair", "neurodivers", "autis", "adhd", "dyslexi", "aphasia", "sign language"] },
  { id: "ai", label: "AI & large language models", terms: ["=llm", "=llms", "large language model", "generative ai", "=genai", "chatgpt", "=gpt", "machine learning", "artificial intelligence", "=ai"] },
  { id: "agents", label: "AI agents & chatbots", terms: ["=agent", "=agents", "agentic", "chatbot", "conversational", "voice assistant"] },
  { id: "human-ai", label: "Human-AI collaboration", terms: ["human ai", "ai assist", "ai support", "copilot", "co creat", "mixed initiative", "ai collaborat", "collaborating with ai", "ai partner"] },
  { id: "trust", label: "Trust, explainability & fairness", terms: ["explainab", "=xai", "=trust", "trustworth", "fairness", "algorithmic bias", "transparen", "accountab", "interpretab"] },
  { id: "ethics", label: "Ethics, policy & dark patterns", terms: ["ethic", "dark pattern", "deceptive design", "regulat", "responsible ai", "governance"] },
  { id: "privacy", label: "Privacy & security", terms: ["privacy", "security", "surveillance", "password", "authenticat", "phishing", "scam"] },
  { id: "misinfo", label: "Misinformation & deepfakes", terms: ["misinformation", "disinformation", "deepfake", "fact check", "fake news", "conspirac"] },
  { id: "health", label: "Health & healthcare", terms: ["health", "clinic", "patient", "medical", "hospital", "caregiv", "diagnos", "therap"] },
  { id: "wellbeing", label: "Mental health & wellbeing", terms: ["mental health", "wellbeing", "well being", "=stress", "anxiety", "depress", "mindful", "loneli"] },
  { id: "aging", label: "Older adults & aging", terms: ["older adult", "aging", "ageing", "elderly", "dementia"] },
  { id: "children", label: "Children, teens & families", terms: ["child", "=kids", "teen", "adolescen", "parent", "famil", "youth"] },
  { id: "education", label: "Education & learning", terms: ["educat", "learner", "student", "teach", "classroom", "tutor", "literacy"] },
  { id: "vis", label: "Data visualization", terms: ["visualiz", "visualis", "=chart", "=charts", "dashboard", "infographic"] },
  { id: "xr", label: "VR, AR & mixed reality", terms: ["virtual reality", "=vr", "augmented reality", "=ar", "mixed reality", "=xr", "immersive", "metaverse", "headset"] },
  { id: "haptics", label: "Haptics & touch", terms: ["haptic", "tactile", "vibrotactile", "thermal", "=touch"] },
  { id: "wearables", label: "Wearables & on-body tech", terms: ["wearable", "smartwatch", "on body", "e textile", "smart glasses"] },
  { id: "input", label: "Gesture, gaze & input", terms: ["gesture", "=gaze", "eye tracking", "text entry", "=typing", "keyboard", "pointing", "interaction technique", "touchscreen"] },
  { id: "sound", label: "Sound, music & voice", terms: ["=sound", "=sounds", "=music", "musical", "=audio", "sonific", "=voice", "speech"] },
  { id: "games", label: "Games & play", terms: ["=game", "=games", "gaming", "=play", "playful", "player", "gamif"] },
  { id: "creativity", label: "Creativity & art", terms: ["creativ", "=art", "=arts", "artist", "artwork", "drawing", "sketch", "storytell", "poetry"] },
  { id: "writing", label: "Writing & reading", terms: ["writing", "=writer", "=writers", "=reading", "authoring"] },
  { id: "fabrication", label: "Fabrication & making", terms: ["fabricat", "3d print", "maker", "prototyp", "circuit", "=pcb", "=craft", "crafting", "textile", "shape changing"] },
  { id: "robots", label: "Robots & drones", terms: ["robot", "=drone", "=drones", "=hri", "human robot"] },
  { id: "mobility", label: "Cars & mobility", terms: ["vehicle", "=driver", "=drivers", "driving", "=car", "=cars", "pedestrian", "automotive"] },
  { id: "social", label: "Social media & online communities", terms: ["social media", "online communit", "=reddit", "tiktok", "youtube", "=twitter", "instagram", "content moderat", "influencer", "content creator"] },
  { id: "work", label: "Work & productivity", terms: ["workplace", "=worker", "=workers", "productiv", "remote work", "=meeting", "=meetings", "crowdwork", "crowdsourc", "gig work", "knowledge work"] },
  { id: "programming", label: "Programming & developer tools", terms: ["programm", "developer", "software engineer", "computational notebook", "debug", "code generation"] },
  { id: "sustainability", label: "Sustainability & climate", terms: ["sustainab", "climate", "=energy", "environmental", "ecolog", "carbon"] },
  { id: "identity", label: "Gender, identity & inclusion", terms: ["gender", "lgbtq", "=queer", "racial", "=race", "inclusi", "marginaliz", "feminis", "decolonial"] },
  { id: "culture", label: "Culture & heritage", terms: ["cultur", "heritage", "museum", "indigenous", "global south"] },
  { id: "civic", label: "Civic tech & politics", terms: ["civic", "politic", "democra", "government", "public sector", "activis", "=voting", "election"] },
  { id: "more-than-human", label: "More-than-human & nature", terms: ["more than human", "multispecies", "=animal", "=animals", "=plant", "=plants", "=nature"] },
  { id: "design-methods", label: "Design methods", terms: ["co design", "participatory", "speculative", "design fiction", "research through design", "design method", "autoethnograph"] },
  { id: "personal-data", label: "Personal data & sensing", terms: ["personal informatics", "self track", "quantified self", "personal data", "physiological", "biosignal"] },
  { id: "mobile", label: "Mobile & smart homes", terms: ["smartphone", "mobile app", "mobile device", "notification", "ubiquitous", "=iot", "internet of things", "smart home"] },
  { id: "everyday", label: "Food, sleep & home life", terms: ["=sleep", "=food", "=eating", "cooking", "domestic", "household"] },
];

/** Topics with fewer strong matches than this are hidden in the quiz. */
const MIN_TALKS = 5;

/** A topic found in the title or session name counts this much; in the abstract only, 1. */
export const STRONG = 3;

export interface TermIndex {
  /** content id -> topic id -> score (STRONG or 1) */
  scores: Map<ID, Map<string, number>>;
  /** topic id -> talks matching in title or session name */
  strongCounts: Map<string, number>;
  /** topic id -> talks matching anywhere (incl. abstract) */
  anyCounts: Map<string, number>;
}

export interface TopicIndex extends TermIndex {
  /** Topics worth offering, with how many talks mention them in title or session name */
  available: (Topic & { count: number })[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One regex per topic, e.g. / (?:accessib|blind |…)/ run over " normalized text " */
const topicPattern = (t: Topic) =>
  new RegExp(
    " (?:" +
      t.terms
        .map((term) => (term.startsWith("=") ? escape(normalize(term.slice(1))) + " " : escape(normalize(term))))
        .join("|") +
      ")",
  );

const termCache = new Map<Topic[], WeakMap<ProgrammeData, TermIndex>>();

/** Match a list of topics (or any term lists) against every talk. Cached per programme. */
export function getTermIndex(programme: ProgrammeData, list: Topic[]): TermIndex {
  let perList = termCache.get(list);
  if (!perList) termCache.set(list, (perList = new WeakMap()));
  const hit = perList.get(programme);
  if (hit) return hit;

  const patterns = list.map((t) => [t, topicPattern(t)] as const);
  const { sessionNames } = lookups(programme);

  const scores = new Map<ID, Map<string, number>>();
  const counts = new Map<string, number>();
  const anyCounts = new Map<string, number>();
  for (const c of programme.contents) {
    if (c.isBreak) continue;
    const strong = ` ${normalize(`${c.title} ${sessionNames.get(c.id) ?? ""}`)} `;
    const weak = ` ${normalize(c.abstract ?? "")} `;
    const m = new Map<string, number>();
    for (const [t, re] of patterns) {
      if (re.test(strong)) {
        m.set(t.id, STRONG);
        counts.set(t.id, (counts.get(t.id) ?? 0) + 1);
      } else if (re.test(weak)) {
        m.set(t.id, 1);
      } else {
        continue;
      }
      anyCounts.set(t.id, (anyCounts.get(t.id) ?? 0) + 1);
    }
    if (m.size) scores.set(c.id, m);
  }

  const index = { scores, strongCounts: counts, anyCounts };
  perList.set(programme, index);
  return index;
}

const topicCache = new WeakMap<ProgrammeData, TopicIndex>();

export function getTopicIndex(programme: ProgrammeData): TopicIndex {
  const hit = topicCache.get(programme);
  if (hit) return hit;
  const terms = getTermIndex(programme, TOPICS);
  const counts = terms.strongCounts;

  let available = TOPICS.map((t) => ({ ...t, count: counts.get(t.id) ?? 0 })).filter((t) => t.count >= MIN_TALKS);
  // Small or test programmes: fall back to any topic with at least one strong match
  if (available.length < 6) available = TOPICS.map((t) => ({ ...t, count: counts.get(t.id) ?? 0 })).filter((t) => t.count > 0);
  available.sort((a, b) => a.label.localeCompare(b.label));

  const index = { ...terms, available };
  topicCache.set(programme, index);
  return index;
}
