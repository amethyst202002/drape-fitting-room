// api/try-on.js — Vercel serverless function for real virtual try-on
//
// Three services are supported. Add ONE key in Vercel (Project → Settings → Environment Variables):
//   OPENROUTER_API_KEY = an OpenRouter key (openrouter.ai → Keys), paid from OpenRouter credit (used first)
//   GEMINI_API_KEY     = a Google AI Studio key with billing turned on             (used if no OpenRouter key)
//   FASHN_API_KEY      = a FASHN key (app.fashn.ai → API)                          (used if neither of the above)
// Optional: OPENROUTER_MODEL picks another OpenRouter image model (default google/gemini-nano-banana-2.1,
//           e.g. google/gemini-nano-banana-3). GEMINI_IMAGE_MODEL does the same for a Gemini key.
// Without a key the app shows "try-on isn't switched on yet" and nothing is charged.
//
// GET  /api/try-on?provider=1                    → { provider: 'openrouter' | 'gemini' | 'fashn' | null }
//
// OpenRouter and Gemini (whole outfit in one call, about $0.034 per look at 1K with Nano Banana 2.1):
// POST /api/try-on { modelImage, isMannequin, items:[{ imageUrl, name, category, prompt }] } → { status:'completed', imageUrl }
//
// FASHN (one garment per call; the app layers piece by piece, about $0.075 per piece; clothes only,
// so the app leaves shoes, bags, belts and jewellery out when FASHN is the service):
// POST /api/try-on { modelImage, productImage, prompt } → { id }
// GET  /api/try-on?id=<id>                              → { status, imageUrl, error }
//
// Images are https URLs or data:image/... (photos are shrunk in the browser first).

const FASHN = 'https://api.fashn.ai/v1';
const OPENROUTER = 'https://openrouter.ai/api/v1/images';
const OPENROUTER_DEFAULT_MODEL = 'google/gemini-nano-banana-2.1';
const OPENROUTER_TIMEOUT_MS = 110000;
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';
const GEMINI_DEFAULT_MODEL = 'gemini-nano-banana-2.1';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-image';
const MAX_PROMPT = 300;
const MAX_ITEMS = 10;
const MAX_IMAGE_BYTES = 7 * 1024 * 1024;

// Shoppers never see which AI service makes the pictures: messages stay neutral,
// and the real reason goes to the Vercel runtime log (as "detail") for the owner.
function send(res, status, body) {
  if (body && (body.error || body.status === 'completed')) {
    console.log(JSON.stringify({ tryOn: body.error || 'ok', status, detail: body.detail || undefined }));
  }
  if (body && body.detail) { body = Object.assign({}, body); delete body.detail; }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function isPrivateHost(host) {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h.includes(':') || h.startsWith('[')) return true; // IPv6 literal
  return /^\d+\.\d+\.\d+\.\d+$/.test(h); // no raw IP addresses at all
}

// Only accept data URIs or public https images (no internal addresses)
function okImage(v) {
  if (typeof v !== 'string' || !v) return false;
  if (/^data:image\/(png|jpe?g|webp|gif|avif|heic|heif);base64,/i.test(v)) return true;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !isPrivateHost(u.hostname);
  } catch (e) { return false; }
}

// Light guard so other websites can't use this endpoint to spend credits from a browser
function sameSite(req) {
  const origin = req.headers.origin || req.headers.referer || '';
  if (!origin) return true; // same-origin GETs may omit it
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || (host.endsWith('.vercel.app') && host.startsWith('virtual-fitting-room'));
  } catch (e) { return false; }
}

function readBody(req) {
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
}

// ── Gemini ──────────────────────────────────────────────────────────────────

// Turn an image (data URI or https URL) into Gemini's inline image part
async function toInlineImage(src) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(src);
  if (m) return { inlineData: { mimeType: m[1].toLowerCase().replace('image/jpg', 'image/jpeg'), data: m[2] } };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(src, { headers: { Accept: 'image/*' }, redirect: 'follow', signal: ctrl.signal });
    if (!r.ok) throw new Error('image ' + r.status);
    if (r.url && isPrivateHost(new URL(r.url).hostname)) throw new Error('image host');
    let type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) type = 'image/jpeg';
    if (type === 'image/jpg') type = 'image/jpeg';
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) throw new Error('image too large');
    return { inlineData: { mimeType: type, data: buf.toString('base64') } };
  } finally {
    clearTimeout(timer);
  }
}

// Width and height of a PNG, JPEG, WebP or GIF from its bytes (null when unknown)
function imageSize(b64) {
  let b;
  try { b = Buffer.from(b64.slice(0, 200000), 'base64'); } catch (e) { return null; }
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const f = b.toString('ascii', 12, 16);
    if (f === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (f === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (f === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

// The try-on keeps the same shape as the model photo, so the figure isn't cropped or reframed differently each time
const ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'];
function aspectFor(inline) {
  const size = inline && inline.inlineData && imageSize(inline.inlineData.data);
  if (!size || !size.w || !size.h) return '3:4';
  const want = Math.log(size.w / size.h);
  let best = '3:4', gap = Infinity;
  ASPECTS.forEach(a => { const [x, y] = a.split(':').map(Number); const d = Math.abs(Math.log(x / y) - want); if (d < gap) { gap = d; best = a; } });
  return best;
}

// What each kind of piece is, and where it goes on the body
const KIND = {
  top:       { kind: 'top' },
  bottom:    { kind: 'bottom (skirt or trousers)' },
  outerwear: { kind: 'outer layer (jacket, coat, cardigan or abaya)' },
  headwear:  { kind: 'headscarf / hijab' },
  belt:      { kind: 'belt', where: 'fasten it at the waist over the clothes, at the waistline it is designed for' },
  shoes:     { kind: 'pair of shoes', where: 'put them on both feet in place of any shoes already there' },
  bag:       { kind: 'bag', where: 'have it carried the way it is designed to be: on the shoulder, across the body or held in the hand' },
  accessory: { kind: 'piece of jewellery or accessory', where: 'put it where it is normally worn (necklace at the neck, bracelet or watch at the wrist, sunglasses on the face, earrings at the ears); if a hijab covers that spot, leave it hidden' },
};

// Every try-on starts from the same photo, so looks can be compared side by side: the figure must stay identical
const SAME_BASE = 'The result must line up exactly with image 1: same body shape, height and proportions, same pose, arms, hands and head angle, same position and size in the frame, same camera angle and distance, same crop, same background and same lighting. Only the clothes change.';
const SAME_COLOUR = 'Copy each piece\'s colour, shade, pattern, material and shape exactly from its own photo. Keep each fabric one even colour all over, the same shade on the left and right sides, with only soft natural folds; do not darken, tint or recolour any part of it, and do not add new shadows or colour casts.';

function geminiPrompt(items, isMannequin) {
  const lines = items.map((it, i) => {
    const k = KIND[it.category] || { kind: it.category || 'garment' };
    const how = [k.where, it.prompt].filter(Boolean).join('; ');
    return 'Image ' + (i + 2) + ' is a ' + k.kind + ' called "' + String(it.name || '').slice(0, 80) + '"' + (how ? ': ' + how : '') + '.';
  });
  if (isMannequin) {
    return [
      'Virtual try-on. Edit image 1: it is a plain plastic shop-window mannequin with a smooth, featureless head. Dress this exact mannequin in the pieces shown in the other images and change nothing else.',
      ...lines,
      SAME_BASE,
      'Keep it a mannequin: do not add a face, skin, hair or any other human features.',
      SAME_COLOUR,
      'Layer the pieces naturally: bottoms, then tops, then outer layers, then the hijab wrapped around the mannequin head, then the belt, shoes, bag and jewellery.',
      'Show the whole mannequin from head to feet so shoes and bags are visible. If there are no shoes in the outfit, keep the feet as they are.',
      'Return one realistic, full-length product photo of the same mannequin wearing the outfit.',
    ].join('\n');
  }
  return [
    'Virtual try-on. Edit image 1: it is a photo of a real person. Dress this exact person in the pieces shown in the other images and change nothing else.',
    ...lines,
    SAME_BASE,
    'Keep the person\'s face, identity, skin tone and hair (unless a hijab covers it) exactly as in image 1. Do not slim, reshape or beautify the body.',
    SAME_COLOUR,
    'Layer the pieces naturally: bottoms, then tops, then outer layers, then the hijab, then the belt, shoes, bag and jewellery.',
    'Keep the look modest: do not show more skin than in the original photo unless a garment clearly requires it.',
    'Replace only what the new pieces cover (new shoes replace the old shoes, a new bag replaces any bag); keep anything else the person is wearing.',
    'Return one realistic, full-length photo of the same person wearing the outfit.',
  ].join('\n');
}

async function callGemini(key, model, parts, aspect) {
  const r = await fetch(GEMINI + encodeURIComponent(model) + ':generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect || '3:4' } },
    }),
  });
  const data = await r.json().catch(() => ({}));
  return { r, data };
}

// Check a whole-outfit request and load its pictures. Sends the error itself and returns null on a problem.
async function prepareOutfit(body, res) {
  const { modelImage } = body;
  const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
  if (!okImage(modelImage) || items.length === 0 || !items.every(it => it && okImage(it.imageUrl))) {
    send(res, 400, { error: 'bad_image', message: 'A photo of you and at least one photo of a piece are needed.' });
    return null;
  }
  let images;
  try {
    images = await Promise.all([modelImage, ...items.map(it => it.imageUrl)].map(toInlineImage));
  } catch (e) {
    send(res, 400, { error: 'bad_image', message: 'One of the piece photos could not be loaded. Try importing it again or uploading the photo.' });
    return null;
  }
  const clean = items.map(it => ({ name: it.name, category: it.category, prompt: String(it.prompt || '').slice(0, MAX_PROMPT) }));
  return { prompt: geminiPrompt(clean, body.isMannequin === true), images };
}

async function geminiTryOn(key, body, res) {
  const prep = await prepareOutfit(body, res);
  if (!prep) return;
  const parts = [{ text: prep.prompt }, ...prep.images];

  const chosen = process.env.GEMINI_IMAGE_MODEL || GEMINI_DEFAULT_MODEL;
  let { r, data } = await callGemini(key, chosen, parts, aspectFor(prep.images[0]));
  if (r.status === 404 && !process.env.GEMINI_IMAGE_MODEL) ({ r, data } = await callGemini(key, GEMINI_FALLBACK_MODEL, parts, aspectFor(prep.images[0])));

  if (!r.ok) {
    const msg = String((data && data.error && data.error.message) || ('Gemini error ' + r.status));
    let friendly = 'Try-on didn\'t work this time. Please try again.';
    if (/api key/i.test(msg)) friendly = 'Try-on is switched off right now (its service key was not accepted).';
    else if (r.status === 403 || r.status === 429 || /billing|quota|free tier/i.test(msg)) friendly = 'Try-on is paused right now. Please try again later.';
    return send(res, r.status === 401 || r.status === 403 ? r.status : 502, { error: 'start_failed', message: friendly, detail: 'gemini ' + r.status + ': ' + msg.slice(0, 300) });
  }
  const cand = (data.candidates || [])[0] || {};
  const out = ((cand.content && cand.content.parts) || []).find(p => p.inlineData || p.inline_data);
  if (!out) {
    const blocked = /SAFETY|PROHIBITED|BLOCK/i.test(String(cand.finishReason || '') + String((data.promptFeedback || {}).blockReason || ''));
    return send(res, 502, { error: 'no_image', message: blocked
      ? 'The try-on couldn\'t make this picture. Try a different photo or piece.'
      : 'No picture came back this time. Please try again.' });
  }
  const img = out.inlineData || out.inline_data;
  return send(res, 200, { status: 'completed', imageUrl: 'data:' + (img.mimeType || img.mime_type || 'image/png') + ';base64,' + img.data });
}

// ── OpenRouter ──────────────────────────────────────────────────────────────
// Uses OpenRouter's Image API: POST /api/v1/images { model, prompt, input_references, aspect_ratio, resolution }
// → { data: [{ b64_json, media_type }] }. Failed generations are not billed.

async function openRouterTryOn(key, body, res) {
  const prep = await prepareOutfit(body, res);
  if (!prep) return;
  const model = (process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL).trim();
  const refs = prep.images.map(p => ({ type: 'image_url', image_url: { url: 'data:' + p.inlineData.mimeType + ';base64,' + p.inlineData.data } }));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), OPENROUTER_TIMEOUT_MS);
  let r, data;
  try {
    r = await fetch(OPENROUTER, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
        'X-Title': 'DRAPE Virtual Fitting Room',
      },
      body: JSON.stringify({ model, prompt: prep.prompt, input_references: refs, aspect_ratio: aspectFor(prep.images[0]), resolution: '1K', n: 1 }),
      signal: ctrl.signal,
    });
    data = await r.json().catch(() => ({}));
  } catch (e) {
    const timedOut = e && e.name === 'AbortError';
    return send(res, 504, { error: 'start_failed', message: timedOut
      ? 'The picture took too long. Please try again.'
      : 'Could not reach the try-on service. Please try again in a moment.', detail: 'openrouter ' + (timedOut ? 'timeout' : 'network') });
  } finally {
    clearTimeout(timer);
  }

  if (!r.ok) {
    const err = (data && data.error) || {};
    const msg = String(err.message || data.message || ('OpenRouter error ' + r.status));
    let friendly = 'Try-on didn\'t work this time. Please try again.';
    if (r.status === 401) friendly = 'Try-on is switched off right now (its service key was not accepted).';
    else if (r.status === 402 || /credit|insufficient|balance/i.test(msg)) friendly = 'Try-on is paused: the try-on account is out of credit.';
    else if (r.status === 404 || (r.status === 400 && /model/i.test(msg))) friendly = 'Try-on isn\'t set up correctly right now. Please try again later.';
    else if (r.status === 403 || /moderat|safety|flagged/i.test(msg)) friendly = 'The try-on couldn\'t make this picture. Try a different photo or piece.';
    else if (r.status === 429) friendly = 'Try-on is busy right now. Please wait a moment and try again.';
    return send(res, r.status === 401 ? 401 : 502, { error: r.status === 402 ? 'no_credit' : 'start_failed', message: friendly, detail: 'openrouter ' + r.status + ' ' + model + ': ' + msg.slice(0, 300) });
  }

  const out = Array.isArray(data.data) ? data.data.find(d => d && (d.b64_json || d.url)) : null;
  if (!out) return send(res, 502, { error: 'no_image', message: 'No picture came back this time. Please try again.', detail: 'openrouter empty' });
  let imageUrl = out.b64_json ? 'data:' + (out.media_type || 'image/png') + ';base64,' + out.b64_json : out.url;
  // A link to the picture can expire, so keep the picture itself (Saved looks must still work next week)
  if (!out.b64_json && /^https:/.test(imageUrl)) {
    try {
      const pic = await fetch(imageUrl);
      if (pic.ok) imageUrl = 'data:' + (pic.headers.get('content-type') || 'image/png') + ';base64,' + Buffer.from(await pic.arrayBuffer()).toString('base64');
    } catch (e) { /* keep the link */ }
  }
  return send(res, 200, { status: 'completed', imageUrl });
}

// ── FASHN ───────────────────────────────────────────────────────────────────

async function fashnStart(key, body, res) {
  const { modelImage, productImage } = body;
  if (!okImage(modelImage) || !okImage(productImage)) return send(res, 400, { error: 'bad_image', message: 'Both a model photo and a garment photo are needed.' });
  const prompt = String(body.prompt || '').slice(0, MAX_PROMPT);
  const r = await fetch(FASHN + '/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model_name: 'tryon-max',
      inputs: { model_image: modelImage, product_image: productImage, prompt, resolution: '1k', generation_mode: 'fast', output_format: 'jpeg' },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.id) {
    const msg = (data && (data.message || data.error)) || ('FASHN error ' + r.status);
    return send(res, r.status === 401 ? 401 : 502, { error: 'start_failed', message: 'Try-on didn\'t work this time. Please try again.', detail: 'fashn ' + r.status + ': ' + String(msg).slice(0, 300) });
  }
  return send(res, 200, { id: data.id });
}

async function fashnStatus(key, id, res) {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) return send(res, 400, { error: 'bad_id' });
  const r = await fetch(FASHN + '/status/' + id, { headers: { Authorization: 'Bearer ' + key } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return send(res, 502, { status: 'failed', error: (data && data.message) || 'Status check failed' });
  return send(res, 200, {
    status: data.status,
    imageUrl: Array.isArray(data.output) ? data.output[0] : null,
    error: data.error ? (data.error.message || data.error.name || 'Try-on failed') : null,
  });
}

// ── Handler ─────────────────────────────────────────────────────────────────

module.exports = async (req, res) => {
  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const geminiKey = process.env.GEMINI_API_KEY;
  const fashnKey = process.env.FASHN_API_KEY;
  const provider = openRouterKey ? 'openrouter' : (geminiKey ? 'gemini' : (fashnKey ? 'fashn' : null));
  const q = req.query || {};

  // The page only needs to know whether a whole outfit goes in one picture or one piece at a time
  if (req.method === 'GET' && q.provider) return send(res, 200, { provider: provider ? (provider === 'fashn' ? 'piece' : 'outfit') : null });
  if (!provider) return send(res, 503, { error: 'not_configured', message: 'Try-on isn\'t switched on yet.', detail: 'no OPENROUTER_API_KEY, GEMINI_API_KEY or FASHN_API_KEY in Vercel' });
  if (!sameSite(req)) return send(res, 403, { error: 'forbidden' });

  try {
    if (req.method === 'POST') {
      const body = readBody(req);
      if (provider === 'openrouter') return await openRouterTryOn(openRouterKey, body, res);
      if (provider === 'gemini') return await geminiTryOn(geminiKey, body, res);
      return await fashnStart(fashnKey, body, res);
    }
    if (req.method === 'GET' && provider === 'fashn') return await fashnStatus(fashnKey, String(q.id || ''), res);
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'method_not_allowed' });
  } catch (e) {
    return send(res, 500, { error: 'server_error', message: 'Something went wrong talking to the try-on service.' });
  }
};
