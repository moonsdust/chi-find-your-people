// Small fuzzy search used by the main search bar, the sidebar search and the quiz.
//
// Text is split into words and stored in an index (word -> documents). A query
// word matches an indexed word when it is:
//   - exactly the same               ("vr"      -> "vr")
//   - the start of it                ("access"  -> "accessibility")
//   - a near-miss typo (fuzzy)       ("visulization" -> "visualization")
// Every query word has to match for a document to count ("older adults").

/** Lowercase, strip accents and punctuation. */
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const tokenize = (s: string) => {
  const n = normalize(s);
  return n ? n.split(" ") : [];
};

/** How many typos to allow for a word of this length. */
const allowedTypos = (len: number) => (len < 5 ? 0 : len < 8 ? 1 : 2);

/** Edit distance between a and b (with swapped letters counting as one), giving up past `max`. */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length] <= max;
}

export interface Field {
  text: string;
  /** How much a match here counts, e.g. title 3, abstract 1. */
  weight: number;
}

export interface SearchOptions {
  /** Allow "access" to match "accessibility". Default true. */
  prefix?: boolean;
  /** Allow typos. Default true. Typos are only checked in fields with weight >= 1. */
  typos?: boolean;
  /** Let the last query word be a short prefix (for search-as-you-type). Default false. */
  typing?: boolean;
}

export class FuzzyIndex {
  /** word -> (document -> best field weight) */
  private words = new Map<string, Map<number, number>>();
  private sorted: string[] = [];

  constructor(docs: Field[][]) {
    docs.forEach((fields, doc) => {
      for (const { text, weight } of fields) {
        for (const w of tokenize(text)) {
          let m = this.words.get(w);
          if (!m) this.words.set(w, (m = new Map()));
          if ((m.get(doc) ?? 0) < weight) m.set(doc, weight);
        }
      }
    });
    this.sorted = [...this.words.keys()].sort();
  }

  /** Returns document -> score. Higher = better match. */
  search(query: string, opts: SearchOptions = {}): Map<number, number> {
    const { prefix = true, typos = true, typing = false } = opts;
    const tokens = tokenize(query);
    let result: Map<number, number> | null = null;

    tokens.forEach((token, ti) => {
      const isLast = ti === tokens.length - 1;
      const hits = new Map<number, number>();
      const add = (word: string, quality: number, fuzzy = false) => {
        for (const [doc, weight] of this.words.get(word)!) {
          if (fuzzy && weight < 1) continue; // no typo matching in low-weight fields (abstracts)
          const s = quality * weight;
          if ((hits.get(doc) ?? 0) < s) hits.set(doc, s);
        }
      };

      // exact
      if (this.words.has(token)) add(token, 1);

      // prefix: binary search the sorted word list, then walk forward
      const prefixOk = prefix && (token.length >= 3 || (typing && isLast));
      if (prefixOk) {
        let lo = 0;
        let hi = this.sorted.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (this.sorted[mid] < token) lo = mid + 1;
          else hi = mid;
        }
        for (let i = lo; i < this.sorted.length && this.sorted[i].startsWith(token); i++) {
          if (this.sorted[i] !== token) add(this.sorted[i], 0.8);
        }
      }

      // typos
      const max = allowedTypos(token.length);
      if (typos && max > 0) {
        for (const word of this.sorted) {
          if (word === token || Math.abs(word.length - token.length) > max) continue;
          if (withinEdits(word, token, max)) add(word, 0.6, true);
        }
      }

      // every query word must match: keep documents found by all words, adding up scores
      if (result === null) {
        result = hits;
      } else {
        const next = new Map<number, number>();
        for (const [doc, s] of result) {
          const h = hits.get(doc);
          if (h !== undefined) next.set(doc, s + h);
        }
        result = next;
      }
    });

    return result ?? new Map();
  }
}
