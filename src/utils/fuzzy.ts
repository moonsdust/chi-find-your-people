// Small fuzzy search for the main search bar, the sidebar search and the quiz.
// A query word matches an indexed word when it's the same ("vr"), its start ("access" for
// "accessibility") or a near typo ("visulization"). Every query word must match.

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

const allowedTypos = (len: number) => (len < 5 ? 0 : len < 8 ? 1 : 2);

// Edit distance, with swapped letters counting as one. Gives up past `max`.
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
  // e.g. title 3, abstract 1
  weight: number;
}

export interface SearchOptions {
  // Lets "access" match "accessibility". Default true.
  prefix?: boolean;
  // Default true. Only checked in fields with weight 1 or more.
  typos?: boolean;
  // Lets the last query word be a short prefix, for live search. Default false.
  typing?: boolean;
}

export class FuzzyIndex {
  // word to (document to best field weight)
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

  // Document to score. Higher is better.
  search(query: string, opts: SearchOptions = {}): Map<number, number> {
    const { prefix = true, typos = true, typing = false } = opts;
    const tokens = tokenize(query);
    let result: Map<number, number> | null = null;

    tokens.forEach((token, ti) => {
      const isLast = ti === tokens.length - 1;
      const hits = new Map<number, number>();
      const add = (word: string, quality: number, fuzzy = false) => {
        for (const [doc, weight] of this.words.get(word)!) {
          if (fuzzy && weight < 1) continue; // no typo matching in low weight fields like abstracts
          const s = quality * weight;
          if ((hits.get(doc) ?? 0) < s) hits.set(doc, s);
        }
      };

      if (this.words.has(token)) add(token, 1);

      // For prefixes, binary search the sorted words, then walk forward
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

      const max = allowedTypos(token.length);
      if (typos && max > 0) {
        for (const word of this.sorted) {
          if (word === token || Math.abs(word.length - token.length) > max) continue;
          if (withinEdits(word, token, max)) add(word, 0.6, true);
        }
      }

      // Keep documents found by every word, adding up scores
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
