// Carousel.jsx — the rotating "showcase" used for a saved look or a shop's collection
// No import/export — global Babel CDN scope.
// Pieces circle the mirror on an ellipse. Swipe sideways to spin, tap a piece to put it on or take it off,
// or drag a piece up onto the mirror. Positions are written straight to the DOM in one
// requestAnimationFrame loop (no React re-render per frame), so it stays smooth on cheaper phones.

// Group rack items by shop: brands with at least 2 imported pieces
function shopCollections(rack) {
  const byBrand = {};
  (rack || []).forEach(i => {
    if (!i || i.owned || i.isScreenshot || !i.brand) return;
    (byBrand[i.brand] = byBrand[i.brand] || []).push(i);
  });
  return Object.keys(byBrand)
    .filter(b => byBrand[b].length >= 2)
    .map(b => ({ brand: b, items: byBrand[b] }));
}

// Hanger hook drawn above a garment card
function HangerHook({ color }) {
  return (
    <svg width="34" height="20" viewBox="0 0 34 20" style={{ display:'block', margin:'0 auto' }} aria-hidden="true">
      <path d="M17 2 C 13 2 13 7 17 7 L 17 9 L 3 18 L 31 18 L 17 9" fill="none" stroke={color || 'var(--color-gold)'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const CAROUSEL_MAX = 12;
const CARD_W = 78;
const CARD_H = 100;

function Carousel({ title, subtitle, items, wornIds, centerImage, primaryLabel, onPrimary, onToggle, onClose }) {
  const pieces = (items || []).slice(0, CAROUSEL_MAX);
  const stageRef  = useRef(null);
  const cardRefs  = useRef([]);
  const ghostRef  = useRef(null);
  const modelRef  = useRef(null);
  const plinthRef = useRef(null);
  const angleRef  = useRef(0);
  const lastTouch = useRef(0);
  const drag      = useRef(null);
  const suppress  = useRef(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);

  const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const layout = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const W = stage.clientWidth || 390;
    const cx = W / 2, cy = 300;
    const rx = Math.min(W / 2 - CARD_W / 2 - 6, 160), ry = 46;
    const n = pieces.length || 1;
    const step = 360 / n;
    for (let i = 0; i < pieces.length; i++) {
      const el = cardRefs.current[i];
      if (!el) continue;
      const t = ((i * step + angleRef.current) * Math.PI) / 180;
      const x = cx + rx * Math.sin(t);
      const y = cy + ry * Math.cos(t);
      const depth = (Math.cos(t) + 1) / 2;           // 1 = front, 0 = back
      const scale = 0.6 + 0.4 * depth;
      el.style.transform = 'translate3d(' + (x - CARD_W / 2).toFixed(1) + 'px,' + (y - CARD_H / 2).toFixed(1) + 'px,0) scale(' + scale.toFixed(3) + ')';
      el.style.opacity = (0.45 + 0.55 * depth).toFixed(2);
      el.style.zIndex = Math.cos(t) > 0 ? String(60 + Math.round(depth * 30)) : String(10 + Math.round(depth * 30));
    }
  }, [pieces.length]);

  // Animation loop: gentle auto-spin, paused while touching and for 1.5s after
  useEffect(() => {
    let raf = 0, last = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(now - last, 50) : 16;
      last = now;
      if (reduced || document.hidden || drag.current || now - lastTouch.current < 1500) return;
      angleRef.current = (angleRef.current + dt * 0.009) % 360;
      layout();
    };
    layout();
    raf = requestAnimationFrame(tick);
    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
  }, [layout, reduced]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const say = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 1800);
  };

  const toggle = (item) => {
    const on = wornIds.indexOf(item.id) !== -1;
    onToggle(item);
    say(on ? 'Took off ' + item.name : 'Trying on ' + item.name);
  };

  const overModel = (x, y) => {
    const m = modelRef.current;
    if (!m) return false;
    const r = m.getBoundingClientRect();
    return x > r.left - 10 && x < r.right + 10 && y > r.top && y < r.bottom + 40;
  };

  const onPointerDown = (e) => {
    const card = e.target.closest ? e.target.closest('[data-idx]') : null;
    drag.current = { x: e.clientX, y: e.clientY, a0: angleRef.current, idx: card ? Number(card.getAttribute('data-idx')) : null, mode: null };
    lastTouch.current = performance.now();
    suppress.current = false;
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.mode) {
      if (Math.abs(dx) + Math.abs(dy) < 8) return;
      d.mode = (d.idx !== null && -dy > Math.abs(dx)) ? 'lift' : 'spin';
      suppress.current = true;
      if (stageRef.current && stageRef.current.setPointerCapture) {
        try { stageRef.current.setPointerCapture(e.pointerId); } catch (err) {}
      }
      if (d.mode === 'lift' && ghostRef.current) {
        const item = pieces[d.idx];
        ghostRef.current.style.backgroundImage = 'url("' + String(item.imageUrl).replace(/"/g, '%22') + '")';
        ghostRef.current.style.display = 'block';
      }
    }
    if (d.mode === 'spin') {
      angleRef.current = d.a0 + dx * 0.45;
      layout();
    } else if (d.mode === 'lift' && ghostRef.current && stageRef.current) {
      const r = stageRef.current.getBoundingClientRect();
      ghostRef.current.style.transform = 'translate3d(' + (e.clientX - r.left - 36) + 'px,' + (e.clientY - r.top - 46) + 'px,0) rotate(-4deg)';
      if (plinthRef.current) plinthRef.current.style.opacity = overModel(e.clientX, e.clientY) ? '1' : '0.35';
    }
  };

  const onPointerUp = (e) => {
    const d = drag.current;
    drag.current = null;
    lastTouch.current = performance.now();
    if (ghostRef.current) ghostRef.current.style.display = 'none';
    if (plinthRef.current) plinthRef.current.style.opacity = '0.35';
    if (d && d.mode === 'lift' && overModel(e.clientX, e.clientY)) {
      const item = pieces[d.idx];
      if (item && wornIds.indexOf(item.id) === -1) toggle(item);
      else if (item) say(item.name + ' is already on');
    }
  };

  const onCardClick = (item) => {
    if (suppress.current) { suppress.current = false; return; }
    toggle(item);
  };

  const wornHere = pieces.filter(p => wornIds.indexOf(p.id) !== -1).length;

  return (
    <div role="dialog" aria-label={title} style={{ position:'fixed', inset:0, zIndex:120, display:'flex', justifyContent:'center', background:'rgba(10,8,12,0.72)', animation:'fadeIn 0.25s ease' }}>
      <div style={{ width:'100%', maxWidth:'430px', height:'100%', display:'flex', flexDirection:'column', background:'radial-gradient(ellipse at 50% 38%, #3A3341 0%, #1E1B22 62%)', color:'var(--color-text)', fontFamily:'var(--font-body)', overflow:'hidden' }}>

        {/* Header */}
        <div style={{ flexShrink:0, display:'flex', alignItems:'center', justifyContent:'space-between', padding:'14px 16px 4px' }}>
          <div style={{ minWidth:0 }}>
            <div style={{ fontSize:'0.62rem', letterSpacing:'0.22em', textTransform:'uppercase', color:'var(--color-gold)' }}>{subtitle}</div>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'1.35rem', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{title}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ flexShrink:0, width:'38px', height:'38px', borderRadius:'50%', border:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'1.2rem', cursor:'pointer' }}>×</button>
        </div>

        {/* Stage */}
        <div ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          style={{ position:'relative', flexShrink:0, height:'400px', touchAction:'none', userSelect:'none', WebkitUserSelect:'none' }}>

          {/* Mirror in the middle */}
          <div ref={modelRef} style={{ position:'absolute', left:'50%', top:'28px', width:'170px', height:'250px', marginLeft:'-85px', zIndex:50, borderRadius:'85px 85px 12px 12px', border:'3px solid var(--color-sage)', boxShadow:'0 0 50px rgba(226,196,143,0.22)', overflow:'hidden', background:'var(--color-mirror)', pointerEvents:'none' }}>
            {centerImage
              ? <img referrerPolicy="no-referrer" src={centerImage} alt="" style={{ width:'100%', height:'100%', objectFit:'cover', objectPosition:'center top', display:'block' }} draggable="false" />
              : <div style={{ height:'100%', display:'flex', alignItems:'center', justifyContent:'center', color:'#8C838B', fontSize:'0.75rem', padding:'16px', textAlign:'center' }}>Your photo shows here</div>}
          </div>
          <div ref={plinthRef} style={{ position:'absolute', left:'50%', top:'276px', width:'230px', height:'42px', marginLeft:'-115px', borderRadius:'50%', border:'1.5px solid var(--color-gold)', background:'radial-gradient(ellipse, rgba(226,196,143,0.18), transparent 70%)', opacity:0.35, zIndex:5, pointerEvents:'none', transition:'opacity 0.15s' }} />

          {/* Pieces on the ellipse */}
          {pieces.map((item, i) => {
            const on = wornIds.indexOf(item.id) !== -1;
            return (
              <button key={item.id} data-idx={i} ref={el => { cardRefs.current[i] = el; }} onClick={() => onCardClick(item)}
                aria-label={(on ? 'Take off ' : 'Try on ') + item.name}
                style={{ position:'absolute', left:0, top:0, width:CARD_W + 'px', height:CARD_H + 'px', padding:0, borderRadius:'10px', overflow:'hidden', cursor:'pointer', background:'var(--color-surface)', border: on ? '2px solid var(--color-gold)' : '1px solid var(--color-border)', boxShadow: on ? '0 0 16px rgba(226,196,143,0.45)' : '0 6px 14px rgba(0,0,0,0.45)', willChange:'transform', transformOrigin:'50% 50%' }}>
                <img referrerPolicy="no-referrer" src={item.imageUrl} alt="" draggable="false" loading="lazy" style={{ width:'100%', height:'100%', objectFit:'cover', display:'block', pointerEvents:'none' }} />
                {on && <span style={{ position:'absolute', top:'4px', right:'4px', width:'18px', height:'18px', borderRadius:'50%', background:'var(--color-gold)', color:'var(--color-on-accent)', fontSize:'0.65rem', fontWeight:700, display:'flex', alignItems:'center', justifyContent:'center' }}>✓</span>}
              </button>
            );
          })}

          {/* Piece being dragged onto the mirror */}
          <div ref={ghostRef} style={{ display:'none', position:'absolute', left:0, top:0, width:'72px', height:'92px', borderRadius:'10px', border:'2px solid var(--color-gold)', backgroundSize:'cover', backgroundPosition:'center', boxShadow:'0 12px 26px rgba(0,0,0,0.55)', zIndex:200, pointerEvents:'none' }} />

          {toast && (
            <div style={{ position:'absolute', left:'50%', top:'6px', transform:'translateX(-50%)', zIndex:210, background:'var(--color-gold)', color:'var(--color-on-accent)', padding:'6px 14px', borderRadius:'var(--radius-pill)', fontSize:'0.78rem', fontWeight:600, whiteSpace:'nowrap', maxWidth:'90%', overflow:'hidden', textOverflow:'ellipsis', pointerEvents:'none' }}>{toast}</div>
          )}
        </div>

        {/* Help + actions */}
        <div style={{ flex:1, display:'flex', flexDirection:'column', justifyContent:'flex-end', padding:'0 16px 18px', gap:'10px' }}>
          <div style={{ textAlign:'center', fontSize:'0.76rem', color:'var(--color-text-muted)', lineHeight:1.5 }}>
            Swipe to spin. Tap a piece, or drag it up onto the mirror, to try it on.
            {(items || []).length > CAROUSEL_MAX && <div>Showing the first {CAROUSEL_MAX} of {(items || []).length} pieces.</div>}
          </div>
          <div style={{ textAlign:'center', fontSize:'0.72rem', letterSpacing:'0.14em', textTransform:'uppercase', color:'var(--color-gold)' }}>
            {wornHere} of {pieces.length} on
          </div>
          {onPrimary && (
            <button onClick={onPrimary} style={{ width:'100%', height:'52px', border:'none', borderRadius:'var(--radius-md)', background:'var(--color-cta)', color:'var(--color-on-accent)', fontFamily:'var(--font-display)', fontSize:'1.15rem', cursor:'pointer', letterSpacing:'0.04em' }}>
              {primaryLabel}
            </button>
          )}
          <button onClick={onClose} style={{ width:'100%', height:'44px', borderRadius:'var(--radius-md)', background:'transparent', border:'1px solid var(--color-border)', color:'var(--color-text)', fontSize:'0.88rem', cursor:'pointer' }}>
            Back to the rail
          </button>
        </div>
      </div>
    </div>
  );
}
