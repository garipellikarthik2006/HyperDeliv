export function levenshtein(a, b) {
  const s = String(a || "").toLowerCase();
  const t = String(b || "").toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = new Array(t.length + 1);
  const curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

/**
 * Returns { matched, exact, score } where score is higher for better matches (0..100).
 */
export function fuzzyScoreText(rawQuery, ...fields) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return { matched: true, exact: true, score: 1 };

  const combined = fields
    .map((f) => String(f || "").trim().toLowerCase())
    .filter(Boolean)
    .join(" ");
  if (!combined) return { matched: false, exact: false, score: 0 };

  if (combined.includes(q)) {
    const primary = String(fields[0] || "").toLowerCase();
    const startsWith = primary.startsWith(q);
    return { matched: true, exact: true, score: startsWith ? 100 : 88 };
  }

  const queryTokens = q.split(/\s+/).filter(Boolean);
  const targetTokens = combined.split(/[^a-z0-9]+/).filter(Boolean);
  if (targetTokens.length === 0) return { matched: false, exact: false, score: 0 };

  let totalScore = 0;
  let allMatched = true;

  for (const qt of queryTokens) {
    let best = 0;
    const maxDist = qt.length <= 3 ? 1 : qt.length <= 6 ? 2 : 3;

    for (const tt of targetTokens) {
      if (tt === qt) {
        best = Math.max(best, 92);
        break;
      }
      if (tt.startsWith(qt) || (qt.length >= 3 && tt.includes(qt))) {
        best = Math.max(best, 78);
        continue;
      }
      if (Math.abs(tt.length - qt.length) <= maxDist) {
        const dist = levenshtein(qt, tt);
        if (dist <= maxDist) {
          const sim = 1 - dist / Math.max(qt.length, tt.length);
          best = Math.max(best, Math.round(sim * 74));
        }
      }
      // Prefix fuzzy check (e.g. "biryn" vs "biryani")
      if (qt.length >= 3 && tt.length > qt.length) {
        const prefixDist = levenshtein(qt, tt.slice(0, qt.length + 1));
        if (prefixDist <= Math.min(2, maxDist)) {
          best = Math.max(best, 62 - prefixDist * 8);
        }
      }
    }

    if (best < 36) {
      allMatched = false;
    } else {
      totalScore += best;
    }
  }

  if (!allMatched) return { matched: false, exact: false, score: 0 };
  return {
    matched: true,
    exact: false,
    score: Math.round(totalScore / queryTokens.length),
  };
}
