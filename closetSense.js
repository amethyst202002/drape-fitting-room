// closetSense.js — knows what's in My Closet: each piece's kind and colour (read once from its picture),
// heads-ups when a new piece is close to ones she owns, and closet pieces that go with a new piece.
// No import/export — global script scope (see build.js).

const TRAITS_VERSION = 1;
const NEUTRAL_FAMILIES = ['black', 'white', 'cream', 'beige', 'grey', 'navy'];
// Kinds that are close enough to count as "the same thing" in a heads-up
const SAME_KIND_GROUPS = [
  ['sweater', 'cardigan', 'hoodie', 'sweatshirt'],
  ['t-shirt', 'top', 'blouse', 'shirt'],
  ['jacket', 'coat', 'blazer'],
  ['trousers', 'jeans', 'leggings'],
  ['hijab', 'scarf'],
  ['sneakers', 'shoes', 'flats'],
  ['dress', 'abaya', 'jumpsuit'],
];
const KIND_PLURALS = { 'dress':'dresses', 'shoes':'pairs of shoes', 'sneakers':'pairs of sneakers', 'heels':'pairs of heels', 'boots':'pairs of boots',
  'sandals':'pairs of sandals', 'flats':'pairs of flats', 'trousers':'pairs of trousers', 'jeans':'pairs of jeans', 'shorts':'pairs of shorts',
  'leggings':'pairs of leggings', 'earrings':'pairs of earrings', 'sunglasses':'pairs of sunglasses', 'watch':'watches', 'other':'pieces' };

function kindPlural(type) { return KIND_PLURALS[type] || (type + 's'); }

function hasTraits(item) { return !!(item && item.traits && item.traits.v === TRAITS_VERSION && item.traits.family); }

// ---- colour closeness (CIE Lab, simple ΔE76) ----
function hexToLab(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const r = lin((n >> 16) & 255), g = lin((n >> 8) & 255), b = lin(n & 255);
  const f = (t) => t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function colourClose(a, b) {
  if (!a || !b || a.family === 'multicolour' || b.family === 'multicolour') return false;
  if (a.family === b.family) return true;
  const la = hexToLab(a.hex), lb = hexToLab(b.hex);
  if (!la || !lb) return false;
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]) < 14;
}

function sameKind(a, b) {
  if (!a || !b) return false;
  if (a.type !== 'other' && a.type === b.type) return true;
  return SAME_KIND_GROUPS.some(g => g.indexOf(a.type) !== -1 && g.indexOf(b.type) !== -1);
}

// What she already owns that is like this piece: same kind and close colour, and how many other pieces share its colour
function closetRepeats(piece, closet) {
  if (!hasTraits(piece)) return { same: [], colourMates: [] };
  const owned = (closet || []).filter(i => i.owned && i.id !== piece.id && hasTraits(i));
  const same = owned.filter(i => sameKind(piece.traits, i.traits) && colourClose(piece.traits, i.traits));
  const neutral = NEUTRAL_FAMILIES.indexOf(piece.traits.family) !== -1 || piece.traits.family === 'multicolour';
  const colourMates = neutral ? [] : owned.filter(i => same.indexOf(i) === -1 && colourClose(piece.traits, i.traits));
  return { same, colourMates };
}

// The heads-up line, or '' when there's nothing worth saying
function headsUpText(piece, closet) {
  const { same, colourMates } = closetRepeats(piece, closet);
  const t = piece.traits || {};
  if (same.length) {
    const kinds = same.length === 1 ? (t.type === 'other' ? 'piece' : t.type) : kindPlural(t.type);
    return 'You already own ' + (same.length === 1 ? 'a ' : same.length + ' ') + t.family + ' ' + kinds + ' like this';
  }
  if (colourMates.length >= 3) return 'You already own ' + colourMates.length + ' ' + t.family + ' pieces';
  return '';
}

// ---- reading a picture once ----
// Pictures she added are shrunk before reading, so each read is tiny
function smallForReading(src) {
  return new Promise((resolve) => {
    if (!/^data:image\//i.test(src || '')) return resolve(src);
    const img = new Image();
    const giveUp = setTimeout(() => resolve(src), 4000); // never wait forever on a picture
    img.onload = () => {
      clearTimeout(giveUp);
      try {
        const scale = Math.min(1, 512 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      } catch (e) { resolve(src); }
    };
    img.onerror = () => { clearTimeout(giveUp); resolve(src); };
    img.src = src;
  });
}

function canReadPicture(item) {
  const src = item && item.imageUrl;
  if (!src || src === NO_PICTURE) return false;
  return /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src) || /^https:\/\//i.test(src);
}

// → { traits } on success, { stop:true } when reading is switched off or out of credit, { failed:true } otherwise
async function readPieceTraits(item) {
  try {
    const image = await smallForReading(item.imageUrl);
    const r = await fetch('/api/read-picture', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'describe', image }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.family) return { traits: { v: TRAITS_VERSION, type: d.type || 'other', family: d.family, colour: d.colour || d.family, hex: d.hex || '', pattern: d.pattern || 'plain', style: d.style || '' } };
    return (r.status === 503 || d.stop) ? { stop: true } : { failed: true };
  } catch (e) { return { failed: true }; }
}

// ---- what goes with a new piece ----
const GOES_WITH = {
  bottom:    ['top', 'outerwear', 'headwear', 'shoes', 'bag', 'belt', 'accessory'],
  top:       ['bottom', 'outerwear', 'headwear', 'shoes', 'bag', 'belt', 'accessory'],
  outerwear: ['top', 'bottom', 'headwear', 'shoes', 'bag'],
  headwear:  ['top', 'bottom', 'outerwear', 'bag', 'accessory'],
  shoes:     ['top', 'bottom', 'outerwear', 'headwear', 'bag'],
  bag:       ['top', 'bottom', 'outerwear', 'headwear', 'shoes'],
  belt:      ['top', 'bottom', 'outerwear'],
  accessory: ['top', 'bottom', 'outerwear', 'headwear'],
};
const FULL_LOOK = ['dress', 'abaya', 'jumpsuit'];

function isFullLook(item) { return !!(item && item.traits && FULL_LOOK.indexOf(item.traits.type) !== -1); }

// Closet pieces worth considering with this piece (the right kinds, no clashes like a dress with a skirt)
function matchCandidates(piece, closet) {
  const base = baseCategory(piece.category);
  const kinds = GOES_WITH[base] || GOES_WITH.top;
  return (closet || []).filter(i => {
    if (!i.owned || i.id === piece.id) return false;
    const b = baseCategory(i.category);
    if (kinds.indexOf(b) === -1) return false;
    if ((isFullLook(piece) || isFullLook(i)) && (b === 'top' || b === 'bottom') && (base === 'top' || base === 'bottom')) return false;
    return true;
  });
}

function describeForMatch(item) {
  const t = item.traits || {};
  return { kind: (CATEGORY_BY_VALUE[item.category] || {}).label || baseCategory(item.category), name: String(item.name || '').slice(0, 50),
    type: t.type || '', colour: t.colour || '', pattern: t.pattern || '', style: t.style || '' };
}

// Simple colour rules, used when the stylist can't be reached
function ruleMatches(piece, candidates) {
  const pt = piece.traits || {};
  const scored = candidates.map(i => {
    const t = i.traits || {};
    let score = 0, why = '';
    if (NEUTRAL_FAMILIES.indexOf(t.family) !== -1) { score = 2; why = (t.colour || t.family) + ' goes with most colours'; }
    else if (pt.family && NEUTRAL_FAMILIES.indexOf(pt.family) !== -1) { score = 2; why = 'Adds colour to a neutral piece'; }
    else if (pt.family && t.family === pt.family) { score = 1; why = 'Same colour family, a tonal look'; }
    if (t.pattern && t.pattern !== 'plain' && pt.pattern && pt.pattern !== 'plain') score -= 2;
    return { item: i, score, why };
  }).filter(x => x.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map(x => ({ item: x.item, why: x.why }));
}

const MATCH_CACHE = {}; // piece id + closet → picks, for this visit

async function findMatches(piece, closet) {
  const candidates = matchCandidates(piece, closet);
  if (!candidates.length) return { picks: [], none: 'nothing-to-match' };
  const key = piece.id + '|' + candidates.map(i => i.id + (hasTraits(i) ? '+' : '')).join(',');
  if (MATCH_CACHE[key]) return MATCH_CACHE[key];
  let picks = null;
  try {
    const r = await fetch('/api/read-picture', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'match', piece: describeForMatch(piece), options: candidates.slice(0, 60).map((i, n) => Object.assign({ n }, describeForMatch(i))) }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(d.picks)) {
      const seen = {};
      picks = d.picks.map(p => ({ item: candidates[p.n], why: p.why })).filter(p => p.item && !seen[p.item.id] && (seen[p.item.id] = true));
    }
  } catch (e) { /* use the colour rules below */ }
  const result = picks ? { picks } : { picks: ruleMatches(piece, candidates), simple: true };
  if (picks) MATCH_CACHE[key] = result;
  return result;
}
