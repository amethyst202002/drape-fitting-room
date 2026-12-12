// mockData.js — Global mock state for DRAPE Virtual Fitting Room
// No import/export — loaded as global script via Babel CDN

// Starts empty: users fill the rack by importing links or screenshots
const MOCK_RACK = [];

// Starts empty: users add their own clothes with Upload My Own
const MOCK_CLOSET = [];

// Plastic shop-window mannequins, drawn for DRAPE (see mannequins/draw-mannequins.js). Front and back views.
// Their smooth heads have no hair, so hijabs drape on them naturally.
const MOCK_MANNEQUINS = [
  { id:'man-s',   label:'Petite',  size:'S',   isMannequin:true, imageUrl:'/mannequins/s-front.jpg',   backImageUrl:'/mannequins/s-back.jpg' },
  { id:'man-m',   label:'Classic', size:'M',   isMannequin:true, imageUrl:'/mannequins/m-front.jpg',   backImageUrl:'/mannequins/m-back.jpg' },
  { id:'man-l',   label:'Curvy',   size:'L',   isMannequin:true, imageUrl:'/mannequins/l-front.jpg',   backImageUrl:'/mannequins/l-back.jpg' },
  { id:'man-xl',  label:'Plus',    size:'XL',  isMannequin:true, imageUrl:'/mannequins/xl-front.jpg',  backImageUrl:'/mannequins/xl-back.jpg' },
  { id:'man-2xl', label:'Plus',    size:'2XL', isMannequin:true, imageUrl:'/mannequins/2xl-front.jpg', backImageUrl:'/mannequins/2xl-back.jpg' },
];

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
    recommendations: ['bottom', 'top'],
    modesty_params: "Ankle-length hemlines, High necklines \u2265 collarbone, Opaque fabric weight >180gsm",
    hype: "OBSESSED with this blazer combo \u2014 structured elegance is EVERYTHING right now! \uD83D\uDD25",
    honest: "The structured blazer works best with high-waisted wide-leg trousers to balance the volume proportions."
  },
  eid: {
    text: "For Eid, let\u2019s go festive yet refined. These pieces will make you radiant.",
    recommendations: ['headwear', 'top', 'bottom'],
    modesty_params: "Full coverage required, Celebratory palette, No sheer or clingy fabrics, Loose silhouette",
    hype: "Eid look INCOMING! You are going to be absolutely radiant! \u2728\uD83C\uDF19",
    honest: "These selections balance occasion-appropriate modesty with a refined festive aesthetic."
  },
  neutral: {
    text: "A tonal neutral palette is the foundation of a timeless, versatile wardrobe.",
    recommendations: ['bottom', 'top', 'accessory'],
    modesty_params: "Muted tones only, Layerable pieces, Versatile loose silhouettes",
    hype: "Neutral queen energy is UNMATCHED! This tonal combo is absolutely chef\u2019s kiss! \uD83E\uDD0C",
    honest: "Neutral tones build a versatile capsule that pairs with almost everything. Classic and always appropriate."
  },
  modest: {
    text: "Here are my top modest fashion picks from your rack \u2014 coverage and style in perfect harmony.",
    recommendations: ['bottom', 'outerwear', 'headwear'],
    modesty_params: "Head-to-toe coverage, Loose silhouette, Opaque fabrics only, Minimum ankle-length hemlines",
    hype: "Modesty is a WHOLE vibe and these pieces serve it FULLY! \uD83C\uDF3F",
    honest: "These pieces meet comprehensive modest fashion criteria across fit, coverage, length, and fabric opacity."
  },
  default: {
    text: "Here\u2019s a great starting point based on your current rack.",
    recommendations: ['top', 'bottom'],
    modesty_params: "General modesty filters active",
    hype: "So many amazing options here \u2014 let\u2019s build something truly special! \uD83D\uDCAB",
    honest: "Here is a balanced suggestion that works across most occasions and body types."
  }
};

// Filled with real try-on results during the session
const MOCK_GENERATIONS = [];
