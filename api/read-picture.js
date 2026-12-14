// api/read-picture.js — reads the shop name, piece name and price off a screenshot, so they can be filled in for the shopper.
//
// POST /api/read-picture { image: 'data:image/...;base64,...' } → { shop, name, price }   (each '' when not visible)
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

async function ask(model, image, key) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(CHAT, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'DRAPE' },
      body: JSON.stringify({
        model,
        max_tokens: 200,
        temperature: 0,
        messages: [{ role: 'user', content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: image } },
        ] }],
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { status: r.status, error: (d.error && d.error.message) || ('HTTP ' + r.status) };
    const msg = d.choices && d.choices[0] && d.choices[0].message;
    const content = msg && (typeof msg.content === 'string' ? msg.content
      : Array.isArray(msg.content) ? msg.content.map(p => p.text || '').join('') : '');
    return { result: parseAnswer(content), raw: content };
  } catch (e) {
    return { status: 0, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) };
  } finally { clearTimeout(timer); }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return send(res, 503, { error: "Reading pictures isn't switched on yet." }, 'no OPENROUTER_API_KEY');
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch (e) { return send(res, 400, { error: "That picture couldn't be read." }, 'bad json'); }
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
