'use strict';
// Linking runsheet items to ShowCue cues. Pure functions, unit tested.
//
// Each item ends up with item.cues = [{ id, number, name, list, how }] where `how` is
//   'sheet'  – from the runsheet's Cue column
//   'manual' – set on the Link screen (overrides everything else for that item)
//   'auto'   – suggested by matching names (only for items with neither of the above)

const normNum = s => String(s || '').trim().toLowerCase().replace(/^q\s*/, '');

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'on', 'in', 'for', 'with', 'cue', 'q', 'go', 'start', 'stop', 'fade']);
function words(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w && !STOP.has(w));
}

// 0..1 similarity between a runsheet title and a cue name
function nameScore(a, b) {
  const A = words(a), B = words(b);
  if (!A.length || !B.length) return 0;
  const sa = A.join(' '), sb = B.join(' ');
  if (sa === sb) return 1;
  const setB = new Set(B);
  const common = A.filter(w => setB.has(w)).length;
  let score = (2 * common) / (A.length + B.length); // Dice coefficient
  if (sa.length >= 4 && sb.length >= 4 && (sa.includes(sb) || sb.includes(sa))) score = Math.max(score, 0.8);
  // "Pre-show music" vs "Preshow music"
  const ca = A.join(''), cb = B.join('');
  if (ca === cb) score = Math.max(score, 0.95);
  else if (ca.length >= 5 && cb.length >= 5 && (ca.includes(cb) || cb.includes(ca))) score = Math.max(score, 0.75);
  return score;
}

// "B06, B07" / "B06 & B07" / "12 / 13" -> ['b06','b07']
function splitCueRefs(text) {
  return String(text || '').split(/\s*(?:,|;|\/|&|\+|\band\b|\s)\s*/i).map(normNum).filter(Boolean);
}

const short = c => ({ id: c.id, number: c.number, name: c.name, list: c.list });

/**
 * @param {Array} items     runsheet items (need id, title, cueText)
 * @param {Array} cues      ShowCue catalog: [{id, number, name, type, list, top}]
 * @param {Object} manual   itemId -> [{id, number}] (empty array = deliberately no cue)
 * @param {Object} opts     { autoMatch: true, threshold: 0.6 }
 * @returns {{ links: Object<itemId, Array>, unlinkedCues: Array, missing: Array }}
 *   missing: cue numbers typed in the sheet that ShowCue doesn't have
 */
function linkCues(items, cues, manual = {}, opts = {}) {
  const autoMatch = opts.autoMatch !== false;
  const threshold = opts.threshold || 0.6;
  cues = cues || [];
  const byId = new Map(cues.map(c => [c.id, c]));
  const byNum = new Map();
  for (const c of cues) {
    const n = normNum(c.number);
    if (n && !byNum.has(n)) byNum.set(n, c); // first list wins if numbers repeat across lists
  }
  const links = {};
  const missing = [];
  const used = new Set();

  // 1. manual links, then the sheet's cue column
  for (const it of items) {
    const m = manual[it.id];
    if (Array.isArray(m)) {
      links[it.id] = m.map(ref => {
        const c = (ref.id && byId.get(ref.id)) || (ref.number && byNum.get(normNum(ref.number)));
        return c ? { ...short(c), how: 'manual' } : null;
      }).filter(Boolean);
    } else if (it.cueText) {
      links[it.id] = [];
      for (const ref of splitCueRefs(it.cueText)) {
        const c = byNum.get(ref);
        if (c) links[it.id].push({ ...short(c), how: 'sheet' });
        else missing.push({ item: it.id, title: it.title, ref });
      }
    }
    for (const l of links[it.id] || []) used.add(l.id);
  }

  // 2. suggestions by name, in running order, for items still without a link
  if (autoMatch && cues.length) {
    let lastCueIdx = -1; // keep suggestions in the same order as the cue list where possible
    const order = new Map(cues.map((c, i) => [c.id, i]));
    for (const it of items) {
      if (links[it.id]) {
        const idxs = links[it.id].map(l => order.get(l.id)).filter(i => i !== undefined);
        if (idxs.length) lastCueIdx = Math.max(lastCueIdx, ...idxs);
        continue;
      }
      let best = null, bestScore = 0;
      cues.forEach((c, i) => {
        if (used.has(c.id) || !c.name) return;
        let s = nameScore(it.title, c.name);
        if (i < lastCueIdx) s -= 0.15; // prefer cues later in ShowCue's order
        if (s > bestScore) { bestScore = s; best = c; }
      });
      if (best && bestScore >= threshold) {
        links[it.id] = [{ ...short(best), how: 'auto', score: Math.round(bestScore * 100) / 100 }];
        used.add(best.id);
        lastCueIdx = Math.max(lastCueIdx, order.get(best.id));
      }
    }
  }

  const unlinkedCues = cues.filter(c => !used.has(c.id)).map(short);
  return { links, unlinkedCues, missing };
}

/**
 * Which runsheet item should become current when ShowCue fires a cue?
 * Looks forward from the current item first; only looks back if allowBack.
 * Returns the index, or -1 when the cue isn't linked to anything (or links to the current item).
 */
function itemForCue(items, links, cue, currentIndex, allowBack = false) {
  const matches = l => (cue.id && l.id === cue.id) || (!cue.id && normNum(l.number) === normNum(cue.number));
  const hit = i => (links[items[i].id] || []).some(matches);
  if (currentIndex >= 0 && currentIndex < items.length && hit(currentIndex)) return -1;
  for (let i = currentIndex + 1; i < items.length; i++) if (hit(i)) return i;
  if (allowBack) for (let i = currentIndex - 1; i >= 0; i--) if (hit(i)) return i;
  return -1;
}

module.exports = { linkCues, itemForCue, nameScore, splitCueRefs, normNum };
