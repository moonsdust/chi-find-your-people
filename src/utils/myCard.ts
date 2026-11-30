// "My card": the card someone makes about themselves to show people at the conference.
// Kept in this browser's localStorage, like the saved people and schedule.
import type { BridgeDesign } from "../components/saved/bridgeDots";
import { loadJSON, saveJSON } from "./share";

const STORAGE_KEY = "chi-my-card-v1";

export interface MyCard {
  name: string;
  /** In their own words, e.g. "Designing maps for blind travellers" */
  interest: string;
  /** Where they work or study, e.g. "Carnegie Mellon University" (optional) */
  affiliation: string;
  /** Topic ids from the map (up to MAX_CARD_TOPICS) */
  topicIds: string[];
  /** Optional: their website, LinkedIn and so on */
  link: string;
  /** Card colour: one of the people cards' colour schemes (.pcard.look-0 to look-4) */
  look: number;
  bridge: BridgeDesign;
}

/** Topics that fit on a card */
export const MAX_CARD_TOPICS = 3;
/** Longest name, affiliation and interest that fit on a card */
export const CARD_NAME_MAX = 40;
export const CARD_AFFILIATION_MAX = 60;
export const CARD_INTEREST_MAX = 120;

/** The colour choices, in the same order as the .pcard.look-* classes */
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

/** "https://www.linkedin.com/in/ana/" -> "linkedin.com/in/ana", for showing on the card */
export const linkLabel = (link: string) =>
  link
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");

/** A link is fine if it's empty, or looks like a web address (something.something) */
export const isLinkOk = (link: string) => {
  const l = linkLabel(link);
  return l === "" || /^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/.test(l);
};
