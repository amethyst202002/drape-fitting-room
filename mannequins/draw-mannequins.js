// Draws plastic store mannequins (front and back) as SVG and renders them to PNG.
const fs = require('fs');
const { Resvg } = require('@resvg/resvg-js') // npm i @resvg/resvg-js;
const W = 768, Hh = 1152, CX = 384;

// Smooth path through points (Catmull-Rom -> cubic Bezier)
function smooth(pts, closed) {
  const p = closed ? [pts[pts.length-1], ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts[pts.length-1]];
  let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i-1], p1 = p[i], p2 = p[i+1], p3 = p[i+2];
    const c1 = [p1[0] + (p2[0]-p0[0])/6, p1[1] + (p2[1]-p0[1])/6];
    const c2 = [p2[0] - (p3[0]-p1[0])/6, p2[1] - (p3[1]-p1[1])/6];
    d += ' C' + c1.map(v=>v.toFixed(1)).join(' ') + ' ' + c2.map(v=>v.toFixed(1)).join(' ') + ' ' + p2.map(v=>v.toFixed(1)).join(' ');
  }
  return d + (closed ? ' Z' : '');
}
// Mirror a right-side contour (x offsets from centre) into a full closed outline
function sym(right) {
  const R = right.map(([x,y]) => [CX + x, y]);
  const L = right.slice().reverse().map(([x,y]) => [CX - x, y]);
  return smooth(R.concat(L.slice(1, -1)), true);
}
const abs = (pts, side) => pts.map(([x,y]) => [CX + side*x, y]);

function mannequin(sz, view) {
  const { S, B, Wa, H, arm } = sz;
  const legC = 0.47*H, th = 0.5*H, kn = 0.24*H+12, cf = 0.25*H+14, an = 15;
  // one outline for torso and legs, so there is no seam at the hips
  const body = [
    [24, 236], [S*0.45, 247], [S*0.8, 264], [S-4, 286], [S, 308], [B, 352], [B-4, 392],
    [Wa, 440], [(Wa+H)/2+4, 482], [H, 530], [H-3, 576], [H*0.9, 650], [legC+kn+H*0.06, 730],
    [legC+kn, 800], [legC+cf, 880], [legC+an+3, 1008], [legC+an+5, 1030],
    [legC-an-1, 1032], [legC-an, 1008], [legC-cf+10, 880], [legC-kn+4, 800],
    [Math.max(2, legC-th*0.86), 660], [0.1, 616],
  ];
  const legPts = [[legC+th*0.92, 640], [legC+kn, 800], [legC+cf, 872], [legC+an+2, 1010], [legC+an+9, 1032],
    [legC-an-5, 1032], [legC-an, 1010], [legC-cf+8, 872], [legC-kn+2, 800], [Math.max(2, legC-th*0.88), 640]];
  const ax = S - 8;
  const armOuter = [[ax-arm*0.1, 262], [ax+arm*0.42, 286], [ax+arm*0.52, 340], [ax+arm*0.5, 430], [ax+arm*0.42, 510], [ax+arm*0.38, 600], [ax+arm*0.36, 642], [ax+arm*0.16, 690]];
  const armInner = [[ax-arm*0.3, 686], [ax-arm*0.34, 642], [ax-arm*0.32, 600], [ax-arm*0.36, 510], [ax-arm*0.42, 430], [ax-arm*0.5, 340]];
  const armPts = armOuter.concat(armInner).map(([x, y]) => [x + Math.max(0, y - 300) * 0.05, y + 8]);
  const grad = (id, edge) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${edge}"/><stop offset="0.16" stop-color="#D9D3CB"/><stop offset="0.42" stop-color="#F6F2EC"/>
      <stop offset="0.6" stop-color="#EFEAE3"/><stop offset="0.86" stop-color="#CFC8BF"/><stop offset="1" stop-color="${edge}"/></linearGradient>`;
  const seamO = (o) => `stroke="#B8B0A6" stroke-width="1.6" fill="none" opacity="${o}" stroke-linecap="round"`;
  const seam = seamO(0.7);
  let details = '';
  if (view === 'front') {
    details += `<path d="M${CX-B+14} 370 Q${CX-B/2} 410 ${CX-8} 372" ${seamO(0.3)}/>
                <path d="M${CX+8} 372 Q${CX+B/2} 410 ${CX+B-14} 370" ${seamO(0.3)}/>
                <path d="M${CX-24} 238 Q${CX} 254 ${CX+24} 238" ${seamO(0.5)}/>`;
  } else {
    details += `<path d="M${CX} 248 C${CX+2} 340 ${CX-2} 440 ${CX} 528" stroke="#C4BCB2" stroke-width="3" fill="none" opacity="0.6"/>
                <path d="M${CX-S*0.62} 296 Q${CX-S*0.35} 344 ${CX-S*0.2} 304" ${seamO(0.45)}/>
                <path d="M${CX+S*0.2} 304 Q${CX+S*0.35} 344 ${CX+S*0.62} 296" ${seamO(0.45)}/>
                <path d="M${CX-H*0.8} 566 Q${CX-H*0.4} 612 ${CX-4} 580" ${seamO(0.5)}/>
                <path d="M${CX+4} 580 Q${CX+H*0.4} 612 ${CX+H*0.8} 566" ${seamO(0.5)}/>`;
  }
  // seams where arms and hands join, typical of shop mannequins
  for (const side of [-1, 1]) {
    details += `<path d="M${CX+side*(ax-arm*0.36)} 636 Q${CX+side*(ax+arm*0.02)} 644 ${CX+side*(ax+arm*0.41)} 638" ${seam}/>`;
    details += `<path d="M${CX+side*(ax+2-arm*0.52)} 344 Q${CX+side*(ax+2)} 324 ${CX+side*(ax+2+arm*0.56)} 326" ${seamO(0.5)}/>`;
  }
  const rodX = CX + 0.47*H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F1EDE8"/><stop offset="0.82" stop-color="#E4DED7"/><stop offset="0.83" stop-color="#D8D1C9"/><stop offset="1" stop-color="#CBC3BA"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.38" r="0.6"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.55"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
    ${grad('body', '#A89F95')}<linearGradient id="legshade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8F867C" stop-opacity="0.55"/><stop offset="0.25" stop-color="#FFFFFF" stop-opacity="0.08"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.25"/><stop offset="0.8" stop-color="#8F867C" stop-opacity="0.08"/><stop offset="1" stop-color="#8F867C" stop-opacity="0.5"/></linearGradient>${grad('limb', '#9F968B')}
    <radialGradient id="head" cx="0.42" cy="0.36" r="0.7"><stop offset="0" stop-color="#FBF8F4"/><stop offset="0.55" stop-color="#E9E3DB"/><stop offset="1" stop-color="#A89F95"/></radialGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8C6E3F"/><stop offset="0.45" stop-color="#E2C48F"/><stop offset="0.6" stop-color="#C9A46A"/><stop offset="1" stop-color="#7A5F35"/></linearGradient>
    <filter id="soft" x="-50%" y="-10%" width="200%" height="120%"><feGaussianBlur stdDeviation="5"/></filter><radialGradient id="shadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#5A5048" stop-opacity="0.35"/><stop offset="1" stop-color="#5A5048" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${Hh}" fill="url(#bg)"/>
  <rect width="${W}" height="${Hh}" fill="url(#glow)"/>
  <ellipse cx="${CX}" cy="1080" rx="230" ry="34" fill="url(#shadow)"/>
  <ellipse cx="${CX}" cy="1072" rx="150" ry="20" fill="url(#brass)"/>
  <ellipse cx="${CX}" cy="1066" rx="150" ry="18" fill="#D8BB83" opacity="0.55"/>
  <rect x="${rodX-5}" y="880" width="10" height="188" rx="4" fill="url(#brass)"/>
  <g>
    <path d="${sym(body)}" fill="url(#body)"/>
    ${[-1,1].map(side => `<path d="${smooth(abs([[Math.max(2, legC-th*0.86), 668],[legC-kn+4, 800],[legC-cf+10, 880],[legC-an, 1005]], side), false)}" stroke="#8F867C" stroke-width="6" fill="none" opacity="0.45" filter="url(#soft)"/>
    <path d="${smooth(abs([[H*0.9-6, 660],[legC+kn+H*0.06-6, 730],[legC+kn-5, 800],[legC+cf-5, 880],[legC+an, 1005]], side), false)}" stroke="#8F867C" stroke-width="8" fill="none" opacity="0.2" filter="url(#soft)"/>
    <path d="${smooth(abs([[Wa+10, 440],[Wa-2, 448],[(Wa+H)/2-2, 484],[H-8, 530]], side), false)}" stroke="#8F867C" stroke-width="10" fill="none" opacity="0.25" filter="url(#soft)"/>`).join('')}
    <path d="${smooth(abs(armPts, -1), true)}" fill="url(#limb)"/>
    <path d="${smooth(abs(armPts, 1), true)}" fill="url(#limb)"/>
    <path d="M${CX-24} 176 C${CX-25} 210 ${CX-27} 232 ${CX-32} 250 L${CX+32} 250 C${CX+27} 232 ${CX+25} 210 ${CX+24} 176 Z" fill="url(#limb)"/>
    <ellipse cx="${CX}" cy="128" rx="48" ry="60" fill="url(#head)"/>
    <ellipse cx="${CX}" cy="${view === 'front' ? 360 : 350}" rx="${B*0.45}" ry="60" fill="#FFFFFF" opacity="0.10"/>
    ${details}
  </g>
</svg>`;
}

const SIZES = [
  { id:'s',   label:'Petite',  size:'S',   S:104, B:88,  Wa:62,  H:96,  arm:42 },
  { id:'m',   label:'Classic', size:'M',   S:112, B:99,  Wa:72,  H:110, arm:46 },
  { id:'l',   label:'Curvy',   size:'L',   S:118, B:112, Wa:82,  H:128, arm:50 },
  { id:'xl',  label:'Plus',    size:'XL',  S:126, B:124, Wa:96,  H:144, arm:55 },
  { id:'2xl', label:'Plus',    size:'2XL', S:134, B:136, Wa:110, H:160, arm:60 },
];
fs.mkdirSync('./out', { recursive: true });
for (const sz of SIZES) for (const view of ['front', 'back']) {
  const svg = mannequin(sz, view);
  fs.writeFileSync(`./out/${sz.id}-${view}.svg`, svg);
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng();
  fs.writeFileSync(`./out/${sz.id}-${view}.png`, png);
}
console.log('done');
