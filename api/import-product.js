// api/import-product.js — Vercel serverless function
// GET /api/import-product?url=<product page URL>
// Reads a shop's product page on the server (no browser CORS limits) and returns
// { name, brand, price, imageUrl, productType, tags, source }.
// 1. Shopify stores: reads /products/<handle>.json (title, photo) and the page in the shopper's own
//    country (?country=EG), so the price comes in the currency the shop shows them, not the shop's base one.
// 2. Any other store: reads the page's JSON-LD "Product" data and Open Graph tags.
// 3. Pages that build themselves with JavaScript (no product tags): picks the product photo out of the
//    image links in the page, preferring ones that carry the product's code or name.

const TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 3_000_000;
// Some shops only answer an honest bot name, others only a browser name, so the page is tried with both
const BOT_UA = 'Mozilla/5.0 (compatible; DrapeImporter/1.0; +https://virtual-fitting-room-topaz.vercel.app)';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA = BOT_UA;

function isPrivateHost(host) {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\[?[0-9a-f:]+\]?$/i.test(h) && h.includes(':')) return true; // IPv6 literal
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function fetchWithTimeout(url, accept, country, ua) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const headers = { 'User-Agent': ua || UA, Accept: accept };
  // Shopify Markets reads this cookie to show the shop in the shopper's country and currency
  if (country) headers.Cookie = 'localization=' + country;
  try {
    return await fetch(url, { headers, redirect: 'follow', signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatPrice(amount, currency) {
  const n = Number(amount);
  if (!amount || Number.isNaN(n)) return '';
  const num = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? currency + ' ' + num : num;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .trim();
}

function shopifyImage(src) {
  if (!src) return null;
  if (src.startsWith('//')) src = 'https:' + src;
  if (/cdn\.shopify\.com/.test(src) && !/[?&]width=/.test(src)) src += (src.includes('?') ? '&' : '?') + 'width=600';
  return src;
}

async function tryShopify(target) {
  const m = target.pathname.match(/\/products\/([^/?#]+)/);
  if (!m) return null;
  const jsonUrl = target.origin + '/products/' + m[1] + '.json';
  const res = await fetchWithTimeout(jsonUrl, 'application/json');
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const p = data && data.product;
  if (!p || !p.title) return null;
  // Use the variant from ?variant= if given, else the first one
  const wanted = target.searchParams.get('variant');
  const variant = (p.variants || []).find(v => String(v.id) === wanted) || (p.variants || [])[0] || {};
  const img = (variant.image_id && (p.images || []).find(i => i.id === variant.image_id)) || p.image || (p.images || [])[0];
  return {
    name: p.title,
    vendor: p.vendor || '',
    price: formatPrice(variant.price, variant.price_currency),
    imageUrl: shopifyImage(img && img.src),
    productType: p.product_type || '',
    tags: typeof p.tags === 'string' ? p.tags : (p.tags || []).join(', '),
    source: 'shopify',
  };
}

function metaTag(html, key) {
  const re1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + key + '["\'][^>]*content=["\']([^"\']*)["\']', 'i');
  const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + key + '["\']', 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeEntities(m[1]) : '';
}

function findJsonLdProduct(html) {
  const blocks = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of blocks) {
    const body = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    let data;
    try { data = JSON.parse(body); } catch (e) { continue; }
    const queue = Array.isArray(data) ? [...data] : [data];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      const type = node['@type'];
      if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) return node;
      if (Array.isArray(node['@graph'])) queue.push(...node['@graph']);
    }
  }
  return null;
}

// Returns { html, blocked }: blocked when the shop answered with a bot check or "forbidden" every time
async function readHtml(target, country) {
  let href = target.href;
  if (country) {
    const u = new URL(target.href);
    u.searchParams.set('country', country);
    href = u.href;
  }
  let fallback = '';
  let refused = 0;
  for (const ua of [BOT_UA, BROWSER_UA]) {
    try {
      const res = await fetchWithTimeout(href, 'text/html,application/xhtml+xml', country, ua);
      if (!res.ok) { if ([401, 403, 429, 503].indexOf(res.status) !== -1) refused++; continue; }
      const text = (await res.text()).slice(0, MAX_HTML_BYTES);
      if (!looksBlocked(text)) return { html: text, blocked: false };
      fallback = fallback || text;
      refused++;
    } catch (e) { /* timed out: try the next name */ }
  }
  return { html: fallback, blocked: refused === 2 };
}

// A JSON-LD image can be a string, a list, or an ImageObject
function ldImageUrl(img) {
  if (!img) return '';
  if (Array.isArray(img)) return ldImageUrl(img[0]);
  if (typeof img === 'object') return img.url || img.contentUrl || '';
  return String(img);
}

const BAD_IMAGE = /logo|icon|flag|sprite|favicon|banner|placeholder|payment|visa|mastercard|paypal|avatar|badge|social|facebook|instagram|twitter|tiktok|youtube|pinterest|whatsapp|loader|spinner|blank|pixel|tracking|\.svg|\.gif/i;
const GENERIC_WORDS = new Set(['products', 'product', 'item', 'items', 'collections', 'collection', 'shop', 'store', 'www', 'html', 'index', 'women', 'woman', 'men', 'ladies', 'online', 'buy', 'sale', 'new', 'with', 'and', 'the', 'for', 'gold', 'silver']);

// Words and numbers from the page address that a product photo's address often repeats (a SKU, item number or slug)
function urlTokens(target) {
  const parts = decodeURIComponent(target.pathname + ' ' + target.search).toLowerCase().split(/[^a-z0-9]+/);
  const ids = [], words = [];
  for (const p of parts) {
    if (/^\d{5,}$/.test(p)) ids.push(p);
    else if (p.length >= 4 && !/^\d+$/.test(p) && !GENERIC_WORDS.has(p)) words.push(p);
  }
  return { ids, words };
}

// Every image address written anywhere in the page, including inside JSON the site uses to build itself
function imageCandidates(html, target) {
  const text = html.replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const re = /(?:https?:)?\/\/[^\s"'<>()\\,]+?\.(?:jpe?g|png|webp|avif)(?:\?[^\s"'<>()\\]*)?/gi;
  const seen = new Map();
  let m, order = 0;
  while ((m = re.exec(text)) && seen.size < 400) {
    let u = m[0];
    if (u.startsWith('//')) u = 'https:' + u;
    const key = u.split('?')[0];
    if (seen.has(key)) { seen.get(key).count++; continue; }
    seen.set(key, { url: u, count: 1, order: order++ });
  }
  const { ids, words } = urlTokens(target);
  const out = [];
  for (const c of seen.values()) {
    const lower = c.url.toLowerCase();
    let score = 0;
    if (BAD_IMAGE.test(lower)) score -= 12;
    if (ids.some(id => lower.includes(id))) score += 10;
    score += Math.min(4, words.filter(w => lower.includes(w)).length);
    if (/ebayimg\.com\/images\/g\//.test(lower)) score += 6;
    if (/\/products?\//.test(lower)) score += 3;
    if (/s-l(1600|1200|960)|1440w|1280w|960w|large|zoom|_1200|_1000|original/.test(lower)) score += 1;
    if (/thumb|_small|50x|100x|s-l(64|140|225)\b/.test(lower)) score -= 2;
    if (c.count > 1) score += 1;
    out.push({ url: c.url, score, order: c.order });
  }
  out.sort((a, b) => b.score - a.score || a.order - b.order);
  return out;
}

// Price written in the JSON a JavaScript shop builds its page from (e.g. "price":29435 with "currency":"EGP")
function embeddedPrice(html) {
  // Quotes may be escaped (\"price\") when the data sits inside a script string
  const q = '\\\\?"';
  const curRe = new RegExp(q + '(?:priceCurrency|currency_code|currencyCode|currency)' + q + '\\s*:\\s*' + q + '([A-Z]{3})' + q, 'g');
  const priceRe = new RegExp(q + '(price|sale_price|salePrice|calculated_price|calculatedPrice|finalPrice|final_price|amount)' + q + '\\s*:\\s*' + q + '?(\\d[\\d,]*(?:\\.\\d+)?)', 'g');
  let best = null;
  let cur;
  while ((cur = curRe.exec(html))) {
    const from = Math.max(0, cur.index - 1500);
    const near = html.slice(from, cur.index + 1500);
    let m;
    priceRe.lastIndex = 0;
    while ((m = priceRe.exec(near))) {
      const dist = Math.abs(from + m.index - cur.index);
      // "amount" is too vague unless it sits right next to the currency
      if (m[1] === 'amount' && dist > 300) continue;
      const amount = m[2].replace(/,/g, '');
      if (!(parseFloat(amount) > 0)) continue;
      const rank = (m[1] === 'amount' ? 1000 : 0) + dist;
      if (!best || rank < best.rank) best = { amount, currency: cur[1], rank };
    }
  }
  return best ? { amount: best.amount, currency: best.currency } : null;
}

function fromHtml(html, target) {
  const ld = findJsonLdProduct(html) || {};
  const variant = Array.isArray(ld.hasVariant) ? ld.hasVariant[0] || {} : {};
  let offers = ld.offers || variant.offers || {};
  if (Array.isArray(offers)) offers = offers[0] || {};
  if (offers.offers) offers = Array.isArray(offers.offers) ? offers.offers[0] || {} : offers.offers;
  const ldBrand = ld.brand && (typeof ld.brand === 'string' ? ld.brand : ld.brand.name);
  let amount = metaTag(html, 'product:price:amount') || metaTag(html, 'og:price:amount') || offers.price || offers.lowPrice || (offers.priceSpecification || {}).price;
  let currency = metaTag(html, 'product:price:currency') || metaTag(html, 'og:price:currency') || offers.priceCurrency || (offers.priceSpecification || {}).priceCurrency;
  if (!amount) {
    const e = embeddedPrice(html);
    if (e) { amount = e.amount; currency = e.currency; }
  }
  const titleTag = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];

  // Picture: product data first, then the page's share picture, then the best image found in the page
  const ogImage = metaTag(html, 'og:image:secure_url') || metaTag(html, 'og:image') || metaTag(html, 'twitter:image') || metaTag(html, 'twitter:image:src');
  const linkImage = (html.match(/<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i) || [])[1];
  const itempropImage = (html.match(/<(?:img|meta|link)[^>]+itemprop=["']image["'][^>]*(?:src|content|href)=["']([^"']+)["']/i) || [])[1];
  let imageUrl = decodeEntities(ldImageUrl(ld.image) || ldImageUrl(variant.image));
  if (!imageUrl && ogImage && !BAD_IMAGE.test(ogImage)) imageUrl = ogImage;
  if (!imageUrl && itempropImage && !BAD_IMAGE.test(itempropImage)) imageUrl = decodeEntities(itempropImage);
  if (!imageUrl && linkImage && !BAD_IMAGE.test(linkImage)) imageUrl = decodeEntities(linkImage);
  if (!imageUrl) {
    const best = imageCandidates(html, target)[0];
    if (best && best.score >= 3) imageUrl = best.url;
  }
  return {
    name: decodeEntities(ld.name) || metaTag(html, 'og:title') || metaTag(html, 'twitter:title') || decodeEntities(titleTag),
    vendor: decodeEntities(ldBrand),
    siteName: metaTag(html, 'og:site_name'),
    price: formatPrice(String(amount || '').replace(/,/g, ''), currency),
    hasCurrency: !!currency,
    imageUrl,
    productType: decodeEntities(typeof ld.category === 'string' ? ld.category : ''),
  };
}

// Pages that say they are a bot check rather than the product
function looksBlocked(html) {
  return /pardon our interruption|access denied|are you a robot|captcha|checking your browser|just a moment\.\.\./i.test(html.slice(0, 20000));
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  let target;
  try {
    target = new URL(String((req.query && req.query.url) || ''));
  } catch (e) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Please paste a full product link (starting with https://).' }));
  }
  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'That link is not a public web page.' }));
  }

  const host = target.hostname.replace(/^www\./, '');
  // The shopper's country (Vercel adds it from their connection), so shops that change currency by country show theirs
  const rawCountry = String((req.query && req.query.country) || req.headers['x-vercel-ip-country'] || '').toUpperCase();
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : '';
  const maybeShopify = /\/products\//.test(target.pathname);
  try {
    // Shopify JSON and the page HTML in parallel; HTML gives the store name, the local price, and covers non-Shopify shops.
    const [shop, read] = await Promise.all([
      tryShopify(target).catch(() => null),
      readHtml(target, maybeShopify ? country : '').catch(() => ({ html: '', blocked: false })),
    ]);
    const html = read.html;
    const blocked = read.blocked && !(html && findJsonLdProduct(html));
    const page = html && !blocked ? fromHtml(html, target) : {};
    const name = (shop && shop.name) || page.name;
    if (!name) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: blocked ? 'That shop blocks apps from reading its pages.' : 'Could not read product details from that page.', blocked: !!blocked }));
    }
    let imageUrl = (shop && shop.imageUrl) || page.imageUrl || null;
    if (imageUrl && imageUrl.startsWith('//')) imageUrl = 'https:' + imageUrl;
    if (imageUrl && imageUrl.startsWith('/')) imageUrl = target.origin + imageUrl;
    if (imageUrl && imageUrl.startsWith('http://')) imageUrl = 'https://' + imageUrl.slice(7);
    // The page's price is in the currency the shop shows this shopper; Shopify's JSON is in the shop's base currency
    const price = (page.price && page.hasCurrency) ? page.price : ((shop && shop.price) || page.price || '');
    const result = {
      name,
      brand: page.siteName || (shop && shop.vendor) || page.vendor || host,
      price,
      imageUrl,
      productType: (shop && shop.productType) || page.productType || '',
      tags: (shop && shop.tags) || '',
      source: shop ? 'shopify' : 'page',
    };
    res.setHeader('Cache-Control', 'private, no-store');
    res.statusCode = 200;
    return res.end(JSON.stringify(result));
  } catch (e) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: 'The store did not respond. Try again in a moment.' }));
  }
};
