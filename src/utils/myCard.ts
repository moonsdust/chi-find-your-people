// "My card", kept in localStorage like saved people and the schedule
import type { BridgeDesign } from "../components/saved/bridgeDots";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-my-card-v1";

export interface MyCard {
  name: string;
  // e.g. "Designing maps for blind travellers"
  interest: string;
  // Optional, e.g. "Carnegie Mellon University"
  affiliation: string;
  // Up to MAX_CARD_TOPICS
  topicIds: string[];
  // Optional
  link: string;
  // Index into the `.pcard.look-*` classes (0 to 4)
  look: number;
  bridge: BridgeDesign;
}

export const MAX_CARD_TOPICS = 3;
// Longest values that fit on a card
export const CARD_NAME_MAX = 40;
export const CARD_AFFILIATION_MAX = 60;
export const CARD_INTEREST_MAX = 120;

// Same order as the `.pcard.look-*` classes
export const CARD_LOOKS = ["Light blue", "White", "Cream", "Navy", "Sky blue"];

export const emptyCard = (): MyCard => ({
  name: "",
  interest: "",
  affiliation: "",
  topicIds: [],
  link: "",
  look: 0,
  bridge: { type: 0, height: 1, spacing: 5 },
});

export function loadCard(): MyCard {
  const stored = loadJSON<Partial<MyCard>>(STORAGE_KEY);
  return { ...emptyCard(), ...(stored ?? {}) };
}

export const saveCard = (card: MyCard) => saveJSON(STORAGE_KEY, card);

// e.g. "https://www.linkedin.com/in/emilyzsu/" to "linkedin.com/in/emilyzsu"
export const linkLabel = (link: string) =>
  link
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");

// Empty, or something.something
export const isLinkOk = (link: string) => {
  const l = linkLabel(link);
  return l === "" || /^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/.test(l);
};
