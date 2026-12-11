// api/try-on.js — Vercel serverless function for real virtual try-on (FASHN Try-On Max)
//
// Switched on by an environment variable in Vercel (Project → Settings → Environment Variables):
//   FASHN_API_KEY = your key from https://app.fashn.ai (API section)
// Without it, the app shows "try-on isn't switched on yet" and nothing is charged.
//
// POST /api/try-on   { modelImage, productImage, prompt }  → { id }
//   modelImage / productImage: https URL or data:image/... (photos are shrunk in the browser first)
// GET  /api/try-on?id=<id>                                  → { status, imageUrl, error }
//
// The app dresses one garment per call and feeds each result into the next call, so a
// full outfit is layered piece by piece. Each call costs 1 FASHN credit (fast mode, 1K).

const FASHN = 'https://api.fashn.ai/v1';
const MAX_PROMPT = 300;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

// Only accept data URIs or public https images (no internal addresses)
function okImage(v) {
  if (typeof v !== 'string' || !v) return false;
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(v)) return true;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || h.endsWith('.local') || h.endsWith('.internal')) return false;
    return true;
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

module.exports = async (req, res) => {
  const key = process.env.FASHN_API_KEY;
  if (!key) return send(res, 503, { error: 'not_configured', message: 'Real try-on is not switched on yet: add FASHN_API_KEY in Vercel.' });
  if (!sameSite(req)) return send(res, 403, { error: 'forbidden' });

  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const { modelImage, productImage } = body;
      if (!okImage(modelImage) || !okImage(productImage)) return send(res, 400, { error: 'bad_image', message: 'Both a model photo and a garment photo are needed.' });
      const prompt = String(body.prompt || '').slice(0, MAX_PROMPT);
      const r = await fetch(FASHN + '/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model_name: 'tryon-max',
          inputs: {
            model_image: modelImage,
            product_image: productImage,
            prompt,
            resolution: '1k',
            generation_mode: 'fast',
            output_format: 'jpeg',
          },
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.id) {
        const msg = (data && (data.message || data.error)) || ('FASHN error ' + r.status);
        return send(res, r.status === 401 ? 401 : 502, { error: 'start_failed', message: String(msg) });
      }
      return send(res, 200, { id: data.id });
    }

    if (req.method === 'GET') {
      const id = String((req.query && req.query.id) || '');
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

    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'method_not_allowed' });
  } catch (e) {
    return send(res, 500, { error: 'server_error', message: 'Something went wrong talking to the try-on service.' });
  }
};
