// Dependency-free SVG charts for the dashboard.
window.Charts = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function bars({ labels, values, color = '#6d5efc', height = 180, title = '' }) {
    const w = 560, pad = 28, max = Math.max(1, ...values), bw = (w - pad * 2) / values.length;
    const b = values.map((v, i) => {
      const h = (v / max) * (height - 46); const x = pad + i * bw + bw * 0.15; const y = height - 24 - h;
      return `<rect x="${x}" y="${y}" width="${bw * 0.7}" height="${h}" rx="3" fill="${Array.isArray(color) ? color[i] : color}"><title>${esc(labels[i])}: ${v}</title></rect>${v ? `<text x="${x + bw * 0.35}" y="${y - 4}" text-anchor="middle" class="cv">${v}</text>` : ''}<text x="${x + bw * 0.35}" y="${height - 8}" text-anchor="middle" class="cl">${esc(labels[i])}</text>`;
    }).join('');
    return `<figure class="chart"><figcaption>${esc(title)}</figcaption><svg viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(title)}"><line x1="${pad}" x2="${w - pad}" y1="${height - 24}" y2="${height - 24}" class="axis"/>${b}</svg></figure>`;
  }
  function lines({ labels, series, height = 200, title = '' }) {
    const w = 560, pad = 30; const max = Math.max(1, ...series.flatMap(s => s.values));
    const x = (i) => pad + i * ((w - pad * 2) / Math.max(1, labels.length - 1)); const y = (v) => height - 26 - (v / max) * (height - 50);
    const paths = series.map(s => `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" points="${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>${s.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${s.color}"><title>${esc(s.name)} ${esc(labels[i])}: ${v}</title></circle>`).join('')}`).join('');
    const ticks = labels.map((l, i) => (i % 2 === 0 || labels.length < 8) ? `<text x="${x(i)}" y="${height - 8}" text-anchor="middle" class="cl">${esc(l.slice(5))}</text>` : '').join('');
    const legend = series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('');
    return `<figure class="chart"><figcaption>${esc(title)}<span class="legend">${legend}</span></figcaption><svg viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(title)}"><line x1="${pad}" x2="${w - pad}" y1="${height - 26}" y2="${height - 26}" class="axis"/><text x="4" y="${y(max) + 4}" class="cl">${max}</text>${paths}${ticks}</svg></figure>`;
  }
  function donut({ labels, values, colors, title = '' }) {
    const total = values.reduce((a, b) => a + b, 0) || 1; let a0 = -Math.PI / 2; const r = 62, cx = 80, cy = 80;
    const segs = values.map((v, i) => {
      if (!v) return ''; const a1 = a0 + (v / total) * Math.PI * 2; const large = a1 - a0 > Math.PI ? 1 : 0;
      const d = v === total ? `M${cx},${cy - r} A${r},${r} 0 1 1 ${cx - 0.01},${cy - r}` : `M${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${large} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)}`;
      a0 = a1; return `<path d="${d}" stroke="${colors[i]}" stroke-width="22" fill="none"><title>${esc(labels[i])}: ${v}</title></path>`;
    }).join('');
    const legend = labels.map((l, i) => `<span><i style="background:${colors[i]}"></i>${esc(l)} <b>${values[i]}</b></span>`).join('');
    return `<figure class="chart donut"><figcaption>${esc(title)}</figcaption><div class="donut-row"><svg viewBox="0 0 160 160" width="160" height="160">${segs}<text x="80" y="86" text-anchor="middle" class="dv">${values.reduce((a, b) => a + b, 0)}</text></svg><div class="legend col">${legend}</div></div></figure>`;
  }
  return { bars, lines, donut };
})();
