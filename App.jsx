// App.jsx — Global App Shell & State Manager
// No import/export — global Babel CDN scope



// Fitting-room styling toggles that suit each category
function stylingTypeFor(category) {
  category = baseCategory(category);
  if (category === 'outerwear') return 'openable';
  if (category === 'headwear') return 'hijab_style';
  return null;
}

function App() {
  const [universalRack, setUniversalRack]   = useState(INITIAL_STATE.universalRack);
  const [virtualCloset, setVirtualCloset]   = useState(INITIAL_STATE.virtualCloset);
  const [activeOutfit, setActiveOutfit]     = useState([]);
  const [modelConfig, setModelConfig]       = useState(INITIAL_STATE.modelConfig);
  const [generations, setGenerations]       = useState(MOCK_GENERATIONS);
  const [currentScreen, setCurrentScreen]  = useState('rack');
  const [isStylistOpen, setIsStylistOpen]  = useState(false);
  const [stylingOptions, setStylingOptions] = useState({});
  const [toasts, setToasts]                = useState([]);
  const [pendingCollection, setPendingCollection] = useState(null);
  const [autoTryOn, setAutoTryOn]          = useState(false); // "Try together" opens the fitting room and starts the try-on
  // Your own categories (Jacket, Sweater...). The shared CATEGORIES list is updated to match.
  const [customCategories, setCustomCategories] = useState(() => CATEGORIES.filter(c => c.custom).map(c => ({ value: c.value, label: c.label, base: c.base })));

  // Keep the rack, closet, look, model photo and saved looks in this browser
  const [restored, setRestored] = useState(false);
  const saveTimer = useRef(null);
  const saveWarned = useRef(false);
  const lastSynced = useRef(0); // savedAt of the newest rack this tab has loaded or saved
  // A shop page sent in from the phone's Share menu or the browser button (read once, then taken off the address)
  const [sharedPage] = useState(() => readSharedPage(window.location.search));
  useEffect(() => {
    if (sharedPage || /[?&]share=/.test(window.location.search)) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* keep going */ }
    }
  }, [sharedPage]);
  useEffect(() => {
    let cancelled = false;
    loadSavedRack().then(saved => {
      if (cancelled) return;
      if (saved && saved.v === 1) {
        lastSynced.current = saved.savedAt || 0;
        if (Array.isArray(saved.universalRack)) setUniversalRack(saved.universalRack);
        if (Array.isArray(saved.virtualCloset)) setVirtualCloset(saved.virtualCloset);
        // Each visit starts with nothing selected; the rack, closet, model photo and saved looks come back
        if (saved.stylingOptions && typeof saved.stylingOptions === 'object') setStylingOptions(saved.stylingOptions);
        if (saved.modelConfig && saved.modelConfig.imageUrl) setModelConfig(saved.modelConfig);
        if (Array.isArray(saved.generations)) setGenerations(saved.generations);
      }
      setRestored(true);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!restored) return; // don't overwrite the saved rack with an empty one before it loads
    clearTimeout(saveTimer.current);
    const data = { v: 1, savedAt: Date.now(), universalRack, virtualCloset, activeOutfit, stylingOptions, modelConfig, generations };
    saveTimer.current = setTimeout(() => {
      lastSynced.current = data.savedAt;
      saveRackNow(data).then(ok => {
        if (!ok && !saveWarned.current) { saveWarned.current = true; showToast("This browser wouldn't let DRAPE save your rack"); }
      });
    }, 400);
  }, [restored, universalRack, virtualCloset, activeOutfit, stylingOptions, modelConfig, generations]);

  // DRAPE open in two tabs (say, one opened by the browser button): when this tab comes back into view,
  // pick up anything the other tab saved, so this tab never saves over it
  useEffect(() => {
    if (!restored) return;
    const catchUp = () => {
      if (document.visibilityState === 'hidden') return;
      loadSavedRack().then(saved => {
        if (!saved || saved.v !== 1 || !(saved.savedAt > lastSynced.current)) return;
        lastSynced.current = saved.savedAt;
        clearTimeout(saveTimer.current);
        if (Array.isArray(saved.universalRack)) setUniversalRack(saved.universalRack);
        if (Array.isArray(saved.virtualCloset)) setVirtualCloset(saved.virtualCloset);
        if (saved.stylingOptions && typeof saved.stylingOptions === 'object') setStylingOptions(saved.stylingOptions);
        if (saved.modelConfig && saved.modelConfig.imageUrl) setModelConfig(saved.modelConfig);
        if (Array.isArray(saved.generations)) setGenerations(saved.generations);
      });
    };
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('focus', catchUp);
    return () => { document.removeEventListener('visibilitychange', catchUp); window.removeEventListener('focus', catchUp); };
  }, [restored]);

  const showToast = useCallback((message, ms) => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), ms || 3000);
  }, []);

  // Get to know each piece's kind and colour from its picture, one at a time, once per piece (kept with the piece)
  const reading = useRef({ busy: false, tried: {}, stopped: false });
  const [readTick, setReadTick] = useState(0);
  const closetNow = useRef(virtualCloset);
  closetNow.current = virtualCloset;
  useEffect(() => {
    if (!restored) return;
    const st = reading.current;
    if (st.busy || st.stopped) return;
    const next = virtualCloset.concat(universalRack).find(i => !hasTraits(i) && !st.tried[i.id] && canReadPicture(i));
    if (!next) return;
    st.busy = true;
    st.tried[next.id] = true;
    readPieceTraits(next).then(out => {
      st.busy = false;
      if (out.stop) st.stopped = true;
      if (out.traits) {
        const add = (list) => list.map(i => i.id === next.id ? { ...i, traits: out.traits } : i);
        setUniversalRack(add);
        setVirtualCloset(add);
        setActiveOutfit(add);
        // A piece she just added to the rack: a gentle heads-up if she owns ones like it
        const added = Number(String(next.id).split('-').pop());
        if (!next.owned && added && Date.now() - added < 10 * 60 * 1000) {
          const line = headsUpText({ ...next, traits: out.traits }, closetNow.current);
          if (line) showToast('Heads-up: ' + line.charAt(0).toLowerCase() + line.slice(1) + '. Tap 👀 on it to see them.', 7000);
        }
      }
      setReadTick(t => t + 1);
    });
  }, [restored, universalRack, virtualCloset, readTick, showToast]);

  const handleAddItem = useCallback((item) => {
    setActiveOutfit(prev => {
      if (prev.some(i => i.id === item.id)) return prev;
      const cat = CATEGORY_BY_VALUE[item.category];
      const swapped = cat && cat.single ? prev.find(i => i.category === item.category) : null;
      showToast(swapped ? item.name + ' swapped in for ' + swapped.name : item.name + ' added to your look!');
      return [...(swapped ? prev.filter(i => i.id !== swapped.id) : prev), item];
    });
  }, [showToast]);

  // Unselect everything (only the selection; nothing is deleted)
  const handleClearOutfit = useCallback(() => {
    setActiveOutfit([]);
    showToast('Nothing selected now');
  }, [showToast]);

  const handleRemoveItem = useCallback((id) => {
    setActiveOutfit(prev => prev.filter(i => i.id !== id));
  }, []);

  // Rail and showcase: tap a piece to put it on or take it off.
  const handleToggleWear = useCallback((item) => {
    setActiveOutfit(prev => {
      if (prev.some(i => i.id === item.id)) return prev.filter(i => i.id !== item.id);
      // One hijab, one belt, one pair of shoes and one bag at a time; tops, layers and jewellery can stack
      const cat = CATEGORY_BY_VALUE[item.category];
      const kept = cat && cat.single ? prev.filter(i => i.category !== item.category) : prev;
      return [...kept, item];
    });
  }, []);

  // Remove a piece for good: from the rack or closet, and from the look if it's on
  const handleDeleteItem = useCallback((id) => {
    let removed = null;
    setUniversalRack(prev => { removed = removed || prev.find(i => i.id === id); return prev.filter(i => i.id !== id); });
    setVirtualCloset(prev => { removed = removed || prev.find(i => i.id === id); return prev.filter(i => i.id !== id); });
    setActiveOutfit(prev => prev.filter(i => i.id !== id));
    setStylingOptions(prev => { if (!prev[id]) return prev; const next = { ...prev }; delete next[id]; return next; });
    showToast('Removed from your rack');
  }, [showToast]);

  // Change a piece's name, shop, price or link (everywhere it appears)
  const handleUpdateItem = useCallback((id, d) => {
    const fix = (list) => list.map(i => {
      if (i.id !== id) return i;
      const next = { ...i };
      if (d.name) next.name = d.name;
      next.brand = d.shop || (i.owned ? 'My Closet' : (i.isScreenshot ? 'Added picture' : i.brand));
      next.price = d.price || (i.owned ? i.price : (i.isScreenshot ? 'See original' : 'See site'));
      next.sourceUrl = /^https?:\/\//i.test(d.link || '') ? d.link : (d.link === '' ? '' : i.sourceUrl);
      return next;
    });
    setUniversalRack(fix);
    setVirtualCloset(fix);
    setActiveOutfit(fix);
    showToast('Saved');
  }, [showToast]);

  // Move every piece in one category to another (used when a custom category is deleted)
  const recategorize = (from, to) => {
    const fix = (list) => list.map(i => i.category === from ? { ...i, category: to, styling_type: stylingTypeFor(to) } : i);
    setUniversalRack(fix);
    setVirtualCloset(fix);
    setActiveOutfit(fix);
  };

  const handleAddCategory = useCallback((label) => {
    const made = makeCustomCategory(label);
    if (!made) return null;
    if (CATEGORY_BY_VALUE[made.value]) return CATEGORY_BY_VALUE[made.value]; // already have it
    const next = [...customCategories, made];
    applyCustomCategories(next);
    setCustomCategories(next);
    showToast('New category: ' + made.label);
    return CATEGORY_BY_VALUE[made.value];
  }, [customCategories, showToast]);

  const handleDeleteCategory = useCallback((value) => {
    const cat = CATEGORY_BY_VALUE[value];
    if (!cat || !cat.custom) return;
    const next = customCategories.filter(c => c.value !== value);
    applyCustomCategories(next);
    setCustomCategories(next);
    recategorize(value, cat.base);
  }, [customCategories]);

  const handleSetCategoryBase = useCallback((value, base) => {
    const next = customCategories.map(c => c.value === value ? { ...c, base } : c);
    applyCustomCategories(next);
    setCustomCategories(next);
    const fix = (list) => list.map(i => i.category === value ? { ...i, styling_type: stylingTypeFor(value) } : i);
    setUniversalRack(fix);
    setVirtualCloset(fix);
    setActiveOutfit(fix);
  }, [customCategories]);

  const handleSetOutfit = useCallback((items) => {
    setActiveOutfit((items || []).filter(Boolean));
  }, []);

  const handleOpenCollection = useCallback((brand) => {
    setPendingCollection(brand);
    setCurrentScreen('fitting-room');
  }, []);

  const handleImportScreenshot = useCallback(({ file, dataUrl, category, details }) => {
    // The dataUrl IS the image — use it directly so the item shows the real screenshot
    const d = details || {};
    const name = d.name || file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ') || 'Screenshot Item';
    const newItem = {
      id: 'screenshot-' + Date.now(),
      name: name.charAt(0).toUpperCase() + name.slice(1),
      brand: d.shop || 'Added picture',
      price: d.price || 'See original',
      category: category || 'top',
      styling_type: stylingTypeFor(category),
      owned: false,
      imageUrl: dataUrl,
      sourceUrl: /^https?:\/\//i.test(d.link || '') ? d.link : '',
      isScreenshot: true,
    };
    setUniversalRack(prev => [newItem, ...prev]);
    showToast('Added to your rack! 📸');
  }, [showToast]);

  const handleImportUrl = useCallback((url, fetchedItem) => {
    const domain = (() => { try { return new URL(url).hostname.replace('www.',''); } catch(e) { return 'store'; } })();
    const newItem = fetchedItem ? {
      // Use real fetched data
      id: 'imported-' + Date.now(),
      name: fetchedItem.name,
      brand: fetchedItem.brand,
      price: fetchedItem.price || 'See site',
      category: fetchedItem.category || 'top',
      styling_type: stylingTypeFor(fetchedItem.category),
      owned: false,
      imageUrl: fetchedItem.imageUrl,
      sourceUrl: url,
    } : {
      // Fallback mock
      id: 'imported-' + Date.now(),
      name: 'Item from ' + domain,
      brand: domain,
      price: 'See site',
      category: 'top',
      styling_type: null,
      owned: false,
      imageUrl: NO_PICTURE,
      sourceUrl: url,
    };
    setUniversalRack(prev => [newItem, ...prev]);
    showToast((fetchedItem ? fetchedItem.name : 'Item') + ' added from ' + domain + '! 🎉');
  }, [showToast]);

  const handleUploadOwn = useCallback(({ file, dataUrl, category }) => {
    // dataUrl is the photo itself, so the closet card shows the real picture
    const name = file ? file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ') : 'My Item';
    const newItem = {
      id: 'closet-uploaded-' + Date.now(),
      name: (name.charAt(0).toUpperCase() + name.slice(1)) || 'My Item',
      brand: 'My Closet',
      price: '$0',
      category: category || 'top',
      styling_type: stylingTypeFor(category),
      owned: true,
      imageUrl: dataUrl,
      sourceUrl: '',
    };
    setVirtualCloset(prev => [newItem, ...prev]);
    showToast('Added to your closet! 👗');
  }, [showToast]);

  const handleChangeModel = useCallback((config) => {
    setModelConfig(config);
    showToast('Model updated!');
  }, [showToast]);

  const handleUpdateStylingOption = useCallback((itemId, option, value) => {
    setStylingOptions(prev => ({
      ...prev,
      [itemId]: { ...(prev[itemId] || {}), [option]: value },
    }));
  }, []);

  const handleVisualize = useCallback((imageUrl, pieces) => {
    // imageUrl is the real try-on result from FittingRoom
    const worn = pieces || activeOutfit;
    const newGen = {
      id: 'gen-' + Date.now(),
      timestamp: new Date().toISOString(),
      imageUrl,
      items: worn.map(i => i.id),
      pieces: worn,
      label: worn.length === 1 ? worn[0].name : 'Look with ' + worn.length + ' pieces',
    };
    setGenerations(prev => [newGen, ...prev]);
  }, [activeOutfit]);

  // From "Goes with it": wear the new piece with one of hers and start the try-on
  const handleTryTogether = useCallback((pieces) => {
    setActiveOutfit((pieces || []).filter(Boolean));
    setAutoTryOn(true);
    setCurrentScreen('fitting-room');
  }, []);

  const handleShopLook = useCallback(() => {
    showToast('Opening checkout for ' + activeOutfit.length + ' items... 🛍️');
  }, [activeOutfit, showToast]);

  const combinedRack = [...universalRack, ...virtualCloset];

  return (
    <div style={{ position:'relative', minHeight:'100vh', background:'var(--color-bg)', paddingBottom: currentScreen === 'rack' ? '56px' : '0' }}>

      {/* Screen Content */}
      {currentScreen === 'rack' && (
        <UniversalRack
          rack={combinedRack}
          activeOutfit={activeOutfit}
          onAddItem={handleAddItem}
          onRemoveItem={handleRemoveItem}
          onDeleteItem={handleDeleteItem}
          onUpdateItem={handleUpdateItem}
          onAddCategory={handleAddCategory}
          onDeleteCategory={handleDeleteCategory}
          onSetCategoryBase={handleSetCategoryBase}
          onImportUrl={handleImportUrl}
          onImportScreenshot={handleImportScreenshot}
          onUploadOwn={handleUploadOwn}
          onOpenFittingRoom={() => setCurrentScreen('fitting-room')}
          onOpenCollection={handleOpenCollection}
          onOpenStylist={() => setIsStylistOpen(true)}
          onTryTogether={handleTryTogether}
          onClearOutfit={handleClearOutfit}
          sharedPage={restored && currentScreen === 'rack' ? sharedPage : null}
        />
      )}

      {currentScreen === 'fitting-room' && (
        <FittingRoom
          rack={combinedRack}
          activeOutfit={activeOutfit}
          modelConfig={modelConfig}
          generations={generations}
          stylingOptions={stylingOptions}
          onChangeModel={handleChangeModel}
          onUpdateStylingOption={handleUpdateStylingOption}
          onVisualize={handleVisualize}
          onRemoveItem={handleRemoveItem}
          onDeleteItem={handleDeleteItem}
          onToggleWear={handleToggleWear}
          onSetOutfit={handleSetOutfit}
          initialCollection={pendingCollection}
          onCollectionOpened={() => setPendingCollection(null)}
          autoTryOn={autoTryOn}
          onAutoTryOnStarted={() => setAutoTryOn(false)}
          onShopLook={handleShopLook}
          onBack={() => setCurrentScreen('rack')}
          onOpenStylist={() => setIsStylistOpen(true)}
        />
      )}

      {/* AI Stylist — always rendered, slides in/out */}
      <AIStylist
        isOpen={isStylistOpen}
        onClose={() => setIsStylistOpen(false)}
        rack={combinedRack}
        activeOutfit={activeOutfit}
        aiResponses={MOCK_AI_RESPONSES}
        onAddToOutfit={handleAddItem}
      />

      {/* Bottom Nav */}
      <div style={{ position:'fixed', bottom:0, left:0, right:0, maxWidth:'430px', margin:'0 auto', height:'56px', background:'var(--color-surface)', borderTop:'1px solid var(--color-border)', display:'flex', zIndex:50, fontFamily:'var(--font-body)' }}>
        {[
          { icon:'⌂', label:'Rack', screen:'rack', disabled:false, action: () => setCurrentScreen('rack') },
          { icon:'◠', label:'Fitting Room', screen:'fitting-room', disabled:false, action: () => setCurrentScreen('fitting-room') },
          { icon:'✦', label:'Stylist', screen:null, disabled:false, action: () => setIsStylistOpen(true), isDisplay:true },
        ].map(tab => {
          const isActive = tab.screen ? currentScreen === tab.screen : isStylistOpen;
          return (
            <button key={tab.label} onClick={tab.action}
              style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:'2px', border:'none', background:'none', cursor: tab.disabled ? 'not-allowed' : 'pointer', opacity: tab.disabled ? 0.4 : 1, color: isActive ? 'var(--color-gold)' : 'var(--color-text-muted)', transition:'var(--transition)' }}>
              <span style={{ fontSize: tab.isDisplay ? '1.1rem' : '1.3rem', fontFamily: tab.isDisplay ? 'var(--font-display)' : 'inherit', lineHeight:1 }}>{tab.icon}</span>
              <span style={{ fontSize:'0.62rem', fontWeight: isActive ? 600 : 400, letterSpacing:'0.03em' }}>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Toast Notifications */}
      <div style={{ position:'fixed', top:'16px', left:'50%', transform:'translateX(-50%)', zIndex:300, display:'flex', flexDirection:'column', gap:'8px', alignItems:'center', pointerEvents:'none', width:'max-content', maxWidth:'360px' }}>
        {toasts.map(toast => (
          <div key={toast.id} style={{ background:'var(--color-cta)', color:'var(--color-on-accent)', padding:'10px 20px', borderRadius:'var(--radius-pill)', fontSize:'0.85rem', boxShadow:'var(--shadow-md)', whiteSpace: toast.message.length > 44 ? 'normal' : 'nowrap', textAlign:'center', lineHeight:1.4, animation:'slideDown 0.3s ease', fontFamily:'var(--font-body)' }}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
