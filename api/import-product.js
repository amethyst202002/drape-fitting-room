// api/import-product.js — Vercel serverless function
// GET /api/import-product?url=<product page URL>
// Reads a shop's product page on the server (no browser CORS limits) and returns
// { name, brand, price, imageUrl, productType, tags, source }.
// 1. Shopify stores: reads /products/<handle>.json (title, price + currency, photo).
// 2. Any other store: reads the page's Open Graph tags and JSON-LD "Product" data.

const TIMEOUT_MS = 8000;
const MAX_HTML_BYTES = 2_000_000;
const UA = 'Mozilla/5.0 (compatible; DrapeImporter/1.0; +https://virtual-fitting-room-topaz.vercel.app)';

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

async function fetchWithTimeout(url, accept) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, redirect: 'follow', signal: ctrl.signal });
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

async function readHtml(target) {
  const res = await fetchWithTimeout(target.href, 'text/html,application/xhtml+xml');
  if (!res.ok) return '';
  const text = await res.text();
  return text.slice(0, MAX_HTML_BYTES);
}

function fromHtml(html) {
  const ld = findJsonLdProduct(html) || {};
  const offers = Array.isArray(ld.offers) ? ld.offers[0] : (ld.offers || {});
  const ldImage = Array.isArray(ld.image) ? ld.image[0] : ld.image;
  const ldBrand = ld.brand && (typeof ld.brand === 'string' ? ld.brand : ld.brand.name);
  const amount = metaTag(html, 'product:price:amount') || metaTag(html, 'og:price:amount') || offers.price || (offers.priceSpecification || {}).price;
  const currency = metaTag(html, 'product:price:currency') || metaTag(html, 'og:price:currency') || offers.priceCurrency;
  const titleTag = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
  return {
    name: decodeEntities(ld.name) || metaTag(html, 'og:title') || metaTag(html, 'twitter:title') || decodeEntities(titleTag),
    vendor: decodeEntities(ldBrand),
    siteName: metaTag(html, 'og:site_name'),
    price: formatPrice(String(amount || '').replace(/,/g, ''), currency),
    imageUrl: (typeof ldImage === 'object' && ldImage ? ldImage.url : ldImage) || metaTag(html, 'og:image') || metaTag(html, 'twitter:image'),
    productType: decodeEntities(ld.category),
  };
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
  try {
    // Shopify JSON and the page HTML in parallel; HTML gives the store name and covers non-Shopify shops.
    const [shop, html] = await Promise.all([
      tryShopify(target).catch(() => null),
      readHtml(target).catch(() => ''),
    ]);
    const page = html ? fromHtml(html) : {};
    const name = (shop && shop.name) || page.name;
    if (!name) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: 'Could not read product details from that page.' }));
    }
    let imageUrl = (shop && shop.imageUrl) || page.imageUrl || null;
    if (imageUrl && imageUrl.startsWith('//')) imageUrl = 'https:' + imageUrl;
    if (imageUrl && imageUrl.startsWith('/')) imageUrl = target.origin + imageUrl;
    const result = {
      name,
      brand: page.siteName || (shop && shop.vendor) || page.vendor || host,
      price: (shop && shop.price) || page.price || '',
      imageUrl,
      productType: (shop && shop.productType) || page.productType || '',
      tags: (shop && shop.tags) || '',
      source: shop ? 'shopify' : 'page',
    };
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    res.statusCode = 200;
    return res.end(JSON.stringify(result));
  } catch (e) {
    res.statusCode = 502;
    return res.end(JSON.stringify({ error: 'The store did not respond. Try again in a moment.' }));
  }
};
