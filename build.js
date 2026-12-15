// build.js — merges the source files into index.html (the file Vercel serves).
// Run after editing any .js/.jsx source:  node build.js
// No dependencies needed.
const fs = require('fs');
const path = require('path');

const ORDER = ['mockData.js', 'closetSense.js', 'UniversalRack.jsx', 'Carousel.jsx', 'FittingRoom.jsx', 'AIStylist.jsx', 'App.jsx'];
const HEADER = 'const { useState, useEffect, useRef, useCallback, useMemo } = React;';
const FOOTER = "ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App));";

const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
const parts = ORDER.map((file) => {
  let src = fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/^﻿/, '');
  // All files share one script scope: drop per-file React destructures (the header has the only one).
  src = src.replace(/^\s*const\s*\{[^}]*\}\s*=\s*React\s*;\s*$/gm, '');
  const bad = src.match(/^\s*(import|export)\s/m);
  if (bad) throw new Error(file + ' contains an import/export line; remove it (scripts share one global scope).');
  return src.trimEnd();
});

const script = [HEADER, ...parts, FOOTER].join('\n\n');
if (!template.includes('{{SCRIPT}}')) throw new Error('template.html is missing {{SCRIPT}}');
fs.writeFileSync(path.join(__dirname, 'index.html'), template.replace('{{SCRIPT}}', () => script));
console.log('index.html rebuilt from ' + ORDER.join(', '));
