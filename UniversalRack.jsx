// UniversalRack.jsx — Screen 1: Home / Universal Rack
// No import/export — global Babel CDN scope



// Reads a photo and shrinks it (longest side 1280px, JPEG on white) so it loads fast
// and stays small enough to send to the try-on service. Falls back to the original file.
function shrinkImage(file, maxSide) {
  const limit = maxSide || 1280;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = (evt) => {
      const original = evt.target.result;
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, limit / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.88));
        } catch (e) { resolve(original); }
      };
      img.onerror = () => resolve(original);
      img.src = original;
    };
    reader.readAsDataURL(file);
  });
}

// A sideways-scrolling row that also works with a mouse: the wheel scrolls it sideways, you can drag it,
// and arrow buttons appear at either end when there's more to see.
function ScrollRow({ style, children, arrows, arrowTop }) {
  const ref = useRef(null);
  const drag = useRef({ down:false, startX:0, startLeft:0, moved:false, suppress:false });
  const [edges, setEdges] = useState({ left:false, right:false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges(prev => (prev.left === left && prev.right === right) ? prev : { left, right });
  }, []);

  useEffect(update);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Mouse wheel (up/down) scrolls the row sideways; at either end the page scrolls as usual
    const onWheel = (e) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // trackpad side swipes already scroll it
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    };
    el.addEventListener('wheel', onWheel, { passive:false });
    el.addEventListener('scroll', update, { passive:true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [update]);

  // Click and drag with a mouse to slide the row
  const onMouseDown = (e) => {
    const el = ref.current;
    if (!el || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
    drag.current = { down:true, startX:e.clientX, startLeft:el.scrollLeft, moved:false, suppress:false };
    const onMove = (ev) => {
      const dx = ev.clientX - drag.current.startX;
      if (!drag.current.moved && Math.abs(dx) > 6) { drag.current.moved = true; el.style.scrollSnapType = 'none'; }
      if (drag.current.moved) el.scrollLeft = drag.current.startLeft - dx;
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      el.style.scrollSnapType = '';
      if (drag.current.moved) drag.current.suppress = true; // a drag isn't a tap on a piece
      drag.current.down = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const onClickCapture = (e) => {
    if (drag.current.suppress) { e.stopPropagation(); e.preventDefault(); drag.current.suppress = false; }
  };

  const nudge = (dir) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.75), behavior:'smooth' });
  };
  const arrowBtn = (side) => ({
    position:'absolute', top: arrowTop || '50%', [side]:'2px', transform:'translateY(-50%)', zIndex:4,
    width:'30px', height:'30px', borderRadius:'50%', border:'1px solid var(--color-sage)',
    background:'rgba(30,27,34,0.92)', color:'var(--color-gold)', fontSize:'1rem', lineHeight:1,
    cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'var(--shadow-md)', padding:0,
  });

  return (
    <div style={{ position:'relative' }}>
      <div ref={ref} onMouseDown={onMouseDown} onClickCapture={onClickCapture} onDragStart={e => e.preventDefault()}
        style={{ display:'flex', overflowX:'auto', scrollbarWidth:'none', WebkitOverflowScrolling:'touch', ...style }}>
        {children}
      </div>
      {arrows !== false && edges.left && <button type="button" aria-label="Scroll left" onClick={() => nudge(-1)} style={arrowBtn('left')}>‹</button>}
      {arrows !== false && edges.right && <button type="button" aria-label="Scroll right" onClick={() => nudge(1)} style={arrowBtn('right')}>›</button>}
    </div>
  );
}

// Reads a picture or a link from the clipboard when a Paste button is pressed (Chrome and Edge ask once for permission)
async function readClipboard() {
  if (navigator.clipboard && navigator.clipboard.read) {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find(t => t.indexOf('image/') === 0);
        if (type) {
          const blob = await it.getType(type);
          return { file: new File([blob], 'Pasted picture.' + (type.split('/')[1] || 'png'), { type }) };
        }
      }
      for (const it of items) {
        if (it.types.indexOf('text/plain') !== -1) return { text: (await (await it.getType('text/plain')).text()).trim() };
      }
    } catch (e) { /* no permission or nothing readable: fall through */ }
  }
  if (navigator.clipboard && navigator.clipboard.readText) {
    try { return { text: (await navigator.clipboard.readText()).trim() }; } catch (e) { /* fall through */ }
  }
  return null;
}

// Category chips, plus your own categories: add one with "+ New", remove one with its small ×
function CategoryPicker({ value, onChange, onAddCategory, onDeleteCategory, onSetCategoryBase }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const current = CATEGORY_BY_VALUE[value];
  const submit = () => {
    const c = onAddCategory ? onAddCategory(text) : null;
    if (c) onChange(c.value);
    setAdding(false);
    setText('');
  };
  const chipStyle = (on) => ({
    padding:'7px 14px', borderRadius:'var(--radius-pill)', fontSize:'0.8rem', fontWeight:500, cursor:'pointer',
    border: on ? 'none' : '1px solid var(--color-border)',
    background: on ? 'var(--color-sage)' : 'var(--color-surface)',
    color: on ? 'var(--color-on-accent)' : 'var(--color-text-muted)',
  });
  return (
    <div style={{ marginBottom:'16px' }}>
      <div style={{ display:'flex', flexWrap:'wrap', gap:'8px' }}>
        {CATEGORIES.map(c => (
          <span key={c.value} style={{ position:'relative', display:'inline-flex' }}>
            <button type="button" aria-pressed={value === c.value} onClick={() => onChange(c.value)}
              style={{ ...chipStyle(value === c.value), paddingRight: c.custom && onDeleteCategory ? '26px' : '14px' }}>{c.label}</button>
            {c.custom && onDeleteCategory && (
              <button type="button" aria-label={'Delete the ' + c.label + ' category'} title="Delete this category"
                onClick={() => { if (window.confirm('Delete the "' + c.label + '" category? Pieces in it move to ' + CATEGORY_BY_VALUE[c.base].label + '.')) { if (value === c.value) onChange(c.base); onDeleteCategory(c.value); } }}
                style={{ position:'absolute', right:'6px', top:'50%', transform:'translateY(-50%)', width:'16px', height:'16px', borderRadius:'50%', border:'none', padding:0, background:'rgba(0,0,0,0.25)', color: value === c.value ? 'var(--color-on-accent)' : 'var(--color-text-muted)', fontSize:'0.7rem', lineHeight:'16px', cursor:'pointer' }}>×</button>
            )}
          </span>
        ))}
        {adding ? (
          <span style={{ display:'inline-flex', gap:'6px', alignItems:'center' }}>
            <input autoFocus value={text} maxLength={24} placeholder="e.g. Jacket" onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } if (e.key === 'Escape') { setAdding(false); setText(''); } }}
              style={{ width:'120px', padding:'7px 12px', borderRadius:'var(--radius-pill)', border:'1px solid var(--color-sage)', fontSize:'0.8rem', outline:'none' }} />
            <button type="button" onClick={submit} disabled={!text.trim()} style={{ ...chipStyle(true), opacity: text.trim() ? 1 : 0.5 }}>Add</button>
            <button type="button" onClick={() => { setAdding(false); setText(''); }} aria-label="Cancel" style={{ background:'none', border:'none', color:'var(--color-text-muted)', cursor:'pointer', fontSize:'1rem' }}>×</button>
          </span>
        ) : (
          onAddCategory && <button type="button" onClick={() => setAdding(true)} style={{ ...chipStyle(false), borderStyle:'dashed', color:'var(--color-gold)' }}>+ New category</button>
        )}
      </div>
      {current && current.custom && onSetCategoryBase && (
        <div style={{ marginTop:'10px', fontSize:'0.76rem', color:'var(--color-text-muted)' }}>
          <div style={{ display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap' }}>
            Where it goes on the body
            <select value={current.base} onChange={e => onSetCategoryBase(current.value, e.target.value)}
              style={{ padding:'4px 8px', borderRadius:'var(--radius-sm)', border:'1px solid var(--color-border)', fontSize:'0.76rem' }}>
              {CATEGORIES.filter(c => !c.custom).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div style={{ fontSize:'0.7rem', color:'var(--color-text-light)', marginTop:'4px' }}>
            The try-on uses this to dress {current.label} in the right place. DRAPE picked {(CATEGORY_BY_VALUE[current.base] || {}).label || 'one'} from the name; change it only if it's wrong.
          </div>
        </div>
      )}
    </div>
  );
}

// Optional shop details for a piece: name, shop, price and the link to it.
// "Read from the picture" asks the AI to read them off a screenshot (a fraction of a cent each time she taps it);
// pasting a shop link fills in the shop and price from the page when those boxes are still empty.
function ShopDetailsFields({ value, onChange, picture }) {
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState('');
  const canRead = typeof picture === 'string' && picture.indexOf('data:image/') === 0;
  const set = (k, v) => onChange(prev => ({ ...prev, [k]: v }));
  const fillEmpty = (found) => onChange(prev => {
    const next = { ...prev };
    ['name', 'shop', 'price'].forEach(k => { if (found[k] && !String(next[k] || '').trim()) next[k] = found[k]; });
    return next;
  });
  const readPicture = async () => {
    if (!canRead || reading) return;
    setReading(true); setNote('');
    try {
      const r = await fetch('/api/read-picture', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ image: picture }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setNote(d.error || "Couldn't read this picture. You can type them in.");
      else if (!d.shop && !d.price && !d.name) setNote("I couldn't see a shop name or price in this picture. You can type them in.");
      else { fillEmpty(d); setNote('Filled in from the picture. Check they look right.'); }
    } catch (e) { setNote("Couldn't read this picture. You can type them in."); }
    setReading(false);
  };
  const lookupLink = async (url) => {
    if (!/^https?:\/\/\S+\.\S+/i.test(url || '')) return;
    if (value.shop && value.price) return;
    try {
      const r = await fetch('/api/import-product?url=' + encodeURIComponent(url));
      if (!r.ok) { if (!value.shop) set('shop', domainOf(url)); return; }
      const d = await r.json();
      fillEmpty({ name: d.name, shop: d.brand || domainOf(url), price: d.price });
    } catch (e) { if (!value.shop) set('shop', domainOf(url)); }
  };
  const box = { width:'100%', padding:'9px 11px', borderRadius:'var(--radius-sm)', border:'1px solid var(--color-border)', fontSize:'0.85rem', outline:'none' };
  const lab = { display:'block', fontSize:'0.68rem', color:'var(--color-text-muted)', margin:'8px 0 3px' };
  return (
    <div style={{ margin:'2px 0 12px' }}>
      {canRead && (
        <button type="button" onClick={readPicture} disabled={reading}
          style={{ width:'100%', padding:'9px', borderRadius:'var(--radius-md)', border:'1px dashed var(--color-gold)', background:'transparent', color:'var(--color-gold)', fontSize:'0.82rem', fontWeight:600, cursor: reading ? 'wait' : 'pointer' }}>
          {reading ? 'Reading the picture…' : '✨ Read shop and price from the picture'}
        </button>
      )}
      {note && <div role="status" style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', marginTop:'6px' }}>{note}</div>}
      <label style={lab} htmlFor="sd-name">Name (optional)</label>
      <input id="sd-name" style={box} value={value.name || ''} onChange={e => set('name', e.target.value)} placeholder="e.g. Linen wide-leg pants" />
      <div style={{ display:'flex', gap:'8px' }}>
        <div style={{ flex:1.4, minWidth:0 }}>
          <label style={lab} htmlFor="sd-shop">Shop (optional)</label>
          <input id="sd-shop" style={box} value={value.shop || ''} onChange={e => set('shop', e.target.value)} placeholder="e.g. Zara" />
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <label style={lab} htmlFor="sd-price">Price (optional)</label>
          <input id="sd-price" style={box} value={value.price || ''} onChange={e => set('price', e.target.value)} placeholder="e.g. EGP 1,200" />
        </div>
      </div>
      <label style={lab} htmlFor="sd-link">Link to it (optional)</label>
      <input id="sd-link" style={box} type="url" inputMode="url" value={value.link || ''} placeholder="Paste the shop link"
        onChange={e => set('link', e.target.value)} onBlur={e => lookupLink(e.target.value.trim())}
        onPaste={e => { const t = (e.clipboardData && e.clipboardData.getData('text/plain') || '').trim(); if (t) setTimeout(() => lookupLink(t), 0); }} />
    </div>
  );
}

// ── Share to DRAPE ──────────────────────────────────────────────────────────
// A shop page can arrive from the phone's Share menu (installed DRAPE, Android) or from the
// "Send to DRAPE" browser button. Both open DRAPE as  /?share=1&url=...  (the phone may put the
// link in "text" instead). The browser button also reads the picture, name and price from the
// page itself, which helps with shops that won't let DRAPE's importer read them.
function readSharedPage(search) {
  let p;
  try { p = new URLSearchParams(search || ''); } catch (e) { return null; }
  if (!['share', 'url', 'text', 'title'].some(k => p.has(k))) return null;
  const firstLink = (v) => { const m = String(v || '').match(/https?:\/\/[^\s<>"']+/i); return m ? m[0].replace(/[),.;!?]+$/, '') : ''; };
  const url = firstLink(p.get('url')) || firstLink(p.get('text')) || firstLink(p.get('title'));
  if (!url) return { url: '', missing: true };
  const clean = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const img = firstLink(p.get('img')).replace(/^http:\/\//i, 'https://'); // some shops list their picture as http
  return {
    url,
    title: clean(p.get('title'), 120),
    img: /^https:\/\//i.test(img) ? img : '',
    price: clean(p.get('price'), 30).replace(/^[A-Z]{3}\s*$/, ''), // a currency with no amount is no price
  };
}

// The browser button: a bookmark that sends the page you're on to this DRAPE
function shareBookmarklet(origin) {
  const code = "(function(){var q=function(s){var e=document.querySelector(s);return e?(e.getAttribute('content')||''):''};"
    + "var i=q('meta[property=\"og:image:secure_url\"]')||q('meta[property=\"og:image\"]')||q('meta[name=\"twitter:image\"]');try{i=i?new URL(i,location.href).href:''}catch(x){i=''}"
    + "var t=q('meta[property=\"og:title\"]')||document.title||'';"
    + "var p=q('meta[property=\"product:price:amount\"]')||q('meta[property=\"og:price:amount\"]')||q('[itemprop=price]');"
    + "var c=q('meta[property=\"product:price:currency\"]')||q('meta[property=\"og:price:currency\"]')||q('[itemprop=priceCurrency]');"
    + "var u='" + origin + "/?share=1&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(t.slice(0,120))+'&img='+encodeURIComponent(i)+'&price='+encodeURIComponent(p?(c?c+' ':'')+p:'');"
    + "var w=window.open(u,'drape');if(!w)location.href=u;})()";
  return 'javascript:' + code;
}

// "Send shops to DRAPE" sheet: how to set up the phone share option and the browser button
function ShareSetupSheet({ onClose }) {
  const origin = window.location.origin;
  const code = shareBookmarklet(origin);
  const linkRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [installEvt, setInstallEvt] = useState(window.__drapeInstallPrompt || null);
  const installed = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const [tab, setTab] = useState(isIOS ? 'iphone' : isAndroid ? 'android' : 'computer');

  useEffect(() => {
    // React sets href through a check that blocks javascript: links, so set it on the element itself
    if (linkRef.current) linkRef.current.setAttribute('href', code);
  });
  useEffect(() => {
    const got = () => setInstallEvt(window.__drapeInstallPrompt || null);
    window.addEventListener('drape-install-ready', got);
    return () => window.removeEventListener('drape-install-ready', got);
  }, []);

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch (e) { window.prompt('Copy this and paste it as the bookmark address:', code); }
  };
  const install = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch (e) { /* closed */ }
    window.__drapeInstallPrompt = null;
    setInstallEvt(null);
  };

  const step = { fontSize:'0.82rem', lineHeight:1.5, color:'var(--color-text)', margin:'0 0 8px' };
  const note = { fontSize:'0.74rem', lineHeight:1.45, color:'var(--color-text-muted)', margin:'4px 0 10px' };
  const btn = { width:'100%', background:'var(--color-sage)', color:'var(--color-on-accent)', border:'none', borderRadius:'var(--radius-md)', padding:'11px', fontSize:'0.9rem', fontWeight:600, cursor:'pointer', margin:'4px 0 10px' };
  const outline = { ...btn, background:'transparent', color:'var(--color-sage)', border:'1px solid var(--color-sage)' };
  const tabs = [['android', 'Android phone'], ['iphone', 'iPhone'], ['computer', 'Computer']];

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:100, display:'flex', alignItems:'flex-end' }} onClick={onClose}>
      <div style={{ background:'var(--color-surface)', width:'100%', maxWidth:'430px', margin:'0 auto', borderRadius:'20px 20px 0 0', padding:'24px', maxHeight:'85vh', overflowY:'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ width:'40px', height:'4px', background:'var(--color-border)', borderRadius:'2px', margin:'0 auto 20px' }} />
        <div style={{ fontFamily:'var(--font-display)', fontSize:'1.4rem', marginBottom:'6px' }}>Send shops to DRAPE</div>
        <div style={note}>While you look at a piece in a shop, send the page here in one tap. DRAPE opens with it ready to add to your rack.</div>
        <div style={{ display:'flex', gap:'6px', margin:'6px 0 14px' }} role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              style={{ flex:1, padding:'7px 4px', borderRadius:'var(--radius-pill)', border: tab === k ? 'none' : '1px solid var(--color-border)', background: tab === k ? 'var(--color-sage)' : 'transparent', color: tab === k ? 'var(--color-on-accent)' : 'var(--color-text)', fontSize:'0.76rem', fontWeight:600, cursor:'pointer' }}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'android' && (
          <>
            {installed ? (
              <div style={{ ...step, color:'var(--color-gold)' }}>✓ DRAPE is on your home screen, so it's already in your Share menu.</div>
            ) : installEvt ? (
              <button style={btn} onClick={install}>📲 Add DRAPE to my home screen</button>
            ) : (
              <p style={step}>1. Open DRAPE in Chrome, tap the ⋮ menu, then <b>Add to Home screen</b> (or <b>Install app</b>) and pick <b>Install</b>.</p>
            )}
            <p style={step}>{installed || installEvt ? '1.' : '2.'} In any shop's app or website, open a piece and tap <b>Share</b>.</p>
            <p style={step}>{installed || installEvt ? '2.' : '3.'} Pick <b>DRAPE</b> from the list. Check the picture and category, then tap <b>Add to Rack</b>.</p>
            <div style={note}>DRAPE shows up in the Share list only after it's installed from Chrome. If it isn't there, tap <b>More</b> at the end of the list.</div>
          </>
        )}

        {tab === 'iphone' && (
          <>
            <div style={note}>iPhones don't let websites join the Share menu, so you add a small "Send to DRAPE" bookmark in Safari instead.</div>
            <button style={outline} onClick={copyCode}>{copied ? '✓ Copied' : '📋 Copy the button code'}</button>
            <p style={step}>1. In Safari, tap the Share icon on any page and pick <b>Add Bookmark</b>. Name it <b>Send to DRAPE</b> and save.</p>
            <p style={step}>2. Tap the 📖 bookmarks icon, then <b>Edit</b>, tap <b>Send to DRAPE</b>, clear the address and paste the code you copied. Tap <b>Done</b>.</p>
            <p style={step}>3. On a shop's product page in Safari, tap 📖 and then <b>Send to DRAPE</b>.</p>
            <div style={note}>This works in Safari, not inside shop apps. In a shop app, use Share, then Copy Link, and paste the link in DRAPE.</div>
          </>
        )}

        {tab === 'computer' && (
          <>
            <p style={step}>1. Show your bookmarks bar: press <b>Ctrl+Shift+B</b> (⌘+Shift+B on a Mac).</p>
            <p style={step}>2. Drag this button up onto the bookmarks bar:</p>
            <div style={{ textAlign:'center', margin:'6px 0 12px' }}>
              <a ref={linkRef} onClick={e => { e.preventDefault(); window.alert('Drag this button onto your bookmarks bar, then use it on a shop page.'); }}
                style={{ display:'inline-block', padding:'9px 18px', borderRadius:'var(--radius-pill)', background:'var(--color-gold)', color:'var(--color-on-accent)', fontWeight:700, fontSize:'0.86rem', textDecoration:'none', cursor:'grab' }}>
                ⬆ Send to DRAPE
              </a>
            </div>
            <p style={step}>3. On a shop's product page, click <b>Send to DRAPE</b> on the bar. DRAPE opens in a tab with the piece ready to add.</p>
            <div style={note}>Can't drag it? <button onClick={copyCode} style={{ background:'none', border:'none', padding:0, color:'var(--color-gold)', textDecoration:'underline', cursor:'pointer', fontSize:'inherit' }}>{copied ? 'Copied' : 'Copy the code'}</button>, then right-click the bookmarks bar, pick <b>Add page</b>, and paste it as the address.</div>
          </>
        )}
        <button style={outline} onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function UniversalRack({ rack, activeOutfit, onAddItem, onRemoveItem, onDeleteItem, onUpdateItem, onImportUrl, onUploadOwn, onImportScreenshot, onOpenFittingRoom, onOpenCollection, onOpenStylist, onAddCategory, onDeleteCategory, onSetCategoryBase, onTryTogether, onClearOutfit, sharedPage }) {
  const collections = shopCollections(rack);
  const [chosenFilter, setActiveFilter] = useState('All');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importStep, setImportStep] = useState(0);
  const [importUrl, setImportUrl] = useState('');
  const [importedItem, setImportedItem] = useState(null);
  const [pendingPhoto, setPendingPhoto] = useState(null);   // an uploaded photo waiting for "what is it?"
  const [editing, setEditing] = useState(null);             // a piece whose name, shop, price or link is being changed
  const [lookingAt, setLookingAt] = useState(null);         // "Goes with it" sheet: { id, matches }
  const [importError, setImportError] = useState('');
  const [pasteHint, setPasteHint] = useState('');
  const [showShareSetup, setShowShareSetup] = useState(false);
  const sharedDone = useRef(false);
  const fileInputRef = useRef(null);
  const importPicRef = useRef(null);
  const pasteRef = useRef(null);

  // Filter tabs: All, then each category that's on the rack, then My Closet
  const filters = ['All'].concat(CATEGORIES.filter(c => rack.some(i => i.category === c.value)).map(c => c.plural), ['My Closet']);

  // If the last piece of a category is removed, its tab goes away, so fall back to All
  const activeFilter = filters.indexOf(chosenFilter) !== -1 ? chosenFilter : 'All';

  const filteredRack = rack.filter(item => {
    if (activeFilter === 'All') return true;
    if (activeFilter === 'My Closet') return item.owned === true;
    const cat = CATEGORIES.find(c => c.plural === activeFilter);
    return cat ? item.category === cat.value : true;
  });

  const isInOutfit = (id) => activeOutfit.some(i => i.id === id);
  const ownedCount = rack.filter(i => i.owned).length;

  const domainOf = (url) => { try { return new URL(url).hostname.replace('www.',''); } catch(e) { return 'Store'; } };

  // hint: what the browser button read from the page itself ({ title, img, price }), used where the importer falls short
  const handleImport = async (urlArg, hint) => {
    const url = String(typeof urlArg === 'string' ? urlArg : importUrl).trim();
    hint = hint || {};
    if (!url) return;
    setImportStep(1);
    setImportError('');
    let item = null;
    let blocked = false;

    // 1. Our own importer (Vercel function): reads Shopify product data or the page's product tags
    try {
      const r = await fetch('/api/import-product?url=' + encodeURIComponent(url));
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        blocked = !!err.blocked;
      } else {
        const d = await r.json();
        if (d && d.name) {
          item = {
            name: d.name,
            brand: d.brand || domainOf(url),
            price: d.price || 'See site',
            imageUrl: d.imageUrl,
            category: guessCategory([d.productType, d.tags, d.name].join(' ')),
          };
        }
      }
    } catch (e) { /* fall through to the next method */ }

    // 2. The page as the browser button saw it (it reads pages that block DRAPE's importer)
    if (!item && hint.title && hint.img) {
      item = { name: hint.title, brand: domainOf(url), price: hint.price || 'See site', imageUrl: hint.img, category: guessCategory(hint.title) };
    }
    if (item && !item.imageUrl && hint.img) item.imageUrl = hint.img;
    if (item && /^see /i.test(item.price || '') && hint.price) item.price = hint.price;

    // 3. Backup: microlink.io link preview
    if (!item) {
      try {
        const r = await fetch('https://api.microlink.io?url=' + encodeURIComponent(url));
        const d = ((await r.json()) || {}).data || {};
        if (d.title && !/pardon our interruption|access denied|security|captcha|just a moment/i.test(d.title)) {
          item = {
            name: d.title,
            brand: d.publisher || d.author || domainOf(url),
            price: d.price || 'See site',
            imageUrl: (d.image && d.image.url && !/logo/i.test(d.image.url)) ? d.image.url : null,
            category: guessCategory(d.title),
          };
        }
      } catch (e) { /* fall through */ }
    }

    // 4. Nothing readable: keep the link so the user can still add it, and ask them for the picture
    if (!item) {
      item = { name: 'Product from ' + domainOf(url), brand: domainOf(url), price: 'See site', imageUrl: null, category: 'top' };
      setImportError(blocked
        ? domainOf(url) + ' doesn\'t let apps read its pages, so I couldn\'t get the details.'
        : 'I couldn\'t read the details from that page.');
    }

    if (item.name.length > 60) item.name = item.name.slice(0, 60) + '...';
    if (!item.imageUrl) { item.imageUrl = NO_PICTURE; item.noImage = true; }
    item.sourceUrl = url;
    setImportedItem(item);
    setImportStep(2);
  };

  // A picture for the imported piece, pasted or chosen, when the shop didn't give one (or gave the wrong one)
  const setImportPicture = (dataUrl) => setImportedItem(prev => prev ? ({ ...prev, imageUrl: dataUrl, noImage: false }) : prev);
  const handleImportPicFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) shrinkImage(file).then(d => { if (d) setImportPicture(d); });
  };

  // Something pasted (Ctrl+V / Cmd+V, or the Paste button): a picture or a product link
  const usePasted = (pasted) => {
    if (!pasted) return false;
    const { dataUrl, name, text } = pasted;
    if (dataUrl) {
      if (showImportModal && importStep === 2) { setImportPicture(dataUrl); return true; }
      if (pendingPhoto) { setPendingPhoto(prev => ({ ...prev, dataUrl })); return true; }
      setShowImportModal(false);
      setPendingPhoto({ kind:'screenshot', file:{ name: name || 'Pasted picture.png' }, dataUrl, category: guessCategory(name || '') });
      return true;
    }
    if (text && /^https?:\/\/\S+$/i.test(text) && !pendingPhoto && !(showImportModal && importStep !== 0)) {
      setImportUrl(text);
      setShowImportModal(true);
      handleImport(text);
      return true;
    }
    return false;
  };

  pasteRef.current = async (e) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const inField = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const fromItems = Array.from(dt.items || []).filter(i => i.kind === 'file' && i.type.indexOf('image/') === 0).map(i => i.getAsFile()).filter(Boolean);
    const file = fromItems[0] || Array.from(dt.files || []).find(f => f.type.indexOf('image/') === 0);
    if (file) {
      e.preventDefault();
      const dataUrl = await shrinkImage(file);
      if (dataUrl) usePasted({ dataUrl, name: file.name && file.name !== 'image.png' ? file.name : 'Pasted picture.png' });
      return;
    }
    if (inField) return; // typing a link into the box: let it paste normally
    const html = dt.getData('text/html') || '';
    const imgSrc = (html.match(/<img[^>]+src=["'](https:\/\/[^"']+)["']/i) || [])[1];
    if (imgSrc) { e.preventDefault(); usePasted({ dataUrl: imgSrc.replace(/&amp;/g, '&') }); return; }
    if (usePasted({ text: (dt.getData('text/plain') || '').trim() })) e.preventDefault();
  };

  // A shop page sent from the Share menu or the browser button: open the import sheet with it
  useEffect(() => {
    if (!sharedPage || sharedDone.current) return;
    sharedDone.current = true;
    if (!sharedPage.url) {
      setImportUrl('');
      setImportStep(0);
      setShowImportModal(true);
      setImportError('');
      setPasteHint('That share had no link in it. Paste the product link here instead.');
      setTimeout(() => setPasteHint(''), 6000);
      return;
    }
    setImportUrl(sharedPage.url);
    setShowImportModal(true);
    handleImport(sharedPage.url, sharedPage);
  }, [sharedPage]);

  useEffect(() => {
    const onPaste = (e) => pasteRef.current && pasteRef.current(e);
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  const handlePasteButton = async () => {
    setPasteHint('');
    const got = await readClipboard();
    if (got && got.file) {
      const dataUrl = await shrinkImage(got.file);
      if (dataUrl && usePasted({ dataUrl, name: 'Pasted picture.png' })) return;
    }
    if (got && got.text && usePasted({ text: got.text })) return;
    setPasteHint(got ? 'Nothing to paste: copy a picture or a product link first.' : 'Press Ctrl+V (or ⌘V on a Mac) to paste.');
    setTimeout(() => setPasteHint(''), 4000);
  };

  const startEdit = (item) => setEditing({ id: item.id, picture: item.imageUrl, owned: item.owned,
    name: item.name || '', shop: item.owned ? '' : (item.brand === 'Added picture' ? '' : (item.brand || '')),
    price: /^see /i.test(item.price || '') ? '' : (item.price || ''), link: item.sourceUrl || '' });
  const saveEdit = () => {
    if (!editing || !onUpdateItem) return;
    const t = (v) => (v || '').trim();
    onUpdateItem(editing.id, { name: t(editing.name), shop: t(editing.shop), price: t(editing.price), link: t(editing.link) });
    setEditing(null);
  };

  // "Goes with it": closet pieces that match a new piece, plus any like it she owns
  const closet = rack.filter(i => i.owned);
  const openGoesWith = (item) => {
    setLookingAt({ id: item.id, loading: true });
    findMatches(item, closet).then(res => setLookingAt(prev => prev && prev.id === item.id ? { id: item.id, ...res } : prev));
  };
  const lookingPiece = lookingAt ? rack.find(i => i.id === lookingAt.id) : null;

  const confirmDelete = (item) => {
    if (onDeleteItem && window.confirm('Remove "' + item.name + '" from your ' + (item.owned ? 'closet' : 'rack') + '?')) onDeleteItem(item.id);
  };

  const addPendingPhoto = () => {
    if (!pendingPhoto) return;
    const { kind, file, dataUrl, category, name, shop, price, link } = pendingPhoto;
    const details = { name: (name || '').trim(), shop: (shop || '').trim(), price: (price || '').trim(), link: (link || '').trim() };
    if (kind === 'own') onUploadOwn({ file, dataUrl, category, details });
    else onImportScreenshot({ file, dataUrl, category, details });
    setPendingPhoto(null);
  };

  const handleAddFromModal = () => {
    if (importedItem) {
      onImportUrl(importUrl, importedItem);
    } else {
      onImportUrl(importUrl);
    }
    setShowImportModal(false);
    setImportStep(0);
    setImportUrl('');
    setImportedItem(null);
    setImportError('');
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    // Read the photo so the closet card shows the real picture
    shrinkImage(file).then(dataUrl => { if (dataUrl) usePasted({ dataUrl, name: file.name }); });
    e.target.value = '';
  };


  const s = {
    wrapper: { minHeight:'100vh', background:'var(--color-bg)', paddingBottom:'140px', fontFamily:'var(--font-body)' },
    header: { background:'var(--color-surface)', padding:'20px 20px 14px', borderBottom:'1px solid var(--color-border)' },
    headerRow: { display:'flex', alignItems:'flex-start', justifyContent:'space-between' },
    appName: { fontFamily:'var(--font-display)', fontSize:'2.6rem', fontWeight:400, letterSpacing:'0.28em', color:'var(--color-text)', lineHeight:1 },
    subtitle: { fontSize:'0.68rem', color:'var(--color-gold)', letterSpacing:'0.15em', textTransform:'uppercase', marginTop:'4px' },
    iconBtn: { background:'none', border:'none', cursor:'pointer', fontSize:'1.3rem', position:'relative', padding:'4px 6px' },
    badge: { position:'absolute', top:'-2px', right:'-2px', background:'var(--color-sage)', color:'var(--color-on-accent)', fontSize:'0.55rem', fontWeight:700, width:'16px', height:'16px', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' },
    importBar: { margin:'14px 16px', padding:'16px', background:'var(--color-surface)', borderRadius:'var(--radius-md)', boxShadow:'var(--shadow-sm)' },
    sageBtnFull: { width:'100%', background:'var(--color-sage)', color:'var(--color-on-accent)', border:'none', borderRadius:'var(--radius-md)', padding:'13px', fontSize:'0.95rem', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:'8px' },
    outlineBtn: { width:'100%', background:'transparent', color:'var(--color-sage)', border:'1px solid var(--color-sage)', borderRadius:'var(--radius-md)', padding:'10px', fontSize:'0.88rem', fontWeight:500, cursor:'pointer', marginTop:'10px' },
    storeNote: { fontSize:'0.72rem', color:'var(--color-text-light)', textAlign:'center', marginTop:'10px' },
    tabsRow: { padding:'0 16px 14px', gap:'8px' },
    grid: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', padding:'0 16px' },
    card: { position:'relative', borderRadius:'var(--radius-md)', overflow:'hidden', background:'var(--color-surface)', boxShadow:'var(--shadow-sm)', cursor:'pointer' },
    imgWrap: (inOutfit) => ({ position:'relative', paddingTop:'133%', overflow:'hidden', outline: inOutfit ? '2.5px solid var(--color-sage)' : 'none', outlineOffset:'-2.5px' }),
    img: { position:'absolute', top:0, left:0, width:'100%', height:'100%', objectFit:'cover' },
    mineBadge: { position:'absolute', top:'8px', left:'8px', background:'var(--color-gold)', color:'var(--color-on-accent)', fontSize:'0.58rem', fontWeight:700, padding:'3px 8px', borderRadius:'var(--radius-pill)', letterSpacing:'0.08em', zIndex:2 },
    addBtn: (inOutfit) => ({ position:'absolute', bottom:'8px', right:'8px', width:'32px', height:'32px', borderRadius:'50%', background: inOutfit ? 'var(--color-sage)' : 'var(--color-cta)', color:'var(--color-on-accent)', border:'none', fontSize:inOutfit?'1rem':'1.2rem', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'var(--shadow-sm)', zIndex:2, transition:'var(--transition)' }),
    trashBtn: { position:'absolute', top:'6px', right:'6px', width:'30px', height:'30px', borderRadius:'50%', background:'rgba(30,27,34,0.78)', border:'1px solid var(--color-border)', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', zIndex:2, padding:0 },
    cardInfo: { padding:'8px 10px 10px' },
    brand: { fontSize:'0.6rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em' },
    name: { fontSize:'0.85rem', fontWeight:600, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:'2px' },
    price: { fontSize:'0.82rem', color:'var(--color-sage-dark)', fontWeight:500, marginTop:'2px' },
    tray: { position:'fixed', bottom:'56px', left:0, right:0, maxWidth:'430px', margin:'0 auto', zIndex:50, background:'var(--color-surface)', padding:'12px 16px 14px', borderTop:'1px solid var(--color-border)', boxShadow:'0 -4px 20px rgba(0,0,0,0.08)', animation:'slideUp 0.3s ease' },
    trayRow: { alignItems:'center', gap:'8px', marginBottom:'10px' },
    trayThumb: { width:'48px', height:'60px', objectFit:'cover', borderRadius:'var(--radius-sm)', flexShrink:0 },
    trayCount: { fontSize:'0.82rem', color:'var(--color-text-muted)', whiteSpace:'nowrap' },
    ctaBtn: { width:'100%', background:'var(--color-cta)', color:'var(--color-on-accent)', border:'none', borderRadius:'var(--radius-md)', padding:'14px', fontFamily:'var(--font-display)', fontSize:'1.1rem', cursor:'pointer', letterSpacing:'0.05em' },
    overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:100, display:'flex', alignItems:'flex-end' },
    sheet: { background:'var(--color-surface)', width:'100%', maxWidth:'430px', margin:'0 auto', borderRadius:'20px 20px 0 0', padding:'24px', maxHeight:'85vh', overflowY:'auto' },
    handle: { width:'40px', height:'4px', background:'var(--color-border)', borderRadius:'2px', margin:'0 auto 20px' },
    sheetTitle: { fontFamily:'var(--font-display)', fontSize:'1.4rem', marginBottom:'16px' },
    urlInput: { width:'100%', padding:'12px 16px', borderRadius:'var(--radius-md)', border:'1px solid var(--color-border)', fontSize:'0.9rem', outline:'none', marginBottom:'12px', fontFamily:'var(--font-body)' },
    spinner: { width:'40px', height:'40px', border:'3px solid var(--color-sage-light)', borderTopColor:'var(--color-sage)', borderRadius:'50%', animation:'spin 1s linear infinite', margin:'20px auto' },
    parsedCard: { display:'flex', gap:'12px', alignItems:'center', background:'var(--color-surface-2)', padding:'12px', borderRadius:'var(--radius-md)', marginBottom:'16px' },
    parsedImg: { width:'64px', height:'80px', objectFit:'cover', borderRadius:'var(--radius-sm)' },
    headsUp: { display:'block', width:'100%', textAlign:'left', marginTop:'6px', padding:'5px 8px', background:'var(--color-surface-2)', border:'1px solid var(--color-gold)', borderRadius:'var(--radius-sm)', color:'var(--color-text)', fontSize:'0.7rem', lineHeight:1.35, cursor:'pointer' },
    goesBtn: { display:'block', width:'100%', marginTop:'6px', padding:'6px 8px', background:'transparent', border:'1px solid var(--color-sage)', borderRadius:'var(--radius-pill)', color:'var(--color-sage)', fontSize:'0.72rem', fontWeight:600, cursor:'pointer' },
    matchRow: { display:'flex', gap:'10px', alignItems:'center', padding:'10px 0', borderTop:'1px solid var(--color-border)' },
    matchImg: { width:'52px', height:'66px', objectFit:'cover', borderRadius:'var(--radius-sm)', flexShrink:0 },
    smallBtn: { background:'var(--color-cta)', color:'var(--color-on-accent)', border:'none', borderRadius:'var(--radius-pill)', padding:'8px 12px', fontSize:'0.75rem', fontWeight:600, cursor:'pointer', whiteSpace:'nowrap', flexShrink:0 },
  };

  return (
    <div style={s.wrapper}
      onDragOver={e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') !== -1) e.preventDefault(); }}
      onDrop={e => {
        const f = e.dataTransfer && Array.from(e.dataTransfer.files || []).find(x => x.type.indexOf('image/') === 0);
        if (!f) return;
        e.preventDefault();
        shrinkImage(f).then(dataUrl => { if (dataUrl) usePasted({ dataUrl, name: f.name }); });
      }}>
      {/* Header */}
      <div style={s.header}>
        <div style={s.headerRow}>
          <div>
            <div style={s.appName}>DRAPE</div>
            <div style={s.subtitle}>Your Universal Wardrobe</div>
          </div>
          <div style={{ display:'flex', gap:'4px', paddingTop:'4px' }}>
            <button style={s.iconBtn} title="My Closet">
              👗
              {ownedCount > 0 && <span style={s.badge}>{ownedCount}</span>}
            </button>
            <button style={s.iconBtn} onClick={onOpenStylist} title="AI Stylist">✦</button>
          </div>
        </div>
      </div>

      {/* Import Bar */}
      <div style={s.importBar}>
        <button style={s.sageBtnFull} onClick={() => { setShowImportModal(true); setImportStep(0); }}>
          <span>⬆</span> Import from any store
        </button>
        {/* One way to add a picture: a photo of something you own or a screenshot of something you want.
            The next step asks which, so it lands on the rack or in My Closet. */}
        <input type="file" ref={fileInputRef} style={{ display:'none' }} accept="image/*" onChange={handleFileChange} />
        <button style={{ ...s.outlineBtn, display:'flex', alignItems:'center', justifyContent:'center', gap:'8px', fontWeight:600 }} onClick={() => fileInputRef.current && fileInputRef.current.click()}>
          📷 Add a picture
        </button>
        <div style={{ fontSize:'0.7rem', color:'var(--color-text-light)', textAlign:'center', marginTop:'6px' }}>
          A screenshot of something you like, or a photo of something you own. You can also drag a picture onto this page.
        </div>
        <button style={{ ...s.outlineBtn, marginTop:'8px', borderStyle:'dashed' }} onClick={handlePasteButton}>
          📋 Paste a picture or link
        </button>
        <div style={{ fontSize:'0.7rem', color: pasteHint ? 'var(--color-gold)' : 'var(--color-text-light)', textAlign:'center', marginTop:'6px' }}>
          {pasteHint || 'On a computer: copy a picture or a product link, then press Ctrl+V anywhere here'}
        </div>
        <button style={{ ...s.outlineBtn, marginTop:'8px' }} onClick={() => setShowShareSetup(true)}>
          📲 Send shops to DRAPE in one tap
        </button>
        <div style={s.storeNote}>Works with Zara, ASOS, Modanisa, Net-a-Porter + 500 more</div>
      </div>
      {showShareSetup && <ShareSetupSheet onClose={() => setShowShareSetup(false)} />}

      {/* Shop collections: open a shop's pieces in the rotating showcase */}
      {collections.length > 0 && onOpenCollection && (
        <ScrollRow style={{ gap:'8px', padding:'0 16px 14px', alignItems:'center' }} arrowTop="calc(50% - 7px)">
          <span style={{ flexShrink:0, fontSize:'0.64rem', letterSpacing:'0.2em', textTransform:'uppercase', color:'var(--color-gold)', fontWeight:600 }}>Collections</span>
          {collections.map(c => (
            <button key={c.brand} onClick={() => onOpenCollection(c.brand)}
              style={{ flexShrink:0, display:'flex', alignItems:'center', gap:'6px', padding:'5px 12px 5px 5px', borderRadius:'var(--radius-pill)', border:'1px solid var(--color-sage)', background:'transparent', color:'var(--color-text)', fontSize:'0.78rem', cursor:'pointer', whiteSpace:'nowrap' }}>
              <img src={c.items[0].imageUrl} alt="" referrerPolicy="no-referrer" style={{ width:'24px', height:'24px', borderRadius:'50%', objectFit:'cover' }} />
              {c.brand} · {c.items.length}
            </button>
          ))}
        </ScrollRow>
      )}

      {/* Filter Tabs */}
      <ScrollRow style={s.tabsRow} arrowTop="calc(50% - 7px)">
        {filters.map(f => (
          <button
            key={f}
            onClick={() => setActiveFilter(f)}
            style={{
              flexShrink:0, padding:'7px 16px', borderRadius:'var(--radius-pill)',
              fontSize:'0.8rem', fontWeight:500, cursor:'pointer', whiteSpace:'nowrap',
              border: activeFilter === f ? 'none' : '1px solid var(--color-border)',
              background: activeFilter === f ? 'var(--color-sage)' : 'var(--color-surface)',
              color: activeFilter === f ? 'var(--color-on-accent)' : 'var(--color-text-muted)',
              transition:'var(--transition)',
            }}
          >{f}</button>
        ))}
      </ScrollRow>

      {/* Section Label */}
      <div style={{ padding:'0 16px 10px', fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.1em', fontWeight:500 }}>
        {filteredRack.length} {activeFilter === 'All' ? 'Pieces' : activeFilter}
      </div>

      {/* Empty state */}
      {filteredRack.length === 0 && (
        <div style={{ margin:'8px 16px 0', padding:'32px 20px', textAlign:'center', background:'var(--color-surface)', borderRadius:'var(--radius-md)', border:'1px dashed var(--color-border)' }}>
          <div style={{ fontSize:'2.2rem', marginBottom:'10px' }}>🧺</div>
          <div style={{ fontFamily:'var(--font-display)', fontSize:'1.4rem', marginBottom:'6px' }}>
            {rack.length === 0 ? 'Your rack is empty' : 'Nothing here yet'}
          </div>
          <div style={{ fontSize:'0.85rem', color:'var(--color-text-muted)', lineHeight:1.5, marginBottom:'18px' }}>
            {rack.length === 0
              ? 'Paste a link from any shop, or upload photos of clothes you already own.'
              : 'No pieces in this category. Add one, or pick another tab.'}
          </div>
          <button style={s.sageBtnFull} onClick={() => { setShowImportModal(true); setImportStep(0); }}>
            + Import from URL
          </button>
          <button style={s.outlineBtn} onClick={() => fileInputRef.current && fileInputRef.current.click()}>
            📷 Add a picture
          </button>
        </div>
      )}

      {/* Garment Grid */}
      <div style={s.grid}>
        {filteredRack.map(item => {
          const inOutfit = isInOutfit(item.id);
          return (
            <div key={item.id} style={s.card}>
              <div style={s.imgWrap(inOutfit)}>
                <img src={item.imageUrl} alt={item.name} style={s.img} loading="lazy" referrerPolicy="no-referrer" />
                {item.owned && <span style={s.mineBadge}>MINE</span>}
                {item.isScreenshot && <span style={{ ...s.mineBadge, background:'var(--color-beige-dark)', top:'auto', bottom:'8px' }}>📸</span>}
                {onDeleteItem && (
                  <button aria-label={'Remove ' + item.name} title="Remove from rack" style={s.trashBtn}
                    onClick={(e) => { e.stopPropagation(); confirmDelete(item); }}>🗑</button>
                )}
                {onUpdateItem && (
                  <button aria-label={'Edit name, shop and price of ' + item.name} title="Edit name, shop and price" style={{ ...s.trashBtn, top:'42px' }}
                    onClick={(e) => { e.stopPropagation(); startEdit(item); }}>✎</button>
                )}
                <button
                  style={s.addBtn(inOutfit)}
                  onClick={(e) => { e.stopPropagation(); inOutfit ? onRemoveItem(item.id) : onAddItem(item); }}
                >
                  {inOutfit ? '✓' : '+'}
                </button>
              </div>
              <div style={s.cardInfo}>
                <div style={s.brand}>{item.brand}</div>
                <div style={s.name}>{item.name}</div>
                <div style={s.price}>{item.price}</div>
                {!item.owned && (() => {
                  const heads = headsUpText(item, closet);
                  return (
                    <>
                      {heads && (
                        <button style={s.headsUp} onClick={(e) => { e.stopPropagation(); openGoesWith(item); }} title="See the ones you own">
                          👀 {heads}
                        </button>
                      )}
                      {closet.length > 0 && onTryTogether && (
                        <button style={s.goesBtn} onClick={(e) => { e.stopPropagation(); openGoesWith(item); }}>✨ Goes with it</button>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Outfit Tray */}
      {activeOutfit.length > 0 && (
        <div style={s.tray}>
          <ScrollRow style={s.trayRow}>
            <div style={{ fontSize:'0.82rem', color:'var(--color-text-muted)', whiteSpace:'nowrap', flexShrink:0 }}>
              {activeOutfit.length} {activeOutfit.length === 1 ? 'item' : 'items'} selected
              {onClearOutfit && (
                <button onClick={onClearOutfit} style={{ display:'block', marginTop:'4px', background:'transparent', border:'1px solid var(--color-border)', borderRadius:'var(--radius-pill)', color:'var(--color-text)', fontSize:'0.72rem', padding:'4px 10px', cursor:'pointer' }}>
                  ✕ Unselect all
                </button>
              )}
            </div>
            {activeOutfit.map(item => (
              <img key={item.id} src={item.imageUrl} alt={item.name} style={s.trayThumb} referrerPolicy="no-referrer" />
            ))}
          </ScrollRow>
          <button style={s.ctaBtn} onClick={onOpenFittingRoom}>
            Enter Fitting Room →
          </button>
        </div>
      )}

      {/* Import URL Modal */}
      {showImportModal && (
        <div style={s.overlay} onClick={() => { setShowImportModal(false); setImportStep(0); }}>
          <div style={s.sheet} onClick={e => e.stopPropagation()}>
            <div style={s.handle} />
            <div style={s.sheetTitle}>Import from Store</div>

            {importStep === 0 && (
              <>
                <input
                  type="text"
                  style={s.urlInput}
                  placeholder="Paste product URL e.g. zara.com/product/..."
                  value={importUrl}
                  onChange={e => setImportUrl(e.target.value)}
                />
                {pasteHint && <div style={{ fontSize:'0.76rem', color:'var(--color-gold)', margin:'-4px 0 10px' }}>{pasteHint}</div>}
                <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={() => handleImport()}>
                  Import Product
                </button>
                <button style={{ ...s.outlineBtn, marginTop:'10px' }} onClick={() => { setShowImportModal(false); setImportStep(0); }}>
                  Cancel
                </button>
              </>
            )}

            {importStep === 1 && (
              <div style={{ textAlign:'center', padding:'20px 0' }}>
                <div style={s.spinner} />
                <div style={{ color:'var(--color-text-muted)', fontSize:'0.9rem' }}>Parsing product details...</div>
              </div>
            )}

            {importStep === 2 && importedItem && (
              <>
                {importError && (
                  <div style={{ fontSize:'0.8rem', color:'var(--color-danger)', marginBottom:'10px', lineHeight:1.45 }}>{importError} You can still add it with your own picture.</div>
                )}
                <div style={s.parsedCard}>
                  <img src={importedItem.imageUrl} alt={importedItem.name} style={s.parsedImg} referrerPolicy="no-referrer" />
                  <div style={{ minWidth:0 }}>
                    <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em' }}>{importedItem.brand}</div>
                    <div style={{ fontWeight:600, marginTop:'4px' }}>{importedItem.name}</div>
                    <div style={{ color:'var(--color-sage-dark)', fontWeight:500, marginTop:'4px' }}>{importedItem.price}</div>
                    <input type="file" ref={importPicRef} accept="image/*" style={{ display:'none' }} onChange={handleImportPicFile} />
                    <button onClick={() => importPicRef.current && importPicRef.current.click()}
                      style={{ marginTop:'6px', background:'none', border:'none', padding:0, color:'var(--color-gold)', fontSize:'0.76rem', cursor:'pointer', textDecoration:'underline' }}>
                      {importedItem.noImage ? 'Choose a picture' : 'Wrong picture? Choose another'}
                    </button>
                  </div>
                </div>
                {importedItem.noImage && (
                  <div style={{ fontSize:'0.76rem', color:'var(--color-text-muted)', margin:'-6px 0 14px', lineHeight:1.45 }}>
                    The shop didn't share a picture. On the product page, right-click the photo and pick "Copy image", then press Ctrl+V here.
                  </div>
                )}
                <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:'8px' }}>Category</div>
                <CategoryPicker value={importedItem.category} onChange={(v) => setImportedItem(prev => ({ ...prev, category: v }))}
                  onAddCategory={onAddCategory} onDeleteCategory={onDeleteCategory} onSetCategoryBase={onSetCategoryBase} />
                <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={handleAddFromModal}>
                  Add to Rack
                </button>
                <button style={{ ...s.outlineBtn }} onClick={() => { setShowImportModal(false); setImportStep(0); }}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {/* What is this photo? Asked after Upload My Own or a screenshot, so shoes, bags and belts land in the right place */}
      {pendingPhoto && (
        <div style={s.overlay} onClick={() => setPendingPhoto(null)}>
          <div style={s.sheet} onClick={e => e.stopPropagation()}>
            <div style={s.handle} />
            <div style={s.sheetTitle}>What is this?</div>
            <div style={s.parsedCard}>
              <img src={pendingPhoto.dataUrl} alt="Your photo" style={s.parsedImg} referrerPolicy="no-referrer" />
              <div style={{ color:'var(--color-text-muted)', fontSize:'0.85rem' }}>
                Pick what it is so it hangs in the right spot.
              </div>
            </div>
            <div style={{ display:'flex', gap:'6px', margin:'4px 0 12px' }} role="radiogroup" aria-label="Is it yours?">
              {[['screenshot', '🛍 I want it', 'Goes on your rack'], ['own', '👗 I own it', 'Goes in My Closet']].map(([kind, label, sub]) => {
                const on = pendingPhoto.kind === kind;
                return (
                  <button key={kind} role="radio" aria-checked={on} onClick={() => setPendingPhoto(prev => ({ ...prev, kind }))}
                    style={{ flex:1, padding:'8px 10px', borderRadius:'var(--radius-md)', border: on ? '2px solid var(--color-gold)' : '1px solid var(--color-border)', background: on ? 'var(--color-surface-2)' : 'transparent', color:'var(--color-text)', cursor:'pointer', textAlign:'left' }}>
                    <div style={{ fontSize:'0.84rem', fontWeight:600 }}>{label}</div>
                    <div style={{ fontSize:'0.68rem', color:'var(--color-text-muted)', marginTop:'2px' }}>{sub}</div>
                  </button>
                );
              })}
            </div>
            <CategoryPicker value={pendingPhoto.category} onChange={(v) => setPendingPhoto(prev => ({ ...prev, category: v }))}
              onAddCategory={onAddCategory} onDeleteCategory={onDeleteCategory} onSetCategoryBase={onSetCategoryBase} />
            {pendingPhoto.kind !== 'own' && (
              <ShopDetailsFields value={pendingPhoto} onChange={setPendingPhoto} picture={pendingPhoto.dataUrl} />
            )}
            <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={addPendingPhoto}>
              {pendingPhoto.kind === 'own' ? 'Add to My Closet' : 'Add to Rack'}
            </button>
            <button style={{ ...s.outlineBtn }} onClick={() => setPendingPhoto(null)}>Cancel</button>
          </div>
        </div>
      )}
      {/* Goes with it: closet pieces that match a new piece, and any like it she already owns */}
      {lookingAt && lookingPiece && (() => {
        const piece = lookingPiece;
        const { same, colourMates } = closetRepeats(piece, closet);
        const heads = headsUpText(piece, closet);
        const similar = same.length ? same : (colourMates.length >= 3 ? colourMates : []);
        const unread = closet.filter(i => !hasTraits(i) && canReadPicture(i)).length;
        return (
          <div style={s.overlay} onClick={() => setLookingAt(null)}>
            <div style={s.sheet} onClick={e => e.stopPropagation()} role="dialog" aria-label="Goes with it">
              <div style={s.handle} />
              <div style={{ display:'flex', gap:'12px', alignItems:'center', marginBottom:'14px' }}>
                <img src={piece.imageUrl} alt={piece.name} style={s.parsedImg} referrerPolicy="no-referrer" />
                <div style={{ minWidth:0 }}>
                  <div style={s.sheetTitle}>Goes with it</div>
                  <div style={{ fontSize:'0.85rem', color:'var(--color-text-muted)', marginTop:'-10px' }}>{piece.name}</div>
                </div>
              </div>

              {heads && (
                <div style={{ background:'var(--color-surface-2)', border:'1px solid var(--color-gold)', borderRadius:'var(--radius-md)', padding:'10px 12px', marginBottom:'14px' }}>
                  <div style={{ fontSize:'0.85rem', fontWeight:600, marginBottom:'8px' }}>👀 Heads-up: {heads.charAt(0).toLowerCase() + heads.slice(1)}</div>
                  <ScrollRow style={{ gap:'8px' }}>
                    {similar.map(i => (
                      <div key={i.id} style={{ width:'64px', flexShrink:0, textAlign:'center' }}>
                        <img src={i.imageUrl} alt={i.name} style={{ ...s.matchImg, width:'64px', height:'80px' }} referrerPolicy="no-referrer" />
                        <div style={{ fontSize:'0.62rem', color:'var(--color-text-muted)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{i.name}</div>
                      </div>
                    ))}
                  </ScrollRow>
                </div>
              )}

              <div style={{ fontSize:'0.78rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:'4px' }}>From your closet</div>
              {lookingAt.loading && <div style={s.spinner} />}
              {!lookingAt.loading && lookingAt.none && (
                <div style={{ fontSize:'0.85rem', color:'var(--color-text-muted)', padding:'10px 0', lineHeight:1.5 }}>
                  Your closet doesn't have pieces of the kind that go with this yet. Add pieces you own with 📷 Add a picture, then "I own it".
                </div>
              )}
              {!lookingAt.loading && !lookingAt.none && lookingAt.picks && lookingAt.picks.length === 0 && (
                <div style={{ fontSize:'0.85rem', color:'var(--color-text-muted)', padding:'10px 0' }}>Nothing in your closet is a strong match for this one.</div>
              )}
              {!lookingAt.loading && (lookingAt.picks || []).map(p => (
                <div key={p.item.id} style={s.matchRow}>
                  <img src={p.item.imageUrl} alt={p.item.name} style={s.matchImg} referrerPolicy="no-referrer" />
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:'0.85rem', fontWeight:600, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{p.item.name}</div>
                    {p.why && <div style={{ fontSize:'0.75rem', color:'var(--color-text-muted)', lineHeight:1.35 }}>{p.why}</div>}
                  </div>
                  <button style={s.smallBtn} onClick={() => { setLookingAt(null); onTryTogether([piece, p.item]); }}>Try together</button>
                </div>
              ))}
              {!lookingAt.loading && unread > 0 && (
                <div style={{ fontSize:'0.72rem', color:'var(--color-text-light)', marginTop:'10px' }}>
                  Still getting to know {unread} of your closet {unread === 1 ? 'piece' : 'pieces'}, so suggestions get better in a minute.
                </div>
              )}
              <button style={{ ...s.outlineBtn, marginTop:'16px' }} onClick={() => setLookingAt(null)}>Close</button>
            </div>
          </div>
        );
      })()}
      {/* Change a piece's name, shop, price or link */}
      {editing && (
        <div style={s.overlay} onClick={() => setEditing(null)}>
          <div style={s.sheet} onClick={e => e.stopPropagation()} role="dialog" aria-label="Edit piece">
            <div style={s.handle} />
            <div style={s.sheetTitle}>Edit details</div>
            <ShopDetailsFields value={editing} onChange={setEditing} picture={editing.picture} />
            <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={saveEdit}>Save</button>
            <button style={{ ...s.outlineBtn }} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
