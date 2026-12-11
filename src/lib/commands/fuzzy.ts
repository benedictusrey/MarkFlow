// The scorer behind the command palette and quick open. A query is split at spaces; every word must match,
// as a run of characters in order, somewhere in the text. Word starts, runs and exact word prefixes score high.

export interface Match {
  score: number;
  /** Indexes in the text of the characters that matched. */
  positions: number[];
}

const isSep = (c: string) => /[\s/\\._\-–—…()[\]:]/.test(c);

/** Best placement of `word` as an in-order subsequence of `text` (both lower case) and what it scores. */
function matchWord(word: string, lower: string, text: string): Match | null {
  const n = lower.length;
  const m = word.length;
  if (m === 0) return { score: 0, positions: [] };
  const boundary = (i: number) => i === 0 || isSep(text[i - 1]!) || (/[a-z]/.test(text[i - 1]!) && /[A-Z]/.test(text[i]!));
  const NEG = -1e9;
  // best[j][i]: best score with word[j] matched at text[i].
  const best: number[][] = [];
  const from: number[][] = [];
  for (let j = 0; j < m; j++) {
    best.push(new Array<number>(n).fill(NEG));
    from.push(new Array<number>(n).fill(-1));
    // Best of the earlier row at or before k, with a gap penalty folded in as we sweep right.
    let run = NEG;
    let runAt = -1;
    for (let i = 0; i < n; i++) {
      if (j > 0 && i >= 2) {
        // Candidate previous matches end at i-2 or earlier (i-1 is the consecutive case, handled below).
        const cand = best[j - 1]![i - 2]!;
        run = run === NEG ? NEG : run - 1;
        if (cand > NEG && cand >= run) {
          run = cand;
          runAt = i - 2;
        }
      }
      if (lower[i] !== word[j]) continue;
      let bonus = 1;
      if (boundary(i)) bonus += 8;
      if (i === 0) bonus += 2;
      if (j === 0) {
        best[j]![i] = bonus - Math.min(i, 6) * 0.3;
        continue;
      }
      let s = NEG;
      let f = -1;
      const prev = best[j - 1]![i - 1];
      if (i >= 1 && prev !== undefined && prev > NEG) {
        s = prev + bonus + 5;
        f = i - 1;
      }
      if (run > NEG && run + bonus > s) {
        s = run + bonus;
        f = runAt;
      }
      best[j]![i] = s;
      from[j]![i] = f;
    }
  }
  let end = -1;
  let top = NEG;
  for (let i = 0; i < n; i++) {
    if (best[m - 1]![i]! > top) {
      top = best[m - 1]![i]!;
      end = i;
    }
  }
  if (end < 0 || top <= NEG) return null;
  const positions: number[] = [];
  for (let j = m - 1, i = end; j >= 0; j--) {
    positions.unshift(i);
    i = from[j]![i]!;
  }
  let score = top;
  // The word is a whole prefix of a word of the text: the strongest signal there is.
  const first = positions[0]!;
  if (positions.every((p, k) => p === first + k) && boundary(first)) score += 12;
  return { score, positions };
}

/** Score `query` against `text`; null when some word of the query does not match. An empty query matches everything with 0. */
export function scoreText(query: string, text: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { score: 0, positions: [] };
  const lower = text.toLowerCase();
  let score = 0;
  const positions = new Set<number>();
  for (const w of words) {
    const m = matchWord(w, lower, text);
    if (!m) return null;
    score += m.score;
    m.positions.forEach((p) => positions.add(p));
  }
  // Shorter texts first among equals.
  score -= text.length * 0.01;
  return { score, positions: [...positions].sort((a, b) => a - b) };
}

export interface Ranked<T> {
  item: T;
  score: number;
  positions: number[];
  index: number;
}

/**
 * The items that match `query`, best first (ties keep the input order). With `primary`, the query is also tried
 * against that shorter text (a file's name) and a hit there counts extra. `positions` refer to `text(item)`.
 */
export function rank<T>(query: string, items: readonly T[], text: (item: T) => string, primary?: (item: T) => string): Array<Ranked<T>> {
  const out: Array<Ranked<T>> = [];
  items.forEach((item, index) => {
    const full = text(item);
    const m = scoreText(query, full);
    if (!m) return;
    let { score } = m;
    if (primary && query.trim()) {
      const p = primary(item);
      if (scoreText(query, p)) score += 20;
    }
    out.push({ item, score, positions: m.positions, index });
  });
  if (query.trim()) out.sort((a, b) => b.score - a.score || a.index - b.index);
  return out;
}
