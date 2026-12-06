// Tiny dependency-free SVG charts (works offline at the venue).
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

function svgBox(w, h, label) {
  // Fixed LTR geometry: in an RTL page, SVG text inherits direction:rtl, which flips every
  // text-anchor and pushed labels off the left edge. Arabic words still render correctly.
  const s = el('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label, class: 'chart', direction: 'ltr' });
  return s;
}

const niceMax = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
};

export function barChart({ labels, values, label, fmt, highlightLast = true }) {
  const w = 340, h = 180, pad = { l: 8, r: 8, t: 22, b: 26 };
  const s = svgBox(w, h, label);
  const max = niceMax(Math.max(...values, 0));
  const bw = (w - pad.l - pad.r) / values.length;
  values.forEach((v, i) => {
    const bh = (Math.max(v, 0) / max) * (h - pad.t - pad.b);
    const x = pad.l + i * bw + bw * 0.18;
    const y = h - pad.b - bh;
    const last = highlightLast && i === values.length - 1;
    const r = el('rect', { x, y, width: bw * 0.64, height: Math.max(bh, 1), rx: 3, class: last ? 'bar bar-last' : 'bar' });
    r.appendChild(el('title', {}, `${labels[i]}: ${fmt(v)}`));
    s.appendChild(r);
    if (i % Math.ceil(values.length / 6) === 0 || last) s.appendChild(el('text', { x: x + bw * 0.32, y: h - 8, class: 'axis', 'text-anchor': 'middle' }, labels[i]));
  });
  const maxIdx = values.indexOf(Math.max(...values));
  const mx = pad.l + maxIdx * bw + bw / 2;
  const my = h - pad.b - (values[maxIdx] / max) * (h - pad.t - pad.b) - 6;
  s.appendChild(el('text', { x: mx, y: my, class: 'peak', 'text-anchor': 'middle' }, fmt(values[maxIdx])));
  return s;
}

export function hbarChart({ labels, values, label, fmt }) {
  const rowH = 30, w = 340, h = labels.length * rowH + 6;
  const s = svgBox(w, h, label);
  const max = Math.max(...values, 1);
  const rtl = (document.documentElement.getAttribute('dir') || '').toLowerCase() === 'rtl';
  const labelW = w * 0.36, gap = 8, valueW = 46;
  const barMax = w - labelW - gap - valueW;
  labels.forEach((lab, i) => {
    const y = i * rowH + 4;
    const bw = Math.max((values[i] / max) * barMax, 2);
    const cls = i === 0 ? 'bar bar-last' : 'bar';
    if (rtl) { // label on the right, bar grows to the left, value after the bar
      const x0 = w - labelW - gap;
      s.appendChild(el('text', { x: w, y: y + 17, class: 'axis-strong', 'text-anchor': 'end' }, lab));
      s.appendChild(el('rect', { x: x0 - bw, y: y + 5, width: bw, height: 16, rx: 3, class: cls }));
      s.appendChild(el('text', { x: x0 - bw - 6, y: y + 17, class: 'axis', 'text-anchor': 'end' }, fmt(values[i])));
    } else {
      const x0 = labelW + gap;
      s.appendChild(el('text', { x: 0, y: y + 17, class: 'axis-strong', 'text-anchor': 'start' }, lab));
      s.appendChild(el('rect', { x: x0, y: y + 5, width: bw, height: 16, rx: 3, class: cls }));
      s.appendChild(el('text', { x: x0 + bw + 6, y: y + 17, class: 'axis', 'text-anchor': 'start' }, fmt(values[i])));
    }
  });
  return s;
}

export function lineChart({ labels, values, low, high, label, fmt, zeroLine = true, annotate, yRange }) {
  const w = 340, h = 190, pad = { l: 8, r: 8, t: 20, b: 26 };
  const s = svgBox(w, h, label);
  const all = [...values, ...(low || []), ...(high || []), ...(zeroLine ? [0] : [])];
  let min = yRange ? yRange[0] : Math.min(...all);
  let max = yRange ? yRange[1] : Math.max(...all);
  if (min === max) max = min + 1;
  const span = max - min;
  min -= span * 0.05;
  max += span * 0.08;
  const X = (i) => pad.l + (i / Math.max(values.length - 1, 1)) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);
  if (low && high) {
    const d = [...values.map((_, i) => `${i ? 'L' : 'M'}${X(i)},${Y(high[i])}`), ...values.map((_, i) => `L${X(values.length - 1 - i)},${Y(low[values.length - 1 - i])}`), 'Z'].join(' ');
    s.appendChild(el('path', { d, class: 'band' }));
  }
  if (zeroLine && min < 0 && max > 0) s.appendChild(el('line', { x1: pad.l, x2: w - pad.r, y1: Y(0), y2: Y(0), class: 'zero' }));
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${X(i)},${Y(v)}`).join(' ');
  s.appendChild(el('path', { d, class: 'line' }));
  values.forEach((v, i) => {
    if (zeroLine && v < 0) s.appendChild(el('circle', { cx: X(i), cy: Y(v), r: 2.6, class: 'dot-neg' }));
  });
  const lastI = values.length - 1;
  s.appendChild(el('circle', { cx: X(lastI), cy: Y(values[lastI]), r: 4, class: 'dot' }));
  s.appendChild(el('text', { x: X(lastI) - 4, y: Y(values[lastI]) - 9, class: 'peak', 'text-anchor': 'end' }, fmt(values[lastI])));
  if (annotate) {
    const i = labels.indexOf(annotate.x);
    if (i >= 0) {
      s.appendChild(el('line', { x1: X(i), x2: X(i), y1: pad.t, y2: h - pad.b, class: 'annot' }));
      s.appendChild(el('text', { x: X(i) + 4, y: pad.t + 10, class: 'annot-text' }, annotate.label));
    }
  }
  [0, Math.floor(lastI / 2), lastI].forEach((i) => s.appendChild(el('text', { x: X(i), y: h - 8, class: 'axis', 'text-anchor': i === 0 ? 'start' : i === lastI ? 'end' : 'middle' }, labels[i])));
  return s;
}

// The balance beam: the Mizan Score drawn as a scale that levels out as the score rises.
export function balanceBeam(score, label) {
  const w = 220, h = 120;
  const s = svgBox(w, h, label);
  const tilt = ((70 - Math.min(Math.max(score, 0), 100)) / 70) * 14; // degrees; level at 70+
  const angle = Math.max(-4, Math.min(14, tilt));
  s.appendChild(el('path', { d: `M${w / 2 - 26},${h - 6} L${w / 2 + 26},${h - 6} L${w / 2},${h - 40} Z`, class: 'beam-base' }));
  const g = el('g', { class: 'beam', transform: `rotate(${angle} ${w / 2} 40)` });
  g.appendChild(el('rect', { x: 20, y: 37, width: w - 40, height: 6, rx: 3, class: 'beam-bar' }));
  g.appendChild(el('circle', { cx: w / 2, cy: 40, r: 7, class: 'beam-pivot' }));
  for (const [cx, cls] of [[30, 'pan-in'], [w - 30, 'pan-out']]) {
    g.appendChild(el('line', { x1: cx, y1: 43, x2: cx - 14, y2: 70, class: 'beam-string' }));
    g.appendChild(el('line', { x1: cx, y1: 43, x2: cx + 14, y2: 70, class: 'beam-string' }));
    g.appendChild(el('path', { d: `M${cx - 18},70 Q${cx},86 ${cx + 18},70 Z`, class: cls }));
  }
  s.appendChild(g);
  return s;
}