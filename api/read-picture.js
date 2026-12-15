// api/read-picture.js — reads the shop name, piece name and price off a screenshot, so they can be filled in for the shopper.
//
// POST /api/read-picture { image: 'data:image/...;base64,...' } → { shop, name, price }   (each '' when not visible)
// POST { mode:'describe', image: data URL or https picture link } → { type, family, colour, hex, pattern, style }
// POST { mode:'match', piece:{...}, options:[{n, ...}] } → { picks:[{ n, why }] }   (text only)
//
// Uses the same OPENROUTER_API_KEY as the try-on (a fraction of a cent per picture). OPENROUTER_VISION_MODEL picks the
// model; otherwise the first of the models below that OpenRouter accepts is used. Messages to the shopper stay neutral;
// the real reason goes to the Vercel runtime log.

const CHAT = 'https://openrouter.ai/api/v1/chat/completions';
const MODELS = ['google/gemini-2.5-flash', 'google/gemini-2.0-flash-001', 'openai/gpt-4o-mini'];
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const TIMEOUT_MS = 40000;
let workingModel = null; // remembered while the function stays warm

function send(res, status, body, detail) {
  console.log(JSON.stringify({ readPicture: body.error || 'ok', status, detail: detail || undefined }));
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const PROMPT = 'This is a screenshot of a clothing or accessory product from a shop, app or social media post. ' +
  'Read only what is actually written in the picture. Reply with JSON only, no other text: ' +
  '{"shop": the shop or brand name shown (or the account name if it is a social media post), ' +
  '"name": the product name shown, "price": the current price exactly as written with its currency (the sale price if there are two)}. ' +
  'Use "" for anything that is not clearly visible. Never guess.';

function clean(v, max) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function parseAnswer(text) {
  if (!text) return null;
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    return { shop: clean(o.shop, 60), name: clean(o.name, 90), price: clean(o.price, 30) };
  } catch (e) { return null; }
}

async function ask(model, image, key, prompt, maxTokens, parse) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(CHAT, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'DRAPE' },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens || 200,
        temperature: 0,
        messages: [{ role: 'user', content: image
          ? [{ type: 'text', text: prompt || PROMPT }, { type: 'image_url', image_url: { url: image } }]
          : [{ type: 'text', text: prompt }] }],
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { status: r.status, error: (d.error && d.error.message) || ('HTTP ' + r.status) };
    const msg = d.choices && d.choices[0] && d.choices[0].message;
    const content = msg && (typeof msg.content === 'string' ? msg.content
      : Array.isArray(msg.content) ? msg.content.map(p => p.text || '').join('') : '');
    return { result: (parse || parseAnswer)(content), raw: content };
  } catch (e) {
    return { status: 0, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) };
  } finally { clearTimeout(timer); }
}


// ---- "describe": what kind of piece this is and its colour, so the closet can warn about repeats ----
const FAMILIES = ['red','burgundy','pink','orange','yellow','beige','brown','olive','green','teal','light blue','blue','navy','purple','white','cream','grey','black','gold','silver','multicolour'];
const TYPES = ['t-shirt','shirt','blouse','top','sweater','cardigan','hoodie','sweatshirt','jacket','coat','blazer','vest','dress','abaya','jumpsuit','skirt','trousers','jeans','shorts','leggings',
  'hijab','scarf','hat','sneakers','shoes','heels','boots','sandals','flats','bag','belt','necklace','earrings','bracelet','ring','watch','sunglasses','other'];
const DESCRIBE = 'This picture shows one clothing or accessory product (it may be a shop screenshot or a photo of something someone owns). ' +
  'Look only at the main piece, not the model, background or other clothes. Reply with JSON only, no other text: ' +
  '{"type": one of ' + JSON.stringify(TYPES) + ', ' +
  '"family": its main colour, one of ' + JSON.stringify(FAMILIES) + ', ' +
  '"colour": the colour in 1 to 3 plain words (e.g. "dark red", "dusty pink"), ' +
  '"hex": the main colour as #rrggbb, ' +
  '"pattern": "plain" or a word like striped, floral, checked, printed, ' +
  '"style": one or two words such as casual, formal, sporty, dressy}.';

function oneOf(v, list, fallback) {
  v = typeof v === 'string' ? v.toLowerCase().trim() : '';
  return list.indexOf(v) !== -1 ? v : fallback;
}

function parseDescribe(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const hex = typeof o.hex === 'string' && /^#[0-9a-f]{6}$/i.test(o.hex.trim()) ? o.hex.trim().toLowerCase() : '';
    const family = oneOf(o.family, FAMILIES, '');
    if (!family) return null;
    return { type: oneOf(o.type, TYPES, 'other'), family, colour: clean(o.colour, 30) || family, hex,
      pattern: clean(o.pattern, 20).toLowerCase() || 'plain', style: clean(o.style, 24).toLowerCase() };
  } catch (e) { return null; }
}

// ---- "match": which of her own pieces go with a new one (text only, no pictures) ----
function matchPrompt(piece, options) {
  return 'You are a friendly, modest-fashion-aware stylist. A shopper is thinking about buying this piece: ' + JSON.stringify(piece) + '. ' +
    'These are pieces she already owns, each with a number n: ' + JSON.stringify(options) + '. ' +
    'Pick up to 6 owned pieces that would make a good outfit with the new piece (colours that work together, similar style). ' +
    'Prefer a mix of kinds when possible. Reply with JSON only: {"picks":[{"n": number, "why": "at most 8 plain words on why it works"}]}, best first. ' +
    'If nothing goes well, reply {"picks":[]}.';
}

function parseMatch(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    if (!Array.isArray(o.picks)) return null;
    return { picks: o.picks.filter(p => p && Number.isInteger(p.n)).slice(0, 6).map(p => ({ n: p.n, why: clean(p.why, 70) })) };
  } catch (e) { return null; }
}

// A shop's picture link: fetched here (shops don't let the browser read their pictures) and sent on as image data
function isPublicHttps(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (!h.includes('.') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // no bare IP addresses
    return true;
  } catch (e) { return false; }
}

async function linkToData(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (DRAPE picture reader)', 'Accept': 'image/*' } });
    if (!r.ok) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) return null;
    return 'data:' + type + ';base64,' + buf.toString('base64');
  } catch (e) { return null; } finally { clearTimeout(timer); }
}

// Try each model in turn; stops early on money or key problems
async function runChain(image, key, prompt, maxTokens, parse, tag) {
  const chain = [process.env.OPENROUTER_VISION_MODEL, workingModel].concat(MODELS).filter((m, i, a) => m && a.indexOf(m) === i);
  const problems = [];
  for (const model of chain) {
    const out = await ask(model, image, key, prompt, maxTokens, parse);
    if (out.result) { workingModel = model; return { ok: true, result: out.result, model }; }
    problems.push(model + ': ' + (out.error || ('no JSON: ' + String(out.raw || '').slice(0, 80))));
    if (out.status === 401 || out.status === 402 || out.status === 403 || out.status === 429) {
      return { ok: false, stop: true, status: out.status, detail: tag + ' ' + problems.join(' | ') };
    }
    if (out.error === undefined) break;
  }
  return { ok: false, detail: tag + ' ' + problems.join(' | ') };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return send(res, 503, { error: "Reading pictures isn't switched on yet." }, 'no OPENROUTER_API_KEY');
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch (e) { return send(res, 400, { error: "That picture couldn't be read." }, 'bad json'); }
  if (body.mode === 'match') {
    const piece = body.piece && typeof body.piece === 'object' ? body.piece : null;
    const options = Array.isArray(body.options) ? body.options.slice(0, 80) : [];
    if (!piece || !options.length) return send(res, 400, { error: 'Nothing to match.' });
    if (JSON.stringify(piece).length > 800 || JSON.stringify(options).length > 16000) return send(res, 413, { error: 'Too many pieces to match at once.' });
    const out = await runChain(null, key, matchPrompt(piece, options), 500, parseMatch, 'match');
    if (out.ok) return send(res, 200, out.result, out.model);
    return send(res, 502, { error: out.status === 402 ? 'Out of credit for matching right now.' : "Couldn't find matches right now." }, out.detail);
  }

  if (body.mode === 'describe') {
    let pic = body.image;
    if (typeof pic === 'string' && /^https:\/\//i.test(pic)) {
      if (!isPublicHttps(pic)) return send(res, 400, { error: "That picture couldn't be read." }, 'describe: not public https');
      pic = await linkToData(pic);
      if (!pic) return send(res, 422, { error: "That picture couldn't be opened." }, 'describe: link fetch failed');
    }
    if (typeof pic !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(pic)) {
      return send(res, 400, { error: "That picture couldn't be read." }, 'describe: not a data image');
    }
    if (pic.length * 0.75 > MAX_IMAGE_BYTES) return send(res, 413, { error: 'That picture is too big.' });
    const out = await runChain(pic, key, DESCRIBE, 150, parseDescribe, 'describe');
    if (out.ok) return send(res, 200, out.result, out.model);
    return send(res, out.stop ? 503 : 502, { error: out.status === 402 ? 'Out of credit for reading pictures.' : "Couldn't read this picture.", stop: !!out.stop }, out.detail);
  }

  const image = body.image;
  if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(image)) {
    return send(res, 400, { error: "That picture couldn't be read." }, 'not a data image');
  }
  if (image.length * 0.75 > MAX_IMAGE_BYTES) return send(res, 413, { error: 'That picture is too big.' });

  const chain = [process.env.OPENROUTER_VISION_MODEL, workingModel].concat(MODELS)
    .filter((m, i, a) => m && a.indexOf(m) === i);
  const problems = [];
  for (const model of chain) {
    const out = await ask(model, image, key);
    if (out.result) {
      workingModel = model;
      return send(res, 200, out.result, model);
    }
    problems.push(model + ': ' + (out.error || ('no JSON: ' + String(out.raw || '').slice(0, 80))));
    // Money or key problems won't get better with another model
    if (out.status === 401 || out.status === 402 || out.status === 403 || out.status === 429) {
      const msg = out.status === 402 ? 'Out of try-on credit, so the picture could not be read.' : "The picture couldn't be read right now.";
      return send(res, 502, { error: msg }, problems.join(' | '));
    }
    if (out.error === undefined) break; // the model answered but saw nothing usable
  }
  return send(res, 502, { error: "Couldn't read the shop or price from this picture. You can type them in." }, problems.join(' | '));
};
