// FittingRoom.jsx — Screen 2: The Core Fitting Engine
// No import/export — global Babel CDN scope



const LOADING_MSGS = [
  'Scanning fabric textures...',
  'Draping garments...',
  'Adjusting fit...',
  'Revealing your look...',
];

// Order pieces so layers go on in a sensible sequence: bottoms, tops, outer layers, hijab, then belt, shoes, bag and jewellery
function orderForLayering(items) {
  const rank = (it) => (CATEGORY_BY_VALUE[it.category] ? CATEGORY_BY_VALUE[it.category].layer : 1);
  return [...items].sort((a, b) => rank(a) - rank(b));
}
const MAX_LOOK_PIECES = 10;

// Ways to wear a hijab. Every style covers the hair, neck and chest. "Tight Wrap" and "Turkish Style" keep their old
// names so earlier choices still work; a style that was removed (like the turban) falls back to the first one.
const HIJAB_COVER = ', fully covering the hair, ears, neck and chest, with no neck showing';
const HIJAB_STYLES = [
  { value:'Loose Drape',   label:'Loose drape',       prompt:'wear it as a loosely draped hijab, the fabric falling softly over the shoulders and chest' + HIJAB_COVER },
  { value:'Front Tails',   label:'Two ends in front', prompt:'wear it as a hijab with both ends hanging down straight in front over the chest, one on each side' + HIJAB_COVER },
  { value:'Tight Wrap',    label:'Classic wrap',      prompt:'wear it as a classic hijab wrapped neatly around the head and neck, one end brought over the opposite shoulder' + HIJAB_COVER },
  { value:'Pinned',        label:'Pinned under chin', prompt:'wear it as a hijab pinned under the chin, framing the face, the fabric falling straight down over the chest' + HIJAB_COVER },
  { value:'Turkish Style', label:'Turkish style',     prompt:'wear it as a Turkish-style hijab, structured over the head and pinned under the chin, the fabric spread over the neck and chest' + HIJAB_COVER },
  { value:'Shayla',        label:'Shayla wrap',       prompt:'wear it as a long shayla, one end over the head and the other wrapped around the neck and laid over the shoulder' + HIJAB_COVER },
];

function hijabStyleOf(opts) {
  return HIJAB_STYLES.find(h => h.value === (opts && opts.drapeStyle)) || HIJAB_STYLES[0];
}

// The styling type an item gets from its category (so imported and custom pieces get it too)
function stylingKind(item) {
  return item.styling_type || stylingTypeFor(item.category);
}

// Turn the styling toggles into instructions for the try-on service
function tryOnPrompt(item, opts) {
  if (stylingKind(item) === 'tuckable') return opts.tucked ? 'tuck in the top' : 'wear the top untucked';
  if (stylingKind(item) === 'openable') return opts.open === false ? 'wear the jacket closed' : 'wear the jacket open';
  if (stylingKind(item) === 'hijab_style') {
    const style = hijabStyleOf(opts);
    return style.prompt;
  }
  return '';
}

function FittingRoom({ rack, activeOutfit, modelConfig, generations, stylingOptions, onChangeModel, onUpdateStylingOption, onVisualize, onRemoveItem, onDeleteItem, onToggleWear, onSetOutfit, onShopLook, onBack, onOpenStylist, initialCollection, onCollectionOpened, autoTryOn, onAutoTryOnStarted }) {
  rack = rack || [];
  const [railFilter, setRailFilter]         = useState('all');
  const [removeMode, setRemoveMode]         = useState(false);  // trash mode on the rail: tap a piece to remove it
  const [showcase, setShowcase]             = useState(null);   // carousel: { kind:'look'|'collection', title, subtitle, items, gen }
  const [isFlipped, setIsFlipped]           = useState(false);
  const [isLoading, setIsLoading]           = useState(false);
  const [loadingStep, setLoadingStep]       = useState(0);
  const [generatedImage, setGeneratedImage] = useState(null);
  const [zoomImage, setZoomImage]           = useState(null);   // picture open full size
  const [viewLook, setViewLook]             = useState(null);   // saved look open full size
  const savedLooksRef                       = useRef(null);
  const [showModelModal, setShowModelModal] = useState(false);
  const [showCompare, setShowCompare]       = useState(false);
  const [compareIndices, setCompareIndices] = useState([0, 1]);
  const [compareSlot, setCompareSlot]       = useState(1);      // which side the next picked look goes to
  const pickCompare = (gi) => {
    if (compareIndices.indexOf(gi) !== -1) return;
    const next = compareIndices.slice(); next[compareSlot] = gi;
    setCompareIndices(next); setCompareSlot(1 - compareSlot);
  };
  const intervalRef                         = useRef(null);

  useEffect(() => () => clearInterval(intervalRef.current), []);

  const [notice, setNotice]                 = useState(null);   // message shown over the photo
  const [progressText, setProgressText]     = useState('');
  const photoInputRef                       = useRef(null);
  const cancelledRef                        = useRef(false);

  useEffect(() => () => { cancelledRef.current = true; }, []);

  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  const toDataUrl = async (path) => {
    const r = await fetch(path);
    if (!r.ok) throw new Error('Could not load the mannequin picture. Please try again.');
    const blob = await r.blob();
    return await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('Could not read the mannequin picture.'));
      fr.readAsDataURL(blob);
    });
  };

  // Dress one garment onto the current image via our /api/try-on function, then wait for the result
  const dressOne = async (modelImage, item) => {
    const start = await fetch('/api/try-on', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelImage, productImage: item.imageUrl, prompt: tryOnPrompt(item, stylingOptions[item.id] || {}) }),
    });
    const started = await start.json().catch(() => ({}));
    if (!start.ok) {
      const err = new Error(started.message || 'Try-on could not start.');
      err.code = started.error;
      throw err;
    }
    const deadline = Date.now() + 150000;
    while (Date.now() < deadline) {
      await wait(2500);
      if (cancelledRef.current) throw new Error('cancelled');
      const r = await fetch('/api/try-on?id=' + encodeURIComponent(started.id));
      const d = await r.json().catch(() => ({}));
      if (d.status === 'completed' && d.imageUrl) return d.imageUrl;
      if (d.status === 'failed') throw new Error('The try-on service could not dress "' + item.name + '": ' + (d.error || 'unknown error'));
    }
    throw new Error('The try-on service took too long. Please try again.');
  };

  const handleVisualize = async () => {
    if (isLoading || activeOutfit.length === 0) return;
    setNotice(null);
    if (!modelConfig || !modelConfig.imageUrl || modelConfig.isPlaceholder) {
      setNotice('The sample mannequins are placeholder pictures for now. Tap "Change Model" and upload a full-length photo to try clothes on.');
      return;
    }
    const pieces = orderForLayering(activeOutfit);
    if (pieces.length > MAX_LOOK_PIECES) {
      setNotice('That\'s ' + pieces.length + ' pieces. Try-on can dress up to ' + MAX_LOOK_PIECES + ' at once, so take a few off and try again.');
      return;
    }
    setIsLoading(true);
    setLoadingStep(0);
    setGeneratedImage(null);
    intervalRef.current = setInterval(() => setLoadingStep(s => s + 1), 2500);
    try {
      const info = await fetch('/api/try-on?provider=1').then(r => r.json()).catch(() => ({}));
      if (!info.provider) {
        const err = new Error('not configured');
        err.code = 'not_configured';
        throw err;
      }
      let current = modelConfig.imageUrl;
      // Mannequin pictures live on this site: send them as image data so the try-on service gets the picture itself
      if (current.charAt(0) === '/') current = await toDataUrl(current);
      if (info.provider === 'outfit') {
        // The whole outfit goes in one picture
        setProgressText('Dressing ' + pieces.length + (pieces.length === 1 ? ' piece' : ' pieces') + '…');
        const r = await fetch('/api/try-on', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            modelImage: current,
            isMannequin: !!modelConfig.isMannequin,
            items: pieces.map(p => ({ imageUrl: p.imageUrl, name: p.name, category: baseCategory(p.category), prompt: tryOnPrompt(p, stylingOptions[p.id] || {}) })),
          }),
        });
        const d = await r.json().catch(() => ({}));
        if (cancelledRef.current) throw new Error('cancelled');
        if (!r.ok || !d.imageUrl) {
          const err = new Error(d.message || 'Try-on did not work. Please try again.');
          err.code = d.error;
          throw err;
        }
        current = d.imageUrl;
      } else {
        // FASHN dresses one garment at a time, each result feeding the next.
        // Its clothing try-on covers tops, bottoms, layers and dresses, so shoes, bags, belts and jewellery are left out.
        const garments = pieces.filter(p => ADD_ON_CATEGORIES.indexOf(baseCategory(p.category)) === -1);
        const skipped = pieces.filter(p => ADD_ON_CATEGORIES.indexOf(baseCategory(p.category)) !== -1);
        if (garments.length === 0) {
          const err = new Error('Try-on can only dress clothes right now, so shoes, bags, belts and jewellery can\'t be shown on their own. Add a top or bottom too.');
          throw err;
        }
        for (let k = 0; k < garments.length; k++) {
          setProgressText('Piece ' + (k + 1) + ' of ' + garments.length + ': ' + garments[k].name);
          current = await dressOne(current, garments[k]);
        }
        if (skipped.length) {
          setNotice('Dressed the clothes. ' + skipped.map(p => p.name).join(', ') + ' can\'t be shown in a try-on yet.');
        }
      }
      setGeneratedImage(current);
      onVisualize(current, pieces);
      setNotice(n => n || 'Saved to Saved looks at the bottom. Tap the picture to see it large.');
    } catch (e) {
      if (e.message !== 'cancelled') {
        setNotice(e.code === 'not_configured'
          ? 'Try-on isn\'t switched on yet.'
          : e.message);
      }
    } finally {
      clearInterval(intervalRef.current);
      setIsLoading(false);
      setProgressText('');
    }
  };

  const handleModelPhoto = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    shrinkImage(file, 1536).then(dataUrl => {
      if (!dataUrl) return;
      onChangeModel({ id:'my-photo-' + Date.now(), label:'My photo', size:'', isUserPhoto:true, imageUrl:dataUrl, backImageUrl:null });
      setGeneratedImage(null);
      setNotice(null);
      setShowModelModal(false);
    });
  };

  const formatRelTime = (iso) => {
    const diff = Date.now() - new Date(iso).getTime();
    const h = Math.floor(diff / 3600000);
    const d = Math.floor(h / 24);
    if (d > 0) return d + 'd ago';
    if (h > 0) return h + 'h ago';
    return 'just now';
  };

  const frontImage = modelConfig && modelConfig.imageUrl ? modelConfig.imageUrl : '';
  const bgImage = isFlipped && modelConfig && modelConfig.backImageUrl ? modelConfig.backImageUrl : frontImage;
  const mirrorImage = generatedImage || bgImage;
  const wornIds = activeOutfit.map(i => i.id);
  const isWorn = (id) => wornIds.indexOf(id) !== -1;

  // Rail filter chips: only categories she actually has
  const RAIL_LABELS = CATEGORIES.reduce((m, c) => { m[c.value] = c.plural; return m; }, {});
  const railCats = ['all'].concat(CATEGORIES.map(c => c.value).filter(c => rack.some(i => i.category === c)));
  const railItems = railFilter === 'all' ? rack : rack.filter(i => i.category === railFilter);
  const collections = shopCollections(rack);

  // Open the carousel for a shop's collection (or everything on the rail)
  const openCollection = (brand) => {
    const items = brand ? rack.filter(i => i.brand === brand && !i.owned && !i.isScreenshot) : rack;
    if (items.length === 0) return;
    setShowcase({ kind:'collection', title: brand || 'Everything on your rail', subtitle: brand ? 'Shop collection' : 'Showcase', items });
  };

  // Open the carousel for a saved look from the history strip
  const openLook = (gen, wearNow) => {
    const byId = {};
    rack.forEach(i => { byId[i.id] = i; });
    const items = (gen.pieces && gen.pieces.length ? gen.pieces : (gen.items || []).map(id => byId[id]).filter(Boolean));
    if (wearNow) { onSetOutfit(items); setGeneratedImage(gen.imageUrl); return; }
    setShowcase({ kind:'look', title: gen.label || 'Saved look', subtitle: 'Saved look · ' + formatRelTime(gen.timestamp), items, gen });
  };

  // "Try together" from the rack: start the try-on straight away
  useEffect(() => {
    if (!autoTryOn) return;
    if (onAutoTryOnStarted) onAutoTryOnStarted();
    handleVisualize();
  }, [autoTryOn]);

  // A collection asked for from the rack screen
  useEffect(() => {
    if (initialCollection) {
      openCollection(initialCollection);
      if (onCollectionOpened) onCollectionOpened();
    }
  }, [initialCollection]);

  const chip = (active) => ({
    flexShrink:0, padding:'6px 14px', borderRadius:'var(--radius-pill)', fontSize:'0.76rem', fontWeight:500, cursor:'pointer', whiteSpace:'nowrap',
    border: active ? '1px solid var(--color-sage)' : '1px solid var(--color-border)',
    background: active ? 'var(--color-sage)' : 'transparent',
    color: active ? 'var(--color-on-accent)' : 'var(--color-text-muted)',
  });
  const sectionLabel = { fontSize:'0.64rem', letterSpacing:'0.2em', textTransform:'uppercase', color:'var(--color-gold)', fontWeight:600 };
  const pillBtn = { background:'rgba(30,27,34,0.75)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-pill)', padding:'6px 12px', fontSize:'0.72rem', cursor:'pointer', whiteSpace:'nowrap', textAlign:'right' };
  const roundBtn = { width:'36px', height:'36px', borderRadius:'50%', background:'rgba(30,27,34,0.75)', color:'var(--color-text)', border:'1px solid var(--color-border)', fontSize:'0.95rem', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' };

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'calc(100vh - 56px)', background:'var(--color-bg)', overflow:'hidden', fontFamily:'var(--font-body)', color:'var(--color-text)' }}>

      {/* Top Bar */}
      <div style={{ flexShrink:0, display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 12px', borderBottom:'1px solid var(--color-border)' }}>
        <button onClick={onBack} aria-label="Back to rack" style={{ background:'none', border:'none', cursor:'pointer', fontSize:'1.3rem', padding:'4px 8px', color:'var(--color-text)' }}>←</button>
        <div style={{ textAlign:'center' }}>
          <div style={{ fontFamily:'var(--font-display)', fontSize:'1.25rem', letterSpacing:'0.04em' }}>The Fitting Room</div>
        </div>
        <button onClick={onShopLook} disabled={activeOutfit.length === 0} style={{ background:'none', border:'none', cursor: activeOutfit.length ? 'pointer' : 'default', color:'var(--color-gold)', opacity: activeOutfit.length ? 1 : 0.4, fontWeight:600, fontSize:'0.82rem' }}>Shop Look</button>
      </div>

      <div style={{ flex:1, overflowY:'auto', WebkitOverflowScrolling:'touch' }}>

        {/* Mirror */}
        <div style={{ position:'relative', padding:'16px 0 10px', background:'radial-gradient(ellipse at 50% 30%, rgba(226,196,143,0.10), transparent 65%)' }}>
          <div style={{ position:'relative', width:'236px', height:'330px', margin:'0 auto', borderRadius:'118px 118px 14px 14px', border:'3px solid var(--color-sage)', boxShadow:'0 0 60px rgba(226,196,143,0.22), inset 0 0 30px rgba(0,0,0,0.25)', overflow:'hidden', background:'var(--color-mirror)' }}>
            {mirrorImage
              ? <img referrerPolicy="no-referrer" key={mirrorImage.slice(-40)} src={mirrorImage} onClick={() => setZoomImage(mirrorImage)} title="Open large" alt={generatedImage ? 'Your try-on' : 'Model'} style={{ position:'absolute', inset:0, width:'100%', height:'100%', objectFit: (generatedImage || (modelConfig && modelConfig.isUserPhoto)) ? 'contain' : 'cover', objectPosition:'center top', animation:'fadeIn 0.6s ease', cursor:'zoom-in' }} />
              : <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', color:'#8C838B', fontSize:'0.8rem' }}>Add your photo</div>}

            {generatedImage && (
              <div style={{ position:'absolute', bottom:'10px', left:'50%', transform:'translateX(-50%)', background:'var(--color-gold)', color:'var(--color-on-accent)', padding:'3px 10px', borderRadius:'var(--radius-pill)', fontSize:'0.66rem', fontWeight:700, letterSpacing:'0.08em', zIndex:2 }}>YOUR LOOK</div>
            )}
            {modelConfig && modelConfig.isMannequin && !generatedImage && (
              <div style={{ position:'absolute', bottom:'10px', left:'50%', transform:'translateX(-50%)', background:'rgba(30,27,34,0.8)', color:'var(--color-text)', padding:'3px 10px', borderRadius:'var(--radius-pill)', fontSize:'0.62rem', whiteSpace:'nowrap', zIndex:2 }}>Mannequin · {modelConfig.label} {modelConfig.size}</div>
            )}

            {/* Loading overlay */}
            {isLoading && (
              <div style={{ position:'absolute', inset:0, background:'rgba(30,27,34,0.9)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', zIndex:3, padding:'0 18px' }}>
                <div style={{ color:'var(--color-text)', fontFamily:'var(--font-display)', fontSize:'1.1rem', marginBottom:'14px', animation:'pulse 1.5s ease infinite', textAlign:'center' }}>
                  {LOADING_MSGS[loadingStep % LOADING_MSGS.length]}
                </div>
                {progressText && <div style={{ color:'var(--color-text-muted)', fontSize:'0.74rem', marginBottom:'12px', textAlign:'center' }}>{progressText}</div>}
                <div style={{ width:'150px', height:'3px', background:'rgba(255,255,255,0.15)', borderRadius:'2px' }}>
                  <div style={{ width: (Math.min(loadingStep+1,12)/12*100)+'%', height:'100%', background:'var(--color-gold)', borderRadius:'2px', transition:'width 1.2s ease' }} />
                </div>
              </div>
            )}
          </div>

          {/* Controls beside the mirror */}
          <button onClick={() => setShowModelModal(true)} style={{ position:'absolute', top:'18px', left:'12px', background:'rgba(30,27,34,0.75)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-pill)', padding:'6px 12px', fontSize:'0.72rem', cursor:'pointer' }}>
            Change Model
          </button>
          <div style={{ display:'flex', flexWrap:'wrap', justifyContent:'center', gap:'8px', marginTop:'10px', padding:'0 12px' }}>
            {mirrorImage && <button onClick={() => setZoomImage(mirrorImage)} style={pillBtn}>🔍 Zoom</button>}
            {generatedImage && (
              <button onClick={() => { setGeneratedImage(null); setNotice('Your look is still saved. Find it under Saved looks at the bottom.'); }} style={pillBtn}>Hide look</button>
            )}
            {!generatedImage && modelConfig && modelConfig.backImageUrl && (
              <button onClick={() => setIsFlipped(f => !f)} style={pillBtn}>↻ {isFlipped ? 'Front' : 'Back'}</button>
            )}
            {generations.length > 0 && (
              <button onClick={() => savedLooksRef.current && savedLooksRef.current.scrollIntoView({ behavior:'smooth', block:'center' })} style={pillBtn}>Saved looks · {generations.length}</button>
            )}
          </div>

          {/* Notice (e.g. try-on not switched on, or needs a photo) */}
          {notice && !isLoading && (
            <div style={{ margin:'12px 14px 0', background:'var(--color-surface)', border:'1px solid var(--color-border)', borderLeft:'3px solid var(--color-gold)', color:'var(--color-text)', padding:'11px 13px', borderRadius:'var(--radius-md)', fontSize:'0.8rem', lineHeight:1.45 }}>
              {notice}
              <button onClick={() => setNotice(null)} style={{ marginLeft:'8px', background:'none', border:'none', color:'var(--color-gold)', cursor:'pointer', fontSize:'0.8rem', textDecoration:'underline' }}>OK</button>
            </div>
          )}
        </div>

        {/* Saved looks: every try-on lands here by itself. Tap one to see it large. */}
        <div ref={savedLooksRef} style={{ margin:'12px 12px 4px', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', background:'var(--color-surface)' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 12px 0' }}>
            <div style={sectionLabel}>Saved looks · {generations.length}</div>
            {generations.length >= 2 && (
              <button onClick={() => setShowCompare(true)} style={{ padding:'4px 12px', border:'1px solid var(--color-sage)', borderRadius:'var(--radius-pill)', background:'transparent', color:'var(--color-gold)', fontSize:'0.72rem', cursor:'pointer' }}>⊞ Compare</button>
            )}
          </div>
          <ScrollRow style={{ alignItems:'flex-start', padding:'10px 12px 12px', gap:'10px' }}>
            {generations.map(gen => (
              <button key={gen.id} onClick={() => setViewLook(gen)} aria-label={'See ' + (gen.label || 'saved look') + ' large'} style={{ flexShrink:0, textAlign:'center', background:'none', border:'none', padding:0, cursor:'pointer', color:'var(--color-text-muted)' }}>
                <img referrerPolicy="no-referrer" src={gen.imageUrl} alt="" draggable="false" style={{ width:'72px', height:'96px', objectFit:'cover', borderRadius:'36px 36px 8px 8px', border:'1.5px solid var(--color-sage)', display:'block' }} />
                <div style={{ fontSize:'0.62rem', marginTop:'4px' }}>{formatRelTime(gen.timestamp)}</div>
              </button>
            ))}
            {generations.length === 0 && (
              <div style={{ fontSize:'0.76rem', color:'var(--color-text-muted)', lineHeight:1.4 }}>Every try-on is saved here by itself. Press Visualize Fit to make your first look.</div>
            )}
          </ScrollRow>
        </div>

        {/* The Rail */}
        <div style={{ padding:'6px 0 4px' }}>
          <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', padding:'0 16px 8px' }}>
            <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
              <div style={sectionLabel}>Your rail · {rack.length}</div>
              {rack.length > 0 && onDeleteItem && (
                <button onClick={() => setRemoveMode(m => !m)} aria-pressed={removeMode} title={removeMode ? 'Done removing' : 'Remove pieces'}
                  style={{ display:'flex', alignItems:'center', gap:'4px', padding:'3px 10px', borderRadius:'var(--radius-pill)', border:'1px solid ' + (removeMode ? 'var(--color-danger)' : 'var(--color-border)'), background: removeMode ? 'var(--color-danger)' : 'transparent', color: removeMode ? 'var(--color-on-accent)' : 'var(--color-text-muted)', fontSize:'0.72rem', cursor:'pointer' }}>
                  🗑 {removeMode ? 'Done' : 'Remove'}
                </button>
              )}
            </div>
            {removeMode && <div style={{ fontSize:'0.72rem', color:'var(--color-danger)' }}>Tap a piece to remove it</div>}
            {!removeMode && activeOutfit.length > 0 && <button onClick={() => activeOutfit.forEach(i => onRemoveItem(i.id))} style={{ background:'none', border:'none', color:'var(--color-text-muted)', fontSize:'0.74rem', cursor:'pointer', textDecoration:'underline' }}>Take everything off</button>}
          </div>

          {rack.length > 0 && railCats.length > 2 && (
            <ScrollRow style={{ gap:'8px', padding:'0 16px 10px' }} arrowTop="calc(50% - 5px)">
              {railCats.map(c => (
                <button key={c} onClick={() => setRailFilter(c)} style={chip(railFilter === c)}>{c === 'all' ? 'All' : RAIL_LABELS[c]}</button>
              ))}
            </ScrollRow>
          )}

          {rack.length === 0 ? (
            <div style={{ margin:'0 16px', padding:'22px 16px', textAlign:'center', border:'1px dashed var(--color-border)', borderRadius:'var(--radius-md)' }}>
              <div style={{ fontFamily:'var(--font-display)', fontSize:'1.15rem', marginBottom:'6px' }}>Your rail is empty</div>
              <div style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', marginBottom:'14px', lineHeight:1.5 }}>Import pieces from a shop link or upload your own, and they'll hang here.</div>
              <button onClick={onBack} style={{ padding:'10px 18px', border:'none', borderRadius:'var(--radius-pill)', background:'var(--color-cta)', color:'var(--color-on-accent)', fontWeight:600, fontSize:'0.85rem', cursor:'pointer' }}>Add pieces</button>
            </div>
          ) : (
            <div style={{ position:'relative' }}>
              {/* Brass rod */}
              <svg viewBox="0 0 400 24" preserveAspectRatio="none" style={{ position:'absolute', left:0, right:0, top:'2px', width:'100%', height:'16px', pointerEvents:'none' }} aria-hidden="true">
                <path d="M-10 4 Q200 22 410 4" fill="none" stroke="#C9A46A" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <ScrollRow style={{ gap:'12px', padding:'0 16px 8px', scrollSnapType:'x proximity' }} arrowTop="62px">
                {railItems.map(item => {
                  const on = isWorn(item.id);
                  const tap = () => {
                    if (!removeMode) return onToggleWear(item);
                    if (window.confirm('Remove "' + item.name + '" from your rack?')) onDeleteItem(item.id);
                  };
                  return (
                    <button key={item.id} onClick={tap} aria-pressed={removeMode ? undefined : on} aria-label={(removeMode ? 'Remove ' : on ? 'Take off ' : 'Put on ') + item.name}
                      style={{ flexShrink:0, width:'90px', padding:0, background:'none', border:'none', cursor:'pointer', color:'var(--color-text)', scrollSnapAlign:'start', transform: on ? 'translateY(-4px)' : 'none', transition:'transform 0.2s ease' }}>
                      <HangerHook color={on ? '#E2C48F' : '#C9A46A'} />
                      <div style={{ position:'relative', width:'90px', height:'112px', borderRadius:'10px', overflow:'hidden', background:'var(--color-surface)', border: on ? '2px solid var(--color-gold)' : '1px solid var(--color-border)', boxShadow: on ? '0 0 14px rgba(226,196,143,0.35)' : 'var(--shadow-sm)' }}>
                        <img src={item.imageUrl} alt="" loading="lazy" draggable="false" referrerPolicy="no-referrer" style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} />
                        {removeMode && <span style={{ position:'absolute', inset:0, background:'rgba(30,27,34,0.45)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.5rem' }}>🗑</span>}
                        {on && !removeMode && <span style={{ position:'absolute', top:'5px', right:'5px', background:'var(--color-gold)', color:'var(--color-on-accent)', fontSize:'0.56rem', fontWeight:700, padding:'2px 6px', borderRadius:'var(--radius-pill)', letterSpacing:'0.06em' }}>ON</span>}
                      </div>
                      <div style={{ fontSize:'0.68rem', marginTop:'5px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', color: on ? 'var(--color-gold)' : 'var(--color-text-muted)' }}>{item.name}</div>
                    </button>
                  );
                })}
                {railItems.length === 0 && <div style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', padding:'26px 0' }}>Nothing in this category yet.</div>}
              </ScrollRow>
            </div>
          )}

          {/* Showcase: shop collections and a spin of the whole rail */}
          {rack.length > 0 && (
            <ScrollRow style={{ gap:'8px', padding:'6px 16px 4px', alignItems:'center' }}>
              <span style={{ ...sectionLabel, flexShrink:0, marginRight:'2px' }}>Showcase</span>
              <button onClick={() => openCollection(null)} style={chip(false)}>✦ Spin my rail</button>
              {collections.map(c => (
                <button key={c.brand} onClick={() => openCollection(c.brand)} style={chip(false)}>{c.brand} · {c.items.length}</button>
              ))}
            </ScrollRow>
          )}
        </div>

        {/* Wearing now + styling options */}
        <div style={{ padding:'14px 16px 8px' }}>
          <div style={{ ...sectionLabel, marginBottom:'6px' }}>Wearing · {activeOutfit.length}</div>
          {activeOutfit.length === 0 && (
            <div style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', padding:'4px 0 6px' }}>Tap pieces on the rail to put them on.</div>
          )}

        {activeOutfit.map(item => {
          const opts = stylingOptions[item.id] || {};
          return (
            <div key={item.id}>
              <div style={{ display:'flex', alignItems:'center', gap:'10px', padding:'10px 0', borderBottom:'1px solid var(--color-border)' }}>
                <img referrerPolicy="no-referrer" src={item.imageUrl} alt={item.name} style={{ width:'44px', height:'55px', objectFit:'cover', borderRadius:'var(--radius-sm)', flexShrink:0 }} />
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:600, fontSize:'0.84rem', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.name}</div>
                  <div style={{ fontSize:'0.7rem', color:'var(--color-text-muted)', marginTop:'2px' }}>{item.brand}{item.price ? ' · ' + item.price : ''}</div>
                </div>
                <button onClick={() => onRemoveItem(item.id)} aria-label={'Take off ' + item.name} style={{ background:'none', border:'none', fontSize:'1.3rem', color:'var(--color-text-muted)', cursor:'pointer', padding:'4px' }}>×</button>
              </div>
              {/* Styling Controls */}
              {stylingKind(item) === 'tuckable' && (
                <div style={{ paddingLeft:'62px', paddingBottom:'10px', paddingTop:'6px' }}>
                  <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', marginBottom:'6px', textTransform:'uppercase', letterSpacing:'0.06em' }}>Styling</div>
                  <div style={{ display:'inline-flex', border:'1px solid var(--color-sage)', borderRadius:'var(--radius-pill)', overflow:'hidden' }}>
                    {['Tuck In','Untuck'].map(opt => {
                      const val = opt === 'Tuck In';
                      const active = opts.tucked === val || (opts.tucked === undefined && !val);
                      return (
                        <button key={opt} onClick={() => onUpdateStylingOption(item.id, 'tucked', val)}
                          style={{ padding:'6px 16px', border:'none', cursor:'pointer', fontSize:'0.8rem', fontWeight:500, background: active ? 'var(--color-sage)' : 'transparent', color: active ? 'var(--color-on-accent)' : 'var(--color-gold)', transition:'var(--transition)' }}>
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {stylingKind(item) === 'openable' && (
                <div style={{ paddingLeft:'62px', paddingBottom:'10px', paddingTop:'6px', display:'flex', alignItems:'center', gap:'10px' }}>
                  <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', textTransform:'uppercase', letterSpacing:'0.06em' }}>Style</div>
                  <span style={{ fontSize:'0.8rem', color: (opts.open === false) ? 'var(--color-text-muted)' : 'var(--color-sage-dark)', fontWeight:500 }}>Open</span>
                  <div onClick={() => onUpdateStylingOption(item.id, 'open', !(opts.open !== false))}
                    style={{ width:'44px', height:'24px', borderRadius:'var(--radius-pill)', background:(opts.open !== false) ? 'var(--color-sage)' : 'var(--color-border)', position:'relative', cursor:'pointer', transition:'var(--transition)', flexShrink:0 }}>
                    <div style={{ position:'absolute', top:'2px', width:'20px', height:'20px', borderRadius:'50%', background:'white', transition:'left 0.2s ease', left:(opts.open !== false) ? '22px' : '2px', boxShadow:'0 1px 3px rgba(0,0,0,0.2)' }} />
                  </div>
                  <span style={{ fontSize:'0.8rem', color: (opts.open === false) ? 'var(--color-sage-dark)' : 'var(--color-text-muted)', fontWeight:500 }}>Closed</span>
                </div>
              )}

              {stylingKind(item) === 'hijab_style' && (
                <div style={{ paddingLeft:'62px', paddingBottom:'10px', paddingTop:'6px' }}>
                  <div style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', marginBottom:'6px', textTransform:'uppercase', letterSpacing:'0.06em' }}>How to wear it</div>
                  <div style={{ display:'flex', flexWrap:'wrap', gap:'6px' }}>
                    {HIJAB_STYLES.map(h => {
                      const active = hijabStyleOf(opts).value === h.value;
                      return (
                        <button key={h.value} aria-pressed={active} onClick={() => onUpdateStylingOption(item.id, 'drapeStyle', h.value)} style={chip(active)}>{h.label}</button>
                      );
                    })}
                  </div>
                  <div style={{ fontSize:'0.7rem', color:'var(--color-text-light)', marginTop:'6px' }}>Pick a style, then press Visualize Fit.</div>
                </div>
              )}
            </div>
          );
        })}
        </div>

      </div>

      {/* Visualize Button */}
      <div style={{ flexShrink:0, padding:'10px 12px', borderTop:'1px solid var(--color-border)', background:'var(--color-bg)' }}>
        <button onClick={handleVisualize} disabled={isLoading || activeOutfit.length === 0}
          style={{ width:'100%', height:'52px', background: (isLoading || activeOutfit.length===0) ? 'var(--color-surface-2)' : 'var(--color-cta)', color: (isLoading || activeOutfit.length===0) ? 'var(--color-text-muted)' : 'var(--color-on-accent)', border:'none', borderRadius:'var(--radius-md)', fontFamily:'var(--font-display)', fontSize:'1.15rem', cursor: (isLoading || activeOutfit.length===0) ? 'not-allowed' : 'pointer', letterSpacing:'0.05em', transition:'var(--transition)' }}>
          {isLoading ? 'Generating...' : activeOutfit.length === 0 ? 'Choose pieces from the rail' : '✨ Visualize Fit'}
        </button>
      </div>

      {zoomImage && <LookViewer src={zoomImage} onClose={() => setZoomImage(null)} />}
      {viewLook && (
        <LookViewer src={viewLook.imageUrl} onClose={() => setViewLook(null)} caption={'Saved look · ' + formatRelTime(viewLook.timestamp)}
          actions={[
            { label: 'Wear this look again', onClick: () => { const g = viewLook; setViewLook(null); openLook(g, true); } },
            { label: 'See the pieces', onClick: () => { const g = viewLook; setViewLook(null); openLook(g); } },
          ]} />
      )}

      {/* Showcase carousel for a saved look or a shop's collection */}
      {showcase && (
        <Carousel
          title={showcase.title}
          subtitle={showcase.subtitle}
          items={showcase.items}
          wornIds={wornIds}
          centerImage={showcase.kind === 'look' ? showcase.gen.imageUrl : mirrorImage}
          onToggle={onToggleWear}
          primaryLabel={showcase.kind === 'look' ? 'Wear this look again' : '✨ See it on me'}
          onPrimary={() => {
            const sc = showcase;
            setShowcase(null);
            if (sc.kind === 'look') {
              onSetOutfit(sc.items);
              setGeneratedImage(sc.gen.imageUrl);
            } else if (activeOutfit.length > 0) {
              handleVisualize();
            } else {
              setNotice('Tap a piece in the showcase first, then press See it on me.');
            }
          }}
          onClose={() => setShowcase(null)}
        />
      )}
      {/* Model Setup Modal */}
      {showModelModal && (
        <div style={{ position:'fixed', inset:0, zIndex:100, background:'rgba(0,0,0,0.5)', overflow:'auto' }}>
          <div style={{ background:'var(--color-surface)', minHeight:'100%', padding:'20px', position:'relative' }}>
            <button onClick={() => setShowModelModal(false)} aria-label="Close" style={{ position:'absolute', top:'16px', right:'16px', background:'none', border:'none', fontSize:'1.5rem', cursor:'pointer', zIndex:1, color:'var(--color-text)' }}>×</button>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'1.6rem', marginBottom:'24px', paddingRight:'40px' }}>Change Model</div>

            {/* Section A: Upload Photo */}
            <div style={{ marginBottom:'4px', fontSize:'0.72rem', textTransform:'uppercase', letterSpacing:'0.1em', color:'var(--color-text-muted)', fontWeight:600 }}>📸 Upload Your Photo</div>
            <input type="file" ref={photoInputRef} accept="image/*" style={{ display:'none' }} onChange={handleModelPhoto} />
            <div onClick={() => photoInputRef.current && photoInputRef.current.click()} style={{ cursor:'pointer', position:'relative', border:'2px dashed var(--color-border)', borderRadius:'var(--radius-md)', height:'160px', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', background:'var(--color-surface-2)', marginTop:'8px' }}>
              <div style={{ fontSize:'2rem', marginBottom:'8px' }}>📷</div>
              <div style={{ fontSize:'0.9rem', color:'var(--color-text-muted)' }}>Tap to choose a full-length photo</div>
              {/* Corner handles */}
              {[{top:'14px',left:'14px'},{top:'14px',right:'14px'},{bottom:'14px',left:'14px'},{bottom:'14px',right:'14px'}].map((pos,i) => (
                <div key={i} style={{ position:'absolute', width:'12px', height:'12px', border:'2px solid var(--color-sage)', ...pos }} />
              ))}
            </div>
            <div style={{ fontSize:'0.75rem', color:'var(--color-text-muted)', fontStyle:'italic', marginTop:'8px', marginBottom:'20px' }}>🔒 Your photo stays in this browser until you press Visualize Fit. Then it goes to the try-on service to make your look.</div>

            <div style={{ height:'1px', background:'var(--color-border)', margin:'20px 0' }} />

            {/* Section B: Timed Selfie */}
            <div style={{ marginBottom:'4px', fontSize:'0.72rem', textTransform:'uppercase', letterSpacing:'0.1em', color:'var(--color-text-muted)', fontWeight:600 }}>⏱ Timed Selfie</div>
            <div style={{ textAlign:'center', padding:'20px 0' }}>
              <div style={{ fontSize:'3rem' }}>📷</div>
              <div style={{ display:'inline-block', background:'var(--color-gold)', color:'var(--color-on-accent)', borderRadius:'var(--radius-pill)', padding:'4px 14px', fontSize:'0.8rem', fontWeight:600, margin:'10px 0' }}>10s Timer</div>
              <div style={{ fontSize:'0.85rem', color:'var(--color-text-muted)' }}>Strike a pose — we'll handle the rest.</div>
            </div>

            <div style={{ height:'1px', background:'var(--color-border)', margin:'20px 0' }} />

            {/* Section C: Choose Mannequin */}
            <div style={{ marginBottom:'12px', fontSize:'0.72rem', textTransform:'uppercase', letterSpacing:'0.1em', color:'var(--color-text-muted)', fontWeight:600 }}>Choose a Mannequin</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'10px' }}>
              {MOCK_MANNEQUINS.map(man => (
                <div key={man.id} onClick={() => { onChangeModel(man); setGeneratedImage(null); setIsFlipped(false); setNotice(null); setShowModelModal(false); }}
                  style={{ cursor:'pointer', borderRadius:'var(--radius-md)', overflow:'hidden', border: modelConfig && modelConfig.id===man.id ? '2px solid var(--color-sage)' : '2px solid transparent', position:'relative', boxShadow:'var(--shadow-sm)' }}>
                  <img referrerPolicy="no-referrer" src={man.imageUrl} alt={man.label} style={{ width:'100%', aspectRatio:'2/3', objectFit:'cover', display:'block' }} />

                  <div style={{ padding:'6px 8px', background:'var(--color-surface)' }}>
                    <div style={{ fontSize:'0.75rem', fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{man.label}</div>
                    <div style={{ display:'inline-block', fontSize:'0.62rem', background:'var(--color-surface-2)', color:'var(--color-gold)', borderRadius:'var(--radius-pill)', padding:'2px 7px', marginTop:'3px' }}>Size {man.size}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ height:'40px' }} />
          </div>
        </div>
      )}

      {/* Compare Overlay */}
      {showCompare && generations.length >= 2 && (
        <div role="dialog" aria-label="Compare Fits" style={{ position:'fixed', inset:0, zIndex:110, background:'#111', display:'flex', flexDirection:'column' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'14px 16px', background:'rgba(0,0,0,0.8)' }}>
            <div style={{ color:'white', fontFamily:'var(--font-display)', fontSize:'1.1rem' }}>Compare Fits</div>
            <button onClick={() => setShowCompare(false)} aria-label="Close" style={{ background:'none', border:'none', color:'white', fontSize:'1.5rem', cursor:'pointer' }}>×</button>
          </div>
          {/* The two looks side by side and close together, the whole figure showing, labels underneath */}
          <div style={{ flex:1, minHeight:0, display:'flex', justifyContent:'center', gap:'10px', padding:'12px' }}>
            {compareIndices.map((idx, i) => {
              const gen = generations[idx] || generations[i] || generations[0];
              return (
                <div key={i} className="compare-look" style={{ flex:'0 1 auto', maxWidth:'calc(50% - 5px)', minWidth:0, display:'flex', flexDirection:'column', alignItems:'center' }}>
                  <div style={{ flex:1, minHeight:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                    <img referrerPolicy="no-referrer" src={gen.imageUrl} alt={gen.label || 'Look'} onClick={() => setZoomImage(gen.imageUrl)}
                      style={{ maxWidth:'100%', maxHeight:'calc(100vh - 210px)', objectFit:'contain', display:'block', borderRadius:'8px', cursor:'zoom-in' }} />
                  </div>
                  <div style={{ color:'white', textAlign:'center', padding:'8px 4px 0' }}>
                    <div style={{ fontSize:'0.8rem', fontWeight:600 }}>{gen.label || 'Look'}</div>
                    <div style={{ fontSize:'0.65rem', opacity:0.7, marginTop:'2px' }}>{formatRelTime(gen.timestamp)}</div>
                  </div>
                </div>
              );
            })}
          </div>
          {generations.length > 2 && (
            <div style={{ padding:'8px 0 12px', background:'rgba(0,0,0,0.6)' }}>
              <div style={{ color:'rgba(255,255,255,0.7)', fontSize:'0.7rem', margin:'0 12px 6px' }}>Tap a look to compare it ({compareSlot === 0 ? 'left' : 'right'} side next)</div>
              <ScrollRow style={{ gap:'8px', padding:'0 12px' }}>
                {generations.map((g, gi) => {
                  const picked = compareIndices.indexOf(gi) !== -1;
                  return (
                    <button key={g.id || gi} onClick={() => pickCompare(gi)} aria-pressed={picked} aria-label={'Compare look ' + (gi + 1)}
                      style={{ flexShrink:0, padding:0, background:'none', border: picked ? '2px solid var(--color-gold)' : '2px solid transparent', borderRadius:'8px', cursor:'pointer' }}>
                      <img referrerPolicy="no-referrer" src={g.imageUrl} alt="" draggable="false" style={{ width:'48px', height:'64px', objectFit:'cover', borderRadius:'6px', display:'block' }} />
                    </button>
                  );
                })}
              </ScrollRow>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


// A picture open full screen: zoom with the wheel, a pinch, double-click or the buttons; drag to move around
function LookViewer({ src, onClose, actions, caption }) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const pointers = useRef({});
  const pinch = useRef(null);
  const stageRef = useRef(null);
  const clamp = (v) => Math.min(5, Math.max(1, v));
  const zoomTo = (next) => {
    next = clamp(next);
    setScale(next);
    if (next === 1) setPos({ x: 0, y: 0 });
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const el = stageRef.current;
    const onWheel = (e) => { e.preventDefault(); setScale(s0 => { const n = clamp(s0 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); if (n === 1) setPos({ x: 0, y: 0 }); return n; }); };
    if (el) el.addEventListener('wheel', onWheel, { passive: false });
    return () => { document.removeEventListener('keydown', onKey); if (el) el.removeEventListener('wheel', onWheel); };
  }, [onClose]);
  const onDown = (e) => {
    pointers.current[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
    const ids = Object.keys(pointers.current);
    if (ids.length === 2) {
      const [a, b] = ids.map(id => pointers.current[id]);
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
    }
  };
  const onMove = (e) => {
    const prev = pointers.current[e.pointerId];
    if (!prev) return;
    pointers.current[e.pointerId] = { x: e.clientX, y: e.clientY };
    const ids = Object.keys(pointers.current);
    if (ids.length === 2 && pinch.current) {
      const [a, b] = ids.map(id => pointers.current[id]);
      zoomTo(pinch.current.scale * Math.hypot(a.x - b.x, a.y - b.y) / (pinch.current.dist || 1));
    } else if (ids.length === 1 && scale > 1) {
      setPos(p => ({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
    }
  };
  const onUp = (e) => { delete pointers.current[e.pointerId]; if (Object.keys(pointers.current).length < 2) pinch.current = null; };
  const btn = { background:'rgba(30,27,34,0.85)', color:'#F3EDE4', border:'1px solid rgba(255,255,255,0.2)', borderRadius:'var(--radius-pill)', padding:'8px 14px', fontSize:'0.85rem', cursor:'pointer', textDecoration:'none' };
  return (
    <div role="dialog" aria-label="Your look, large" style={{ position:'fixed', inset:0, zIndex:1000, background:'rgba(10,8,12,0.95)', display:'flex', flexDirection:'column' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'10px 12px', gap:'8px' }}>
        <div style={{ display:'flex', gap:'6px' }}>
          <button onClick={() => zoomTo(scale / 1.4)} aria-label="Zoom out" style={btn}>−</button>
          <button onClick={() => zoomTo(scale * 1.4)} aria-label="Zoom in" style={btn}>+</button>
          {scale > 1 && <button onClick={() => zoomTo(1)} style={btn}>Fit</button>}
        </div>
        <div style={{ display:'flex', gap:'6px' }}>
          <button onClick={() => savePicture(src)} style={btn}>⬇ Save picture</button>
          <button onClick={onClose} aria-label="Close" style={btn}>✕</button>
        </div>
      </div>
      <div ref={stageRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onDoubleClick={() => zoomTo(scale > 1 ? 1 : 2.5)}
        style={{ flex:1, overflow:'hidden', display:'flex', alignItems:'center', justifyContent:'center', touchAction:'none', cursor: scale > 1 ? 'grab' : 'zoom-in' }}>
        <img src={src} alt="Your look" draggable="false" referrerPolicy="no-referrer"
          style={{ maxWidth:'100%', maxHeight:'100%', objectFit:'contain', transform:'translate(' + pos.x + 'px,' + pos.y + 'px) scale(' + scale + ')', transition: pointers.current && Object.keys(pointers.current).length ? 'none' : 'transform 0.15s ease', userSelect:'none' }} />
      </div>
      {actions && actions.length > 0 && (
        <div style={{ display:'flex', justifyContent:'center', gap:'8px', flexWrap:'wrap', padding:'8px 12px 0' }}>
          {actions.map(a => <button key={a.label} onClick={a.onClick} style={btn}>{a.label}</button>)}
        </div>
      )}
      <div style={{ textAlign:'center', color:'rgba(243,237,228,0.6)', fontSize:'0.72rem', padding:'8px 12px 14px' }}>{caption ? caption + ' · ' : ''}Scroll, pinch or double-click to zoom. Drag to look around.</div>
    </div>
  );
}


// Download a look to the computer or phone. A picture from another site has to be fetched first.
async function savePicture(src) {
  let href = src;
  let made = null;
  try {
    // Big pictures download more reliably as a file than as a long data link
    {
      const blob = await fetch(src).then(r => r.blob());
      made = URL.createObjectURL(blob);
      href = made;
    }
    const a = document.createElement('a');
    a.href = href;
    a.download = 'drape-look-' + new Date().toISOString().slice(0, 10) + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) {
    window.open(src, '_blank', 'noopener');
  } finally {
    if (made) setTimeout(() => URL.revokeObjectURL(made), 10000);
  }
}
