/*
 * PulseNote — dependency-free SVG line chart for trend cards.
 */
(function (global) {
  'use strict';

  function fmt(v) {
    const r = Math.round(v * 10) / 10;
    return (Math.abs(r) >= 100 ? Math.round(r) : r).toString();
  }

  /*
   * lineChart({
   *   id, points: [{label, value}], color, width = 342, height = 150,
   *   domain: [min, max] | null, step = 5, minCap, maxCap, unit
   * })
   */
  function lineChart(opts) {
    const pts = (opts.points || []).filter(function (p) { return p && typeof p.value === 'number' && isFinite(p.value); });
    const W = opts.width || 342;
    const H = opts.height || 150;
    const color = opts.color || '#5FE3C0';
    const id = opts.id || 'c';
    const padL = 35, padR = 12, padT = 12, padB = 22;
    const n = pts.length;
    if (!n) return '';
    const values = pts.map(function (p) { return p.value; });

    let vMin, vMax;
    if (opts.domain) {
      vMin = opts.domain[0]; vMax = opts.domain[1];
    } else {
      vMin = Math.min.apply(null, values);
      vMax = Math.max.apply(null, values);
      if (vMax === vMin) { vMax += 2; vMin -= 2; }
      const pad = (vMax - vMin) * 0.2;
      const step = opts.step || 5;
      vMin = Math.floor((vMin - pad) / step) * step;
      vMax = Math.ceil((vMax + pad) / step) * step;
      if (opts.minCap != null) vMin = Math.max(opts.minCap, vMin);
      if (opts.maxCap != null) vMax = Math.min(opts.maxCap, vMax);
      if (vMax <= vMin) vMax = vMin + step;
    }

    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;
    function X(i) { return n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW; }
    function Y(v) { return padT + (1 - (v - vMin) / (vMax - vMin)) * plotH; }

    const xy = pts.map(function (p, i) { return { x: X(i), y: Y(p.value) }; });

    /* smooth cubic path (Catmull-Rom → Bézier) */
    let path = 'M ' + xy[0].x.toFixed(1) + ' ' + xy[0].y.toFixed(1);
    for (let i = 0; i < n - 1; i++) {
      const p0 = xy[Math.max(i - 1, 0)], p1 = xy[i], p2 = xy[i + 1], p3 = xy[Math.min(i + 2, n - 1)];
      const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
      path += ' C ' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ', ' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ', ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1);
    }
    const area = path + ' L ' + xy[n - 1].x.toFixed(1) + ' ' + baseY + ' L ' + xy[0].x.toFixed(1) + ' ' + baseY + ' Z';

    /* horizontal grid lines: max / mid / min */
    const ticks = [vMax, (vMax + vMin) / 2, vMin];
    let grid = '';
    ticks.forEach(function (tv) {
      const y = Y(tv).toFixed(1);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>';
      grid += '<text x="' + (padL - 6) + '" y="' + (parseFloat(y) + 3) + '" text-anchor="end" font-size="9.5" fill="#7C8796">' + fmt(tv) + '</text>';
    });

    /* x labels: up to 4, never crowded */
    let idxs;
    if (n <= 4) idxs = pts.map(function (_, i) { return i; });
    else if (n <= 7) idxs = [0, 1, 2, 3, 4, 5, 6].slice(0, n).filter(function (i) { return i === 0 || i === n - 1 || (i % 2 === 1); });
    else idxs = [0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1];
    const uniq = [];
    idxs.forEach(function (i) { if (uniq.indexOf(i) === -1) uniq.push(i); });
    let xlabels = '';
    uniq.forEach(function (i) {
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      xlabels += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + anchor + '" font-size="9.5" fill="#7C8796">' + pts[i].label + '</text>';
    });

    /* dots */
    let dots = '';
    if (n <= 14) {
      xy.forEach(function (p, i) {
        if (i === n - 1) return;
        dots += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.6" fill="#0E141B" stroke="' + color + '" stroke-width="1.8"/>';
      });
    }
    const last = xy[n - 1];
    dots += '<circle cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="8" fill="' + color + '" opacity="0.16"/>';
    dots += '<circle cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="3.8" fill="' + color + '" stroke="#0E141B" stroke-width="1.6"/>';
    /* last value pill */
    const pillText = fmt(pts[n - 1].value) + (opts.unit || '');
    const pillW = Math.max(30, pillText.length * 6.4 + 12);
    let pillX = last.x + 8;
    if (pillX + pillW > W - 2) pillX = last.x - 8 - pillW;
    const pillY = Math.max(2, last.y - 24);
    dots += '<g><rect x="' + pillX.toFixed(1) + '" y="' + pillY.toFixed(1) + '" width="' + pillW.toFixed(1) + '" height="18" rx="9" fill="' + color + '"/>' +
      '<text x="' + (pillX + pillW / 2).toFixed(1) + '" y="' + (pillY + 12.5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#08110E">' + pillText + '</text></g>';

    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (opts.aria || '추이 차트') + '" preserveAspectRatio="xMidYMid meet">' +
      '<defs><linearGradient id="grad-' + id + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + color + '" stop-opacity="0.28"/>' +
      '<stop offset="1" stop-color="' + color + '" stop-opacity="0"/>' +
      '</linearGradient></defs>' +
      grid +
      '<path d="' + area + '" fill="url(#grad-' + id + ')"/>' +
      '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      dots + xlabels +
      '</svg>';
  }

  global.Charts = { lineChart: lineChart };
})(typeof window !== 'undefined' ? window : globalThis);
