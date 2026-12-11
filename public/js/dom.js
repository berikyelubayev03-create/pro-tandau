// Қауіпсіз DOM құрастыру: пайдаланушы мәтіні тек textContent арқылы қойылады.
const SVG_NS = 'http://www.w3.org/2000/svg';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) { el.replaceChildren(); }

function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) el.append(c);
  return el;
}

const ICONS = {
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  back: ['M19 12H5', 'M11 6l-6 6 6 6'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  doc: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M9 13h6', 'M9 17h6'],
  download: ['M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14'],
  print: ['M7 8V4h10v4', 'M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2', 'M7 14h10v6H7z'],
  link: ['M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1', 'M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1'],
  alert: ['M12 3l9.5 17h-19z', 'M12 10v4', 'M12 17h.01'],
  up: ['M4 17l6-6 4 4 6-7', 'M14 8h6v6'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'],
  star: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 20a8 8 0 0 1 16 0'],
};

export function icon(name) {
  const paths = ICONS[name] || [];
  return svg('svg', {
    class: `icon icon-${name}`, viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  }, ...paths.map((d) => svg('path', { d })));
}

/** Көлденең бағаналы көрсеткіш */
export function bar(label, value, max, tone, note, compact = false) {
  const pct = Math.max(3, Math.round((value / max) * 100));
  return h('div', { class: `bar ${compact ? 'bar-compact' : ''}` },
    h('div', { class: 'bar-head' },
      h('span', { class: 'bar-label' }, label),
      h('span', { class: 'bar-value' }, compact ? note : `${value}/${max}`, compact ? null : h('em', {}, note))),
    h('div', { class: 'bar-track' }, h('div', { class: `bar-fill tone-${tone}`, style: { width: `${pct}%` } })));
}

/** Пайыздық сақина */
export function ring(percent, tone) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const fill = svg('circle', {
    cx: 32, cy: 32, r, class: `ring-fill tone-${tone}`, 'stroke-dasharray': `${(percent / 100) * c} ${c}`, transform: 'rotate(-90 32 32)',
  });
  const text = svg('text', { x: 32, y: 37, 'text-anchor': 'middle', class: 'ring-text' });
  text.textContent = `${percent}%`;
  return svg('svg', { class: 'ring', viewBox: '0 0 64 64', width: 72, height: 72, role: 'img', 'aria-label': `${percent}%` },
    svg('circle', { cx: 32, cy: 32, r, class: 'ring-track' }), fill, text);
}
