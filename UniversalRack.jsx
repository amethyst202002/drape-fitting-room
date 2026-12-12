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

function UniversalRack({ rack, activeOutfit, onAddItem, onRemoveItem, onImportUrl, onUploadOwn, onImportScreenshot, onOpenFittingRoom, onOpenCollection, onOpenStylist }) {
  const collections = shopCollections(rack);
  const [chosenFilter, setActiveFilter] = useState('All');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importStep, setImportStep] = useState(0);
  const [importUrl, setImportUrl] = useState('');
  const [importedItem, setImportedItem] = useState(null);
  const [pendingPhoto, setPendingPhoto] = useState(null);   // an uploaded photo waiting for "what is it?"
  const fileInputRef = useRef(null);
  const screenshotInputRef = useRef(null);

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

  const handleImport = async () => {
    const url = importUrl.trim();
    if (!url) return;
    setImportStep(1);
    let item = null;

    // 1. Our own importer (Vercel function): reads Shopify product data or the page's product tags
    try {
      const r = await fetch('/api/import-product?url=' + encodeURIComponent(url));
      if (r.ok) {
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

    // 2. Backup: microlink.io link preview
    if (!item) {
      try {
        const r = await fetch('https://api.microlink.io?url=' + encodeURIComponent(url));
        const d = ((await r.json()) || {}).data || {};
        if (d.title) {
          item = {
            name: d.title,
            brand: d.publisher || d.author || domainOf(url),
            price: d.price || 'See site',
            imageUrl: (d.image && d.image.url) || null,
            category: guessCategory(d.title),
          };
        }
      } catch (e) { /* fall through */ }
    }

    // 3. Nothing readable: keep the link with a placeholder so the user can still add it
    if (!item) {
      item = { name: 'Product from ' + domainOf(url), brand: domainOf(url), price: 'See site', imageUrl: null, category: 'top' };
    }

    if (item.name.length > 60) item.name = item.name.slice(0, 60) + '...';
    if (!item.imageUrl) item.imageUrl = 'https://picsum.photos/seed/import' + Date.now() + '/400/500';
    item.sourceUrl = url;
    setImportedItem(item);
    setImportStep(2);
  };

  const addPendingPhoto = () => {
    if (!pendingPhoto) return;
    const { kind, file, dataUrl, category } = pendingPhoto;
    if (kind === 'own') onUploadOwn({ file, dataUrl, category });
    else onImportScreenshot({ file, dataUrl, category });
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
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    // Read the photo so the closet card shows the real picture
    shrinkImage(file).then(dataUrl => { if (dataUrl) setPendingPhoto({ kind:'own', file, dataUrl, category: guessCategory(file.name) }); });
    e.target.value = '';
  };

  const handleScreenshotChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    shrinkImage(file).then(dataUrl => { if (dataUrl) setPendingPhoto({ kind:'screenshot', file, dataUrl, category: guessCategory(file.name) }); });
    // reset input so same file can be re-selected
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
    tabsRow: { display:'flex', overflowX:'auto', padding:'0 16px 14px', gap:'8px', scrollbarWidth:'none', WebkitOverflowScrolling:'touch' },
    grid: { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', padding:'0 16px' },
    card: { position:'relative', borderRadius:'var(--radius-md)', overflow:'hidden', background:'var(--color-surface)', boxShadow:'var(--shadow-sm)', cursor:'pointer' },
    imgWrap: (inOutfit) => ({ position:'relative', paddingTop:'133%', overflow:'hidden', outline: inOutfit ? '2.5px solid var(--color-sage)' : 'none', outlineOffset:'-2.5px' }),
    img: { position:'absolute', top:0, left:0, width:'100%', height:'100%', objectFit:'cover' },
    mineBadge: { position:'absolute', top:'8px', left:'8px', background:'var(--color-gold)', color:'var(--color-on-accent)', fontSize:'0.58rem', fontWeight:700, padding:'3px 8px', borderRadius:'var(--radius-pill)', letterSpacing:'0.08em', zIndex:2 },
    addBtn: (inOutfit) => ({ position:'absolute', bottom:'8px', right:'8px', width:'32px', height:'32px', borderRadius:'50%', background: inOutfit ? 'var(--color-sage)' : 'var(--color-cta)', color:'var(--color-on-accent)', border:'none', fontSize:inOutfit?'1rem':'1.2rem', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'var(--shadow-sm)', zIndex:2, transition:'var(--transition)' }),
    cardInfo: { padding:'8px 10px 10px' },
    brand: { fontSize:'0.6rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em' },
    name: { fontSize:'0.85rem', fontWeight:600, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:'2px' },
    price: { fontSize:'0.82rem', color:'var(--color-sage-dark)', fontWeight:500, marginTop:'2px' },
    tray: { position:'fixed', bottom:'56px', left:0, right:0, maxWidth:'430px', margin:'0 auto', zIndex:50, background:'var(--color-surface)', padding:'12px 16px 14px', borderTop:'1px solid var(--color-border)', boxShadow:'0 -4px 20px rgba(0,0,0,0.08)', animation:'slideUp 0.3s ease' },
    trayRow: { display:'flex', alignItems:'center', gap:'8px', overflowX:'auto', marginBottom:'10px', scrollbarWidth:'none' },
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
  };

  return (
    <div style={s.wrapper}>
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
        <input type="file" ref={fileInputRef} style={{ display:'none' }} accept="image/*" onChange={handleFileChange} />
        <button style={s.outlineBtn} onClick={() => fileInputRef.current && fileInputRef.current.click()}>
          + Upload My Own
        </button>

        {/* Screenshot import — camera icon, prominent */}
        <input type="file" ref={screenshotInputRef} style={{ display:'none' }} accept="image/*" capture="environment" onChange={handleScreenshotChange} />
        <button
          style={{ ...s.outlineBtn, marginTop:'8px', display:'flex', alignItems:'center', justifyContent:'center', gap:'8px', borderColor:'var(--color-beige-dark)', color:'var(--color-beige-dark)', fontWeight:600 }}
          onClick={() => screenshotInputRef.current && screenshotInputRef.current.click()}
        >
          📸 Add Screenshot from Any Site
        </button>
        <div style={{ fontSize:'0.7rem', color:'var(--color-text-light)', textAlign:'center', marginTop:'6px' }}>
          Screenshot a product anywhere → upload here ✦ no sharing required
        </div>
        <div style={s.storeNote}>Works with Zara, ASOS, Modanisa, Net-a-Porter + 500 more</div>
      </div>

      {/* Shop collections: open a shop's pieces in the rotating showcase */}
      {collections.length > 0 && onOpenCollection && (
        <div style={{ display:'flex', gap:'8px', overflowX:'auto', padding:'0 16px 14px', scrollbarWidth:'none', alignItems:'center' }}>
          <span style={{ flexShrink:0, fontSize:'0.64rem', letterSpacing:'0.2em', textTransform:'uppercase', color:'var(--color-gold)', fontWeight:600 }}>Collections</span>
          {collections.map(c => (
            <button key={c.brand} onClick={() => onOpenCollection(c.brand)}
              style={{ flexShrink:0, display:'flex', alignItems:'center', gap:'6px', padding:'5px 12px 5px 5px', borderRadius:'var(--radius-pill)', border:'1px solid var(--color-sage)', background:'transparent', color:'var(--color-text)', fontSize:'0.78rem', cursor:'pointer', whiteSpace:'nowrap' }}>
              <img src={c.items[0].imageUrl} alt="" style={{ width:'24px', height:'24px', borderRadius:'50%', objectFit:'cover' }} />
              {c.brand} · {c.items.length}
            </button>
          ))}
        </div>
      )}

      {/* Filter Tabs */}
      <div style={s.tabsRow}>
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
      </div>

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
            + Upload My Own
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
                <img src={item.imageUrl} alt={item.name} style={s.img} loading="lazy" />
                {item.owned && <span style={s.mineBadge}>MINE</span>}
                {item.isScreenshot && <span style={{ ...s.mineBadge, background:'var(--color-beige-dark)', left:'auto', right:'8px' }}>📸</span>}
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
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Outfit Tray */}
      {activeOutfit.length > 0 && (
        <div style={s.tray}>
          <div style={s.trayRow}>
            <div style={{ fontSize:'0.82rem', color:'var(--color-text-muted)', whiteSpace:'nowrap', flexShrink:0 }}>
              {activeOutfit.length} {activeOutfit.length === 1 ? 'item' : 'items'} selected
            </div>
            {activeOutfit.map(item => (
              <img key={item.id} src={item.imageUrl} alt={item.name} style={s.trayThumb} />
            ))}
          </div>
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
                <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={handleImport}>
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
                <div style={s.parsedCard}>
                  <img src={importedItem.imageUrl} alt={importedItem.name} style={s.parsedImg} />
                  <div>
                    <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em' }}>{importedItem.brand}</div>
                    <div style={{ fontWeight:600, marginTop:'4px' }}>{importedItem.name}</div>
                    <div style={{ color:'var(--color-sage-dark)', fontWeight:500, marginTop:'4px' }}>{importedItem.price}</div>
                  </div>
                </div>
                <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:'8px' }}>Category</div>
                <div style={{ display:'flex', flexWrap:'wrap', gap:'8px', marginBottom:'16px' }}>
                  {CATEGORIES.map(c => (
                    <button
                      key={c.value}
                      onClick={() => setImportedItem(prev => ({ ...prev, category: c.value }))}
                      style={{
                        padding:'7px 14px', borderRadius:'var(--radius-pill)', fontSize:'0.8rem', fontWeight:500, cursor:'pointer',
                        border: importedItem.category === c.value ? 'none' : '1px solid var(--color-border)',
                        background: importedItem.category === c.value ? 'var(--color-sage)' : 'var(--color-surface)',
                        color: importedItem.category === c.value ? 'var(--color-on-accent)' : 'var(--color-text-muted)',
                      }}
                    >{c.label}</button>
                  ))}
                </div>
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
              <img src={pendingPhoto.dataUrl} alt="Your photo" style={s.parsedImg} />
              <div style={{ color:'var(--color-text-muted)', fontSize:'0.85rem' }}>
                {pendingPhoto.kind === 'own' ? 'Going into My Closet.' : 'Going onto your rack.'} Pick what it is so it hangs in the right spot.
              </div>
            </div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:'8px', marginBottom:'16px' }}>
              {CATEGORIES.map(c => (
                <button
                  key={c.value}
                  aria-pressed={pendingPhoto.category === c.value}
                  onClick={() => setPendingPhoto(prev => ({ ...prev, category: c.value }))}
                  style={{
                    padding:'7px 14px', borderRadius:'var(--radius-pill)', fontSize:'0.8rem', fontWeight:500, cursor:'pointer',
                    border: pendingPhoto.category === c.value ? 'none' : '1px solid var(--color-border)',
                    background: pendingPhoto.category === c.value ? 'var(--color-sage)' : 'var(--color-surface)',
                    color: pendingPhoto.category === c.value ? 'var(--color-on-accent)' : 'var(--color-text-muted)',
                  }}
                >{c.label}</button>
              ))}
            </div>
            <button style={{ ...s.sageBtnFull, borderRadius:'var(--radius-md)' }} onClick={addPendingPhoto}>
              {pendingPhoto.kind === 'own' ? 'Add to My Closet' : 'Add to Rack'}
            </button>
            <button style={{ ...s.outlineBtn }} onClick={() => setPendingPhoto(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
