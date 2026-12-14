// mockData.js — Global mock state for DRAPE Virtual Fitting Room
// No import/export — loaded as global script via Babel CDN

// Starts empty: users fill the rack by importing links or screenshots
const MOCK_RACK = [];

// Starts empty: users add their own clothes with Upload My Own
const MOCK_CLOSET = [];

// Glossy shop-window mannequins rendered in 3D for DRAPE (see mannequins/make_mannequin.py). Front and back views.
// Their smooth heads have no hair, so hijabs drape on them naturally.
const MOCK_MANNEQUINS = [
  { id:'man-s',   label:'Petite',  size:'S',   isMannequin:true, imageUrl:'/mannequins/s-front.jpg',   backImageUrl:'/mannequins/s-back.jpg' },
  { id:'man-m',   label:'Classic', size:'M',   isMannequin:true, imageUrl:'/mannequins/m-front.jpg',   backImageUrl:'/mannequins/m-back.jpg' },
  { id:'man-l',   label:'Curvy',   size:'L',   isMannequin:true, imageUrl:'/mannequins/l-front.jpg',   backImageUrl:'/mannequins/l-back.jpg' },
  { id:'man-xl',  label:'Plus',    size:'XL',  isMannequin:true, imageUrl:'/mannequins/xl-front.jpg',  backImageUrl:'/mannequins/xl-back.jpg' },
  { id:'man-2xl', label:'Plus',    size:'2XL', isMannequin:true, imageUrl:'/mannequins/2xl-front.jpg', backImageUrl:'/mannequins/2xl-back.jpg' },
];

// Every kind of piece DRAPE knows. "single" = only one worn at a time. "layer" = the order pieces go on.
const CATEGORIES = [
  { value:'top',       label:'Top',       plural:'Tops',        layer:1 },
  { value:'bottom',    label:'Bottom',    plural:'Bottoms',     layer:0 },
  { value:'outerwear', label:'Outerwear', plural:'Outerwear',   layer:2 },
  { value:'headwear',  label:'Hijab / hat', plural:'Hijabs & hats', layer:3, single:true },
  { value:'belt',      label:'Belt',      plural:'Belts',       layer:4, single:true },
  { value:'shoes',     label:'Shoes',     plural:'Shoes',       layer:5, single:true },
  { value:'bag',       label:'Bag',       plural:'Bags',        layer:6, single:true },
  { value:'accessory', label:'Accessory', plural:'Accessories', layer:7 },
];
const CATEGORY_BY_VALUE = CATEGORIES.reduce((m, c) => { m[c.value] = c; return m; }, {});
// Clothes go on the body; shoes, bags, belts and jewellery are add-ons
const ADD_ON_CATEGORIES = ['belt', 'shoes', 'bag', 'accessory'];
const BUILT_IN_CATEGORY_COUNT = CATEGORIES.length;

// ---- Your own categories (e.g. Jacket, Sweater, Earrings) ----
// Each one is worn like a built-in kind (its "base"), guessed from its name, so layering and try-on still work.
// They're kept in this browser so they're still there next time.
const CUSTOM_CATEGORY_KEY = 'drape.customCategories';

function loadCustomCategories() {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_CATEGORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter(c => c && c.value && c.label && CATEGORY_BY_VALUE[c.base]) : [];
  } catch (e) { return []; }
}

// Puts the custom categories into the shared CATEGORIES list (after the built-in ones)
function applyCustomCategories(list) {
  CATEGORIES.slice(BUILT_IN_CATEGORY_COUNT).forEach(c => { delete CATEGORY_BY_VALUE[c.value]; });
  CATEGORIES.length = BUILT_IN_CATEGORY_COUNT;
  (list || []).forEach(c => {
    const base = CATEGORY_BY_VALUE[c.base] || CATEGORY_BY_VALUE.top;
    const full = { value: c.value, label: c.label, plural: c.label, base: base.value, layer: base.layer, custom: true };
    CATEGORIES.push(full);
    CATEGORY_BY_VALUE[full.value] = full;
  });
  try { localStorage.setItem(CUSTOM_CATEGORY_KEY, JSON.stringify((list || []).map(c => ({ value: c.value, label: c.label, base: c.base })))); } catch (e) { /* private mode */ }
}

function makeCustomCategory(label) {
  const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!clean) return null;
  const pretty = clean.charAt(0).toUpperCase() + clean.slice(1);
  const existing = CATEGORIES.find(c => c.label.toLowerCase() === pretty.toLowerCase() || c.plural.toLowerCase() === pretty.toLowerCase());
  if (existing) return existing;
  return { value: 'custom-' + Date.now().toString(36), label: pretty, base: guessCategory(pretty, 'top', true) };
}

// The built-in kind a category is worn as (a custom "Jacket" is outerwear)
function baseCategory(value) {
  const c = CATEGORY_BY_VALUE[value];
  return c && c.base ? c.base : (c ? value : 'top');
}

// Shown when a shop doesn't give a picture, instead of a random photo
const NO_PICTURE = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 375"><rect width="300" height="375" fill="#3A3341"/>' +
  '<path d="M150 120a18 18 0 1 1 18-18" fill="none" stroke="#C9A46A" stroke-width="6" stroke-linecap="round"/>' +
  '<path d="M150 120 L70 175 H230 Z" fill="none" stroke="#C9A46A" stroke-width="6" stroke-linejoin="round"/>' +
  '<text x="150" y="240" fill="#A79DA6" font-family="sans-serif" font-size="22" text-anchor="middle">No picture yet</text>' +
  '<text x="150" y="272" fill="#8C838B" font-family="sans-serif" font-size="16" text-anchor="middle">paste or upload one</text></svg>'
);

// Best guess at a category from a product's title/type/tags or a file name (English + Arabic). The user can change it.
function guessCategory(text, fallback, builtInOnly) {
  const t = String(text || '').toLowerCase();
  // Your own categories win when their name is in the title ("Jacket" catches "Denim Jacket")
  if (!builtInOnly) {
    for (const c of CATEGORIES.slice(BUILT_IN_CATEGORY_COUNT)) {
      const word = c.label.toLowerCase().replace(/(es|s)$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (word.length >= 3 && new RegExp('(^|[^a-z\u0600-\u06ff])' + word, 'i').test(t)) return c.value;
    }
  }
  const rules = [
    ['headwear',  /hijab|scarf|shawl|turban|khimar|niqab|bonnet|underscarf|\bhats?\b|\bcaps?\b|beanie|حجاب|طرح|شال|خمار|اسدال|بندانة|كاب|قبعة/],
    ['shoes',     /\bshoes?\b|sneakers?|\bheels?\b|\bboots?\b|booties|sandals?|loafers?|\bflats\b|\bpumps?\b|\bmules?\b|slippers?|trainers|espadrilles?|oxfords|stilettos?|slingbacks?|حذاء|احذية|أحذية|جزمة|جزم|كوتشي|كوتشى|صندل|شبشب|سليبر|هاف بوت|بوت\b/],
    ['bag',       /\bbags?\b|handbags?|\btotes?\b|clutch|\bpurses?\b|backpacks?|crossbody|satchels?|\bwallets?\b|شنط|شنطة|شنطه|حقيبة|حقائب|كلتش|محفظة|باك باك/],
    ['outerwear', /jacket|coat|blazer|cardigan|kimono|parka|trench|gilet|\bvest\b|poncho|abaya|sweatshirt|hoodie|جاكيت|جاكت|معطف|بالطو|كارديجان|بليزر|كيمونو|عباي|هودي|سويت/],
    ['bottom',    /skirt|trouser|pants|jeans|jean\b|legging|shorts|culotte|palazzo|جيب|جيبة|جيبه|تنور|بنطلون|بنطال|ليجن|شورت|جينز/],
    ['belt',      /\bbelts?\b|حزام|احزمة|أحزمة/],
    ['accessory', /necklace|earrings?|bracelets?|\brings?\b|\bwatch(es)?\b|sunglass|jewel|brooch|anklet|pendant|bangle|hair ?clip|scrunchie|سلسلة|سلسله|حلق|اسورة|أسورة|انسيال|خاتم|ساعة|نظارة|اكسسوار|إكسسوار|مجوهرات|بروش/],
    ['top',       /shirt|t-shirt|tee|blouse|top\b|tunic|sweater|jumper|polo|tank|camisole|long[- ]sleeve|dress|بلوز|قميص|شيميز|تيشيرت|تي شيرت|توب|تونيك|بلوفر|فستان/],
  ];
  // Order matters: a "denim jacket" is outerwear, a "belt bag" is a bag, "ankle boots" are shoes
  for (const [cat, re] of rules) if (re.test(t)) return cat;
  return fallback || 'top';
}

applyCustomCategories(loadCustomCategories());

const INITIAL_STATE = {
  universalRack: MOCK_RACK,
  virtualCloset: MOCK_CLOSET,
  activeOutfit: [],
  modelConfig: MOCK_MANNEQUINS[1],
};

// recommendations = categories to pick from the user's own rack (one item each)
const MOCK_AI_RESPONSES = {
  blazer: {
    text: "This blazer is a powerhouse piece! Here are pieces that complement its structure perfectly.",
    recommendations: ['bottom', 'top', 'belt', 'shoes'],
    modesty_params: "Ankle-length hemlines, High necklines \u2265 collarbone, Opaque fabric weight >180gsm",
    hype: "OBSESSED with this blazer combo \u2014 structured elegance is EVERYTHING right now! \uD83D\uDD25",
    honest: "The structured blazer works best with high-waisted wide-leg trousers to balance the volume proportions."
  },
  eid: {
    text: "For Eid, let\u2019s go festive yet refined. These pieces will make you radiant.",
    recommendations: ['headwear', 'top', 'bottom', 'bag', 'accessory'],
    modesty_params: "Full coverage required, Celebratory palette, No sheer or clingy fabrics, Loose silhouette",
    hype: "Eid look INCOMING! You are going to be absolutely radiant! \u2728\uD83C\uDF19",
    honest: "These selections balance occasion-appropriate modesty with a refined festive aesthetic."
  },
  neutral: {
    text: "A tonal neutral palette is the foundation of a timeless, versatile wardrobe.",
    recommendations: ['bottom', 'top', 'shoes', 'bag', 'accessory'],
    modesty_params: "Muted tones only, Layerable pieces, Versatile loose silhouettes",
    hype: "Neutral queen energy is UNMATCHED! This tonal combo is absolutely chef\u2019s kiss! \uD83E\uDD0C",
    honest: "Neutral tones build a versatile capsule that pairs with almost everything. Classic and always appropriate."
  },
  modest: {
    text: "Here are my top modest fashion picks from your rack \u2014 coverage and style in perfect harmony.",
    recommendations: ['bottom', 'outerwear', 'headwear', 'shoes'],
    modesty_params: "Head-to-toe coverage, Loose silhouette, Opaque fabrics only, Minimum ankle-length hemlines",
    hype: "Modesty is a WHOLE vibe and these pieces serve it FULLY! \uD83C\uDF3F",
    honest: "These pieces meet comprehensive modest fashion criteria across fit, coverage, length, and fabric opacity."
  },
  default: {
    text: "Here\u2019s a great starting point based on your current rack.",
    recommendations: ['top', 'bottom', 'shoes'],
    modesty_params: "General modesty filters active",
    hype: "So many amazing options here \u2014 let\u2019s build something truly special! \uD83D\uDCAB",
    honest: "Here is a balanced suggestion that works across most occasions and body types."
  }
};

// Filled with real try-on results during the session
const MOCK_GENERATIONS = [];

// ── Saving your rack in this browser ─────────────────────────────────────────
// Pictures can be large, so everything goes in IndexedDB (localStorage only as a backup for small saves).
const DRAPE_DB = { name: 'drape', store: 'kv', key: 'rack-v1' };

function openDrapeDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DRAPE_DB.name, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(DRAPE_DB.store); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadSavedRack() {
  try {
    const db = await openDrapeDb();
    const value = await new Promise((resolve, reject) => {
      const req = db.transaction(DRAPE_DB.store, 'readonly').objectStore(DRAPE_DB.store).get(DRAPE_DB.key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (value) return value;
  } catch (e) { /* fall back below */ }
  try { return JSON.parse(localStorage.getItem('drape.' + DRAPE_DB.key) || 'null'); } catch (e) { return null; }
}

async function saveRackNow(data) {
  try {
    const db = await openDrapeDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DRAPE_DB.store, 'readwrite');
      tx.objectStore(DRAPE_DB.store).put(data, DRAPE_DB.key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (e) {
    try { localStorage.setItem('drape.' + DRAPE_DB.key, JSON.stringify(data)); return true; } catch (e2) { return false; }
  }
}
