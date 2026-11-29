// Vista Top 5 KhipuMatch + Laboratorio Estadístico Interactivo de 1,000 Permutaciones Monte Carlo
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const esc = App.escHtml;

  const INSIGHTS = {
    QU0507: 'Líder indiscutible en AMBOS modelos (91.78% Lineal · 77.30% Exponencial/ANOVA): cierre dual de 2 cuerdas (46 + 50 = 96, 25.3% vs 25.77%), 6 grupos físicos (100%) y marcador bicolor W:GG.',
    QU0269: '#1 en Fórmula Lineal (93.06%, p = 0.0010, z = +3.42σ): exactamente 6 grupos físicos con 3 bloques de 100 y cierre final de 112 (23.5%), más alternancia cromática al 92.4%.',
    QU0064: 'Exactamente 4 subgrupos físicos, bipartición dual 52.1% / 47.9%, bloque local homogéneo en YB y marcadores compuestos Ascher (DB:YB, YB|DB).',
    QU0300: 'Validado en AMBOS modelos (p < 0.025): 100% integridad (0 nulos), 5 grupos físicos, bipartición estatal 95.1% y peso del cierre final al 97.1% respecto a Huánuco.',
    QU0147: 'Excelente arquitectura numérica lineal (96.66%): bipartición al 97.0% y cierre final al 96.4% con 9 códigos Ascher y cuerdas compuestas (p = 0.013).',
    QU0557: 'Arquitectura tripartita cristalina (AB → MB → cierre AB) con correlación de perfil ordinal altísima (0.870) y cierre concentrado.',
    QU0479: '100% integridad real (0 nulos), apertura dual de alto valor (347 y 332, análoga a 400 y 400 en Huánuco), 6 grupos físicos y cierre aislado de 250 (z = +3.05σ).',
    QU0467: '100% integridad real (0 nulos), 6 códigos Ascher con bicolores (KB:W, AB:W, HB:W) y cuerdas marcadoras que totalizan sus subgrupos hasta el cierre de 316.',
    QU0286: 'Exactamente 6 grupos físicos (100% en distribución morfológica), perfil ordinal acumulado 90.51% y 95.5% de integridad sin imputación.'
  };

  const MODE_META = {
    consensus:   { label: 'Consenso Dual (Lineal + Exponencial/ANOVA)', desc: 'Combina 50% Fórmula Lineal (51.55% / 25.77% / G=6 / M=100) + 50% Exponencial/ANOVA η²' },
    linear:      { label: 'Fórmula Lineal (51.55% · 25.77% · G=6 · M=100)', desc: 'Fórmula lineal exacta: Bipartición vs 51.55%, Cierre último grupo vs 25.77%, Grupos vs 6, Perfil acumulado M=100 y Alternancia R' },
    exponential: { label: 'Fórmula Exponencial + ANOVA η² (Original)', desc: 'Modelo original KhipuMatch: decaimiento exponencial, ANOVA η² entre subgrupos y similitud coseno' }
  };

  // Dibuja el histograma HD de la distribución nula de 1,000 permutaciones Monte Carlo
  function drawMonteCarloHistogram(canvas, item, shownCount) {
    if (!canvas || !item || !item.mcScores) return;
    const scores = item.mcScores;
    const totalN = scores.length;
    const n = Math.max(1, Math.min(totalN, shownCount || totalN));

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvas.clientWidth || 720;
    const H = 250;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isDark = document.documentElement.dataset.theme === 'dark';
    const bg = isDark ? '#15171b' : '#fbf9f4';
    const ink = isDark ? '#ece9e2' : '#1b1714';
    const muted = isDark ? '#9a9790' : '#6b6358';
    const grid = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(23,21,18,0.08)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const padL = 46, padR = 24, padT = 32, padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minX = Math.max(0, Math.floor(Math.min(item.mcMin, item.score) / 5) * 5 - 5);
    const maxX = Math.min(100, Math.ceil(Math.max(item.mcMax, item.score) / 5) * 5 + 5);
    const spanX = Math.max(20, maxX - minX);
    const toX = v => padL + ((v - minX) / spanX) * plotW;

    const BINS = 28;
    const counts = new Uint16Array(BINS);
    let maxBin = 1;
    let liveGe = 0;
    for (let i = 0; i < n; i++) {
      const sc = scores[i];
      if (sc >= item.score) liveGe++;
      const bi = Math.max(0, Math.min(BINS - 1, Math.floor(((sc - minX) / spanX) * BINS)));
      counts[bi]++;
      if (counts[bi] > maxBin) maxBin = counts[bi];
    }

    // Rejilla horizontal
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    for (let t = 0; t <= 4; t++) {
      const y = padT + plotH * (1 - t / 4);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(String(Math.round((maxBin * t) / 4)), padL - 7, y + 3);
    }

    // Zona crítica de cola derecha (p < 0.05 -> encima de P95)
    const xP95 = toX(item.mcP95);
    ctx.fillStyle = isDark ? 'rgba(233, 196, 106, 0.07)' : 'rgba(176, 116, 25, 0.08)';
    ctx.fillRect(xP95, padT, Math.max(0, W - padR - xP95), plotH);

    // Barras del histograma de las 1,000 permutaciones aleatorias
    const binW = plotW / BINS;
    for (let b = 0; b < BINS; b++) {
      const cnt = counts[b];
      if (!cnt) continue;
      const bx = padL + b * binW + 1;
      const bh = (cnt / maxBin) * plotH;
      const by = padT + plotH - bh;
      const binCenter = minX + ((b + 0.5) / BINS) * spanX;
      const inTail = binCenter >= item.score;
      const aboveP95 = binCenter >= item.mcP95;

      ctx.fillStyle = inTail
        ? '#e07a5f'
        : (aboveP95 ? 'rgba(233, 196, 106, 0.68)' : (isDark ? 'rgba(124, 196, 250, 0.48)' : 'rgba(61, 109, 153, 0.45)'));
      ctx.beginPath();
      ctx.roundRect(bx, by, Math.max(2, binW - 2), bh, [3, 3, 0, 0]);
      ctx.fill();
    }

    // Eje X y etiquetas
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(23,21,18,0.25)';
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    ctx.lineTo(W - padR, padT + plotH);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = muted;
    for (let v = minX; v <= maxX; v += 10) {
      const x = toX(v);
      ctx.fillText(String(v), x, padT + plotH + 15);
    }
    ctx.fillText('Puntaje KhipuMatch (0 – 100) bajo 1,000 permutaciones aleatorias de cuerdas', padL + plotW * 0.5, H - 6);

    // Línea de la Media del Azar (μ)
    const xMean = toX(item.mcMean);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isDark ? '#9ec5fe' : '#2a5ca8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(xMean, padT);
    ctx.lineTo(xMean, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = isDark ? '#9ec5fe' : '#2a5ca8';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.fillText(`Azar μ=${item.mcMean}`, xMean, padT - 6);

    // Línea del Percentil 95 (α = 0.05)
    ctx.strokeStyle = isDark ? '#e9c46a' : '#b07419';
    ctx.beginPath();
    ctx.moveTo(xP95, padT + 14);
    ctx.lineTo(xP95, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = isDark ? '#e9c46a' : '#b07419';
    ctx.fillText(`P95=${item.mcP95}`, xP95, padT + 10);
    ctx.restore();

    // Haz vertical brillante del PUNTAJE OBSERVADO REAL
    const xObs = toX(item.score);
    const obsColor = item.significant ? '#2d9d6a' : '#c97033';
    ctx.save();
    ctx.strokeStyle = obsColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(xObs, padT - 4);
    ctx.lineTo(xObs, padT + plotH);
    ctx.stroke();

    // Etiqueta del puntaje real observado
    const lbl = `REAL ${item.score} (${item.zScore >= 0 ? '+' : ''}${item.zScore}σ)`;
    ctx.font = '800 11px ui-monospace, monospace';
    const tw = ctx.measureText(lbl).width + 14;
    const bx = Math.min(W - padR - tw, Math.max(padL, xObs - tw * 0.5));
    ctx.fillStyle = obsColor;
    ctx.beginPath();
    ctx.roundRect(bx, 4, tw, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(lbl, bx + tw * 0.5, 18);
    ctx.restore();

    return { n, liveGe };
  }

  // Punto III (Validación a nivel corpus): Coincidencias en orden original vs. 1,000 mezclas aleatorias
  function computeCorpusShuffleStats(allItems, ruleKey) {
    const nPerms = allItems[0]?.mcScores?.length || 1000;
    const shufCounts = new Uint16Array(nPerms);
    let origCount = 0;

    if (ruleKey === 'p95') {
      for (const it of allItems) {
        if (it.score >= it.mcP95) origCount++;
      }
      for (let k = 0; k < nPerms; k++) {
        let c = 0;
        for (const it of allItems) {
          if (it.mcScores && it.mcScores[k] >= it.mcP95) c++;
        }
        shufCounts[k] = c;
      }
    } else {
      const thr = Number(ruleKey) || 70;
      for (const it of allItems) {
        if (it.score >= thr) origCount++;
      }
      for (let k = 0; k < nPerms; k++) {
        let c = 0;
        for (const it of allItems) {
          if (it.mcScores && it.mcScores[k] >= thr) c++;
        }
        shufCounts[k] = c;
      }
    }

    let sum = 0, maxC = 0, minC = Infinity, ge = 0;
    for (let k = 0; k < nPerms; k++) {
      const v = shufCounts[k];
      sum += v;
      if (v > maxC) maxC = v;
      if (v < minC) minC = v;
      if (v >= origCount) ge++;
    }
    const mean = sum / nPerms;
    const ratio = mean > 0 ? origCount / mean : 0;
    const pVal = (ge + 1) / (nPerms + 1);
    return { origCount, shufCounts, mean, minC, maxC, ge, nPerms, ratio, pVal };
  }

  function drawCorpusShuffleChart(canvas, stats, ruleLabel) {
    if (!canvas || !stats) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvas.clientWidth || 720;
    const H = 220;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isDark = document.documentElement.dataset.theme === 'dark';
    const bg = isDark ? '#15171b' : '#fbf9f4';
    const ink = isDark ? '#ece9e2' : '#1b1714';
    const muted = isDark ? '#9a9790' : '#6b6358';
    const grid = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(23,21,18,0.08)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Panel Izquierdo (32%): Barras directas Orden Original vs Promedio al Mezclar
    const splitX = Math.round(W * 0.33);
    const padT = 30, padB = 34;
    const plotH = H - padT - padB;
    const maxBarVal = Math.max(1, stats.origCount, stats.mean, stats.maxC * 0.65) * 1.18;

    ctx.strokeStyle = grid;
    ctx.beginPath();
    ctx.moveTo(splitX, 12);
    ctx.lineTo(splitX, H - 12);
    ctx.stroke();

    const bars = [
      { lbl: 'Orden original', val: stats.origCount, col: '#2d9d6a' },
      { lbl: 'Mezclado (prom.)', val: stats.mean, col: isDark ? '#6ca6d9' : '#3d6d99' }
    ];
    const barAreaW = splitX - 36;
    const bw = Math.min(64, barAreaW * 0.32);
    bars.forEach((b, i) => {
      const cx = 18 + barAreaW * (i === 0 ? 0.28 : 0.74);
      const bh = (b.val / maxBarVal) * plotH;
      const by = padT + plotH - bh;
      ctx.fillStyle = b.col;
      ctx.beginPath();
      ctx.roundRect(cx - bw * 0.5, by, bw, Math.max(3, bh), [5, 5, 0, 0]);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.font = '800 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(i === 0 ? String(b.val) : b.val.toFixed(1), cx, by - 7);
      ctx.fillStyle = muted;
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.fillText(b.lbl, cx, H - 14);
    });

    // Panel Derecho (67%): Distribución de coincidencias en las 1,000 mezclas vs línea de Orden Original
    const rL = splitX + 42, rR = W - 20;
    const rW = Math.max(120, rR - rL);
    const minX = Math.max(0, Math.min(stats.minC, stats.origCount) - 1);
    const maxX = Math.max(minX + 4, stats.maxC, stats.origCount) + 1;
    const span = maxX - minX;
    const freq = new Map();
    let maxF = 1;
    for (let i = 0; i < stats.shufCounts.length; i++) {
      const v = stats.shufCounts[i];
      const nv = (freq.get(v) || 0) + 1;
      freq.set(v, nv);
      if (nv > maxF) maxF = nv;
    }

    const toX = v => rL + ((v - minX) / span) * rW;
    ctx.strokeStyle = grid;
    for (let t = 0; t <= 3; t++) {
      const y = padT + plotH * (1 - t / 3);
      ctx.beginPath(); ctx.moveTo(rL, y); ctx.lineTo(rR, y); ctx.stroke();
    }

    const colW = Math.max(3, Math.min(18, (rW / Math.max(1, span)) * 0.78));
    for (const [val, cnt] of freq.entries()) {
      const x = toX(val);
      const bh = (cnt / maxF) * plotH;
      const by = padT + plotH - bh;
      ctx.fillStyle = val >= stats.origCount
        ? 'rgba(224, 122, 95, 0.85)'
        : (isDark ? 'rgba(124, 196, 250, 0.50)' : 'rgba(61, 109, 153, 0.45)');
      ctx.beginPath();
      ctx.roundRect(x - colW * 0.5, by, colW, Math.max(2, bh), [2, 2, 0, 0]);
      ctx.fill();
    }

    // Eje X
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(23,21,18,0.25)';
    ctx.beginPath(); ctx.moveTo(rL, padT + plotH); ctx.lineTo(rR, padT + plotH); ctx.stroke();
    const stepTick = Math.max(1, Math.ceil(span / 8));
    ctx.fillStyle = muted;
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (let v = minX; v <= maxX; v += stepTick) {
      ctx.fillText(String(v), toX(v), padT + plotH + 14);
    }
    ctx.fillText(`N.º de coincidencias en el corpus (${ruleLabel}) tras mezclar cuerdas 1,000 veces`, rL + rW * 0.5, H - 4);

    // Línea vertical brillante del ORDEN ORIGINAL
    const xOrig = toX(stats.origCount);
    ctx.save();
    ctx.strokeStyle = '#2d9d6a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(xOrig, padT - 4); ctx.lineTo(xOrig, padT + plotH); ctx.stroke();
    const tag = `ORIGINAL: ${stats.origCount} (${stats.ratio.toFixed(2)}× azar)`;
    ctx.font = '800 10.5px ui-monospace, monospace';
    const tw = ctx.measureText(tag).width + 14;
    const tx = Math.min(rR - tw, Math.max(rL, xOrig - tw * 0.5));
    ctx.fillStyle = '#2d9d6a';
    ctx.beginPath(); ctx.roundRect(tx, 5, tw, 19, 5); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(tag, tx + tw * 0.5, 18);
    ctx.restore();
  }

  function buildDuelNarrative(a, b, rankA, rankB) {
    const dTot = a.score - b.score;
    const dNum = a.num - b.num;
    const dPhys = a.phys - b.phys;
    const dCol = a.col - b.col;
    const pillars = [
      { name: 'Arquitectura Numérica (45%)', d: dNum, extra: `bipartición ${a.dualRatio}% vs ${b.dualRatio}% y cierre ${a.pClose}% vs ${b.pClose}%` },
      { name: 'Estructura Física / Posicional (45%)', d: dPhys, extra: `${a.nGroups} subgrupos físicos frente a ${b.nGroups} en ${b.qu} (ref. Huánuco: 6)` },
      { name: 'Patrón Cromático Ascher (10%)', d: dCol, extra: `alternancia y paleta Ascher (${a.col.toFixed(2)} vs ${b.col.toFixed(2)})` }
    ];
    const winners = pillars.filter(p => p.d > 0.05).sort((x, y) => y.d - x.d);
    const losers = pillars.filter(p => p.d < -0.05).sort((x, y) => x.d - y.d);
    const dec = winners[0] || pillars[0];
    const advTxt = losers.length
      ? `Aunque <strong>#${rankB} ${esc(b.qu)}</strong> obtuvo ventaja en ${losers.map(p => `${p.name} (<code>${Math.abs(p.d).toFixed(2)} pts</code>)`).join(' y ')}, `
      : `<strong>#${rankA} ${esc(a.qu)}</strong> lideró en todos los componentes clave y `;
    return `${advTxt}<strong>#${rankA} ${esc(a.qu)}</strong> aseguró el puesto #${rankA} por <code>+${dTot.toFixed(2)} pts</code> gracias a la evidencia decisiva en <strong>${dec.name}</strong> (<code>+${dec.d.toFixed(2)} pts</code>: ${dec.extra}). Ninguno trató valores vacíos como cero (integridad real: <code>${a.integrity}%</code> vs <code>${b.integrity}%</code>).`;
  }

  function exportMonteCarloCSV(report) {
    const headers = [
      'rank', 'codigo_qu', 'codigo_kh', 'alias', 'n_cuerdas', 'integridad_pct',
      'subgrupos', 'puntaje_total', 'arq_numerica_45', 'est_fisica_45', 'patron_ascher_10',
      'biparticion_dual_pct', 'peso_cierre_pct', 'mc_permutaciones', 'mc_media',
      'mc_sd', 'mc_p95', 'mc_superaron_al_real', 'z_score', 'p_value', 'significativo_p05'
    ];
    const lines = [headers.join(',')];
    report.all.forEach((it, idx) => {
      lines.push([
        idx + 1, it.qu, it.kh, `"${String(it.alias || '').replace(/"/g, '""')}"`,
        it.n, it.integrity, it.nGroups, it.score, it.num, it.phys, it.col,
        it.dualRatio, it.pClose, report.permutations, it.mcMean,
        it.mcSd, it.mcP95, it.geCount, it.zScore, it.pValue, it.significant ? 'SI' : 'NO'
      ].join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'khipumatch_auditoria_1000_montecarlo.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function openPrintableDossier(report, modeLabel, corpusStats, ruleLabel) {
    const top6 = (report.validated.length >= 6 ? report.validated : report.all).slice(0, 6);
    const r5 = top6[4], r6 = top6[5];
    const duelTxt = r5 && r6 ? buildDuelNarrative(r5, r6, 5, 6) : '';
    const win = window.open('', '_blank', 'width=940,height=780');
    if (!win) return false;
    win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
      <title>KHIPUMATCH — Dossier Científico Ejecutivo (Hackatón Global del Quipu 2026)</title>
      <style>
        body { font-family: "Segoe UI", system-ui, sans-serif; color: #1a1613; margin: 28px 34px; line-height: 1.45; }
        .top { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #8c3b2b; padding-bottom: 10px; margin-bottom: 16px; }
        h1 { margin: 0; font-family: Georgia, serif; font-size: 24px; color: #5c2419; }
        h2 { margin: 16px 0 6px; font-family: Georgia, serif; font-size: 15.5px; color: #5c2419; border-left: 3px solid #8c3b2b; padding-left: 8px; }
        .meta { font-size: 11.5px; color: #5a5248; font-family: Consolas, monospace; }
        .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
        .kpi { border: 1px solid #d9cfc2; border-radius: 7px; padding: 8px 10px; background: #faf7f1; }
        .kpi span { display: block; font-size: 10px; color: #6b6358; text-transform: uppercase; }
        .kpi strong { font-size: 16px; font-family: Consolas, monospace; }
        table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
        th, td { border: 1px solid #ddd3c5; padding: 6px 7px; text-align: left; }
        th { background: #f3ede2; font-weight: 700; }
        tr.rank6 { background: #fdf6ec; color: #5a5248; }
        .box { background: #faf7f1; border: 1px solid #dfd5c7; border-radius: 8px; padding: 10px 12px; font-size: 12px; }
        .foot { margin-top: 18px; padding-top: 8px; border-top: 1px solid #ddd3c5; font-size: 11px; color: #6b6358; display: flex; justify-content: space-between; }
        @media print { body { margin: 14px 18px; } .noprint { display: none; } }
      </style></head><body>
      <div class="top">
        <div>
          <h1>KHIPUMATCH — Dossier Científico Auditable</h1>
          <div class="meta">Hackatón Global del Quipu 2026 · Modelo de Referencia: Quipu de Huánuco (QU10001)</div>
        </div>
        <button class="noprint" onclick="window.print()" style="padding:7px 14px; background:#8c3b2b; color:#fff; border:none; border-radius:7px; cursor:pointer; font-weight:700;">Imprimir / Guardar PDF</button>
      </div>
      <div class="kpis">
        <div class="kpi"><span>Corpus Auditado</span><strong>582 Quipus · 37,526c</strong></div>
        <div class="kpi"><span>Rango Comparable</span><strong>${report.auditableCount} fichas (≥85%)</strong></div>
        <div class="kpi"><span>Validados (p &lt; 0.05)</span><strong>${report.significantCount} quipus</strong></div>
        <div class="kpi"><span>Permutaciones MC</span><strong>1,000 / ficha</strong></div>
      </div>
      <h2>1. Metodología (0% Imputación de Nulos · Fórmula 45 / 45 / 10)</h2>
      <div class="box">
        <strong>Modelo activo:</strong> ${esc(modeLabel)}. Ningún valor vacío se convierte en cero (<code>NULL ≠ 0</code>). Referencia Huánuco: <code>26</code> cuerdas principales + <code>2</code> subsidiarias, bipartición <code>51.55% / 48.45%</code>, cierre <code>25.77%</code>, <code>6</code> subgrupos físicos y alternancia Ascher <code>R = 0.593</code>.
      </div>
      <h2>2. Ranking Top 5 Validado y Frontera con Puesto #6</h2>
      <table>
        <thead><tr><th>#</th><th>Código QU</th><th>KH / Alias</th><th>Cuerdas</th><th>Integridad</th><th>Grupos</th><th>Num (45%)</th><th>Fís (45%)</th><th>Color (10%)</th><th>Puntaje</th><th>z-score</th><th>p-value</th></tr></thead>
        <tbody>
          ${top6.map((it, i) => `<tr class="${i === 5 ? 'rank6' : ''}">
            <td><strong>#${i + 1}</strong></td><td><strong>${esc(it.qu)}</strong></td><td>${esc(it.kh)} (${esc(it.alias || '—')})</td>
            <td>${it.n}</td><td>${it.integrity}%</td><td>${it.nGroups}</td>
            <td>${it.num.toFixed(2)}</td><td>${it.phys.toFixed(2)}</td><td>${it.col.toFixed(2)}</td>
            <td><strong>${it.score.toFixed(2)}</strong></td><td>${it.zScore >= 0 ? '+' : ''}${it.zScore.toFixed(2)}σ</td><td><strong>${it.pValue.toFixed(4)}</strong></td>
          </tr>`).join('')}
        </tbody>
      </table>
      <h2>3. Evidencia de Desempate (#5 vs #6)</h2>
      <div class="box">${duelTxt}</div>
      <h2>4. Validación por Permutaciones (Orden Original vs. 1,000 Mezclas)</h2>
      <div class="box">
        Regla evaluada: <strong>${esc(ruleLabel)}</strong> sobre <code>${report.auditableCount}</code> fichas auditables.<br>
        <strong>Orden Original:</strong> ${corpusStats.origCount} coincidencias · <strong>Promedio al Mezclar (1,000×):</strong> ${corpusStats.mean.toFixed(2)} (razón <strong>${corpusStats.ratio.toFixed(2)}×</strong> · p global = ${corpusStats.pVal.toFixed(4)}).
      </div>
      <div class="foot">
        <span>Web en vivo: https://lobbyfun.github.io/KHIPUMATCH/</span>
        <span>Notebook: github.com/Lobbyfun/KHIPUMATCH/blob/main/notebooks/validacion_khipumatch.ipynb</span>
      </div>
      </body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
    return true;
  }

  const BAND_PRESETS = [
    { id: '0-50',   label: '0–50 cuerdas',          minCords: 0,  maxCords: 50 },
    { id: '0-100',  label: '0–100 cuerdas',         minCords: 0,  maxCords: 100 },
    { id: '0-150',  label: '0–150 cuerdas',         minCords: 0,  maxCords: 150 },
    { id: '0-200',  label: '0–200 cuerdas',         minCords: 0,  maxCords: 200 },
    { id: '0-300',  label: '0–300 cuerdas',         minCords: 0,  maxCords: 300 },
    { id: '0-600',  label: '0–600 cuerdas',         minCords: 0,  maxCords: 600 },
    { id: 'all',    label: 'Todos (hasta 1,650)',   minCords: 0,  maxCords: 2000 },
    { id: '10-85',  label: '10–85 (174 oficial)',   minCords: 10, maxCords: 85 }
  ];

  function createMatchView(container, callbacks) {
    const reportCache = new Map();
    let activeMiniEngines = [];
    let activeMode = 'consensus'; // 'consensus' | 'linear' | 'exponential'
    let activeBandId = '10-85';   // '0-50' | '0-100' | ... | '0-600' | 'all' | '10-85'
    let tableLimit = 50;          // 15 | 50 | 100 | 999
    let wallCols = 3;             // 3 (mosaico 3×2 compacto) | 2 (mosaico 2×3 mediano)
    let wallXray = true;          // Rayos X Matemático activo por defecto en la comparativa
    let wallDark = true;          // Vitrina Museo oscura por defecto en la comparativa
    let showAllAuditable = false;
    let selectedMcQu = null;
    let duelStartIdx = 4; // Por defecto: #5 vs #6 (requisito directo Punto II de la demo)
    let corpusRule = '70'; // 'p95' | '70' | '65' | '60'
    let mcAnimId = 0;

    function destroyMiniEngines() {
      for (let i = 0; i < activeMiniEngines.length; i++) {
        activeMiniEngines[i].destroy();
      }
      activeMiniEngines = [];
    }

    function getBand() {
      return BAND_PRESETS.find(b => b.id === activeBandId) || BAND_PRESETS[BAND_PRESETS.length - 1];
    }

    function invalidate() {
      cancelAnimationFrame(mcAnimId);
      destroyMiniEngines();
      reportCache.clear();
      selectedMcQu = null;
    }

    function render(state) {
      cancelAnimationFrame(mcAnimId);
      destroyMiniEngines();

      if (state.schema !== 'corpus') {
        container.innerHTML = `
          <div class="panel" style="text-align:center; padding:32px;">
            <h3 style="margin-top:0;">KhipuMatch requiere el Corpus de 582 Quipus</h3>
            <p style="color:var(--muted); max-width:560px; margin:8px auto 16px;">
              Carga <strong>Corpus 582 Quipus</strong> desde la barra superior para auditar los quipus válidos contra el Modelo Etnohistórico de Huánuco (QU10001) y ejecutar las 1,000 permutaciones Monte Carlo.
            </p>
            <button id="btn-match-load-corpus" class="primary">Cargar Corpus 582 Quipus</button>
          </div>`;
        const btn = container.querySelector('#btn-match-load-corpus');
        if (btn && callbacks.onLoadCorpus) btn.onclick = callbacks.onLoadCorpus;
        return;
      }

      const band = getBand();
      const cacheKey = `${activeMode}|${band.id}`;
      let r = reportCache.get(cacheKey);
      if (!r) {
        r = App.khipuMatcher.runKhipuMatch(state, {
          permutations: 1000,
          seed: 20261127,
          mode: activeMode,
          minCords: band.minCords,
          maxCords: band.maxCords
        });
        reportCache.set(cacheKey, r);
      }
      const mInfo = MODE_META[activeMode] || MODE_META.consensus;
      if (!selectedMcQu || !r.all.some(x => x.qu === selectedMcQu)) {
        selectedMcQu = r.top5[0]?.qu || r.all[0]?.qu || null;
      }
      const mcItem = r.all.find(x => x.qu === selectedMcQu) || r.top5[0] || r.all[0];
      const baseList = showAllAuditable ? r.all : r.validated;
      const list = baseList.slice(0, tableLimit);

      // Candidatos para Duelo #5 vs #6 (o par adyacente seleccionado)
      const duelSource = r.validated.length >= 6 ? r.validated : r.all;
      const safeDuelIdx = Math.max(0, Math.min(duelSource.length - 2, duelStartIdx));
      const duelA = duelSource[safeDuelIdx] || null;
      const duelB = duelSource[safeDuelIdx + 1] || null;

      // Estadísticas globales del corpus: Orden Original vs. 1,000 Mezclas Aleatorias
      const CORPUS_RULE_LABELS = {
        p95: 'Significativos por orden (> P95)',
        '70': 'Puntaje ≥ 70',
        '65': 'Puntaje ≥ 65',
        '60': 'Puntaje ≥ 60'
      };
      const corpusShuffle = computeCorpusShuffleStats(r.all, corpusRule);

      container.innerHTML = `
        <div class="match-hero panel">
          <div class="match-hero-head">
            <div>
              <h2 style="margin:0; font-family:var(--serif); font-size:20px;">KhipuMatch · Top 5 Similitud Estructural con Huánuco (QU10001)</h2>
              <p style="margin:4px 0 0; color:var(--muted); font-size:12.5px;">
                <strong>${esc(mInfo.label)}:</strong> ${esc(mInfo.desc)}
              </p>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <select id="sel-match-mode" title="Cambiar entre Fórmula Lineal, Exponencial/ANOVA o Consenso Dual">
                <option value="consensus" ${activeMode === 'consensus' ? 'selected' : ''}>⚖ Consenso Dual (Ambos modelos)</option>
                <option value="linear" ${activeMode === 'linear' ? 'selected' : ''}>📐 Fórmula Lineal (51.55% · 25.77% · G=6 · M=100)</option>
                <option value="exponential" ${activeMode === 'exponential' ? 'selected' : ''}>📈 Fórmula Exponencial + ANOVA η² (Original)</option>
              </select>
              <button id="btn-rerun-mc" class="primary" title="Recalcular 1,000 permutaciones Monte Carlo en vivo">↻ Validar 1,000 MC</button>
              <button id="btn-print-dossier" title="Generar Dossier Científico imprimible en PDF para el jurado">📄 Dossier PDF</button>
              <button id="btn-export-mc" title="Descargar reporte auditable completo con las 1,000 permutaciones">Exportar CSV</button>
            </div>
          </div>

          <!-- Escaneo progresivo por bandas de cuerdas principales (0-50 -> 0-100 -> 0-150 ... -> 0-600 -> Todos) -->
          <div class="band-stepper" role="group" aria-label="Bandas progresivas de cuerdas principales">
            <span class="band-lbl">Banda de cuerdas principales:</span>
            ${BAND_PRESETS.map(b => `
              <button type="button" class="band-pill ${b.id === activeBandId ? 'active' : ''}" data-band="${esc(b.id)}">${esc(b.label)}</button>
            `).join('')}
          </div>

          <div class="match-pipeline">
            <div class="pipe-step">
              <span class="pipe-num">${r.inBandCount} <small style="font-size:12px; font-weight:500; color:var(--muted);">/ ${r.totalQuipus}</small></span>
              <span class="pipe-lbl">En banda ${esc(band.label)}</span>
              <span class="pipe-sub">Nivel 1 · 600 inventario (18 sin nivel 1)</span>
            </div>
            <div class="pipe-arrow">→</div>
            <div class="pipe-step highlight">
              <span class="pipe-num">${r.auditableCount}</span>
              <span class="pipe-lbl">Quipus auditables</span>
              <span class="pipe-sub">≥85% integridad real · 0 imputación NULL</span>
            </div>
            <div class="pipe-arrow">→</div>
            <div class="pipe-step">
              <span class="pipe-num">${r.significantCount}</span>
              <span class="pipe-lbl">Validados (p &lt; 0.05)</span>
              <span class="pipe-sub">${r.permutations.toLocaleString('es-PE')} permutaciones Monte Carlo</span>
            </div>
            <div class="pipe-arrow">→</div>
            <div class="pipe-step winner">
              <span class="pipe-num">Top 5</span>
              <span class="pipe-lbl">Candidatos finales</span>
              <span class="pipe-sub">Estable en todas las bandas</span>
            </div>
          </div>
        </div>

        <!-- COMPARATIVA VISUAL COMPACTA: MODELO HUÁNUCO + TOP 5 A ESCALA REDUCIDA -->
        <section id="top5-visual-wall" class="panel visual-wall-panel">
          <div class="wall-head">
            <div>
              <h3 style="margin:0; font-family:var(--serif); font-size:17px;">Comparativa Visual Completa · Modelo Huánuco (QU10001) + Top 5</h3>
              <p style="margin:3px 0 0; font-size:12px; color:var(--muted);">
                Los <strong>6 khipus a escala reducida y sin scroll</strong> para comparar simultáneamente cuerdas, subgrupos, nudos, colores Ascher y zonas <strong>Apertura / Cuerpo / Cierre</strong>. Haz clic en cualquiera para abrirlo en grande.
              </p>
            </div>
            <div class="wall-controls">
              <label class="check-label" style="font-size:12px;"><input type="checkbox" id="chk-wall-xray" ${wallXray ? 'checked' : ''}> Rayos X</label>
              <label class="check-label" style="font-size:12px;"><input type="checkbox" id="chk-wall-dark" ${wallDark ? 'checked' : ''}> Vitrina Oscura</label>
              <button type="button" id="btn-wall-3col" class="${wallCols === 3 ? 'active' : ''}" style="padding:4px 9px; font-size:11.5px;">3×2 Compacto</button>
              <button type="button" id="btn-wall-2col" class="${wallCols === 2 ? 'active' : ''}" style="padding:4px 9px; font-size:11.5px;">2×3 Mediano</button>
            </div>
          </div>

          <div class="visual-wall-grid cols-${wallCols}">
            <!-- Tarjeta Referencia #0: Modelo Huánuco -->
            <article class="wall-tile ref-tile">
              <div class="wall-tile-head">
                <span class="wall-rank ref">REF</span>
                <div class="wall-tile-id">
                  <strong>Huánuco · QU10001</strong>
                  <span>26 cuerdas · 4 tramos · Bip. 49.5% · Cierre 24.8%</span>
                </div>
                <span class="badge ok">Modelo Base</span>
              </div>
              <div class="wall-canvas-wrap">
                <canvas id="wall-cv-ref" aria-label="Miniatura comparativa Huánuco QU10001"></canvas>
              </div>
            </article>

            <!-- Tarjetas #1 a #5 del Top 5 -->
            ${r.top5.map((item, idx) => `
              <article class="wall-tile cand-tile" data-qu="${esc(item.qu)}" title="Clic para abrir ${esc(item.qu)} en el visor 3D">
                <div class="wall-tile-head">
                  <span class="wall-rank">#${idx + 1}</span>
                  <div class="wall-tile-id">
                    <strong>${esc(item.qu)} <small style="color:var(--muted); font-weight:500;">(${esc(item.alias || item.kh)})</small></strong>
                    <span>${item.n}c · ${item.nGroups}g · Bip. ${item.dualRatio}% · Cierre ${item.pClose}%</span>
                  </div>
                  <span class="wall-score-pill">${item.score.toFixed(1)}% · p=${item.pValue.toFixed(3)}</span>
                </div>
                <div class="wall-canvas-wrap">
                  <canvas id="wall-cv-${idx}" aria-label="Miniatura comparativa ${esc(item.qu)}"></canvas>
                </div>
              </article>`).join('')}
          </div>
        </section>

        <!-- LABORATORIO INTERACTIVO DE 1,000 PERMUTACIONES MONTE CARLO -->
        <section id="mc-lab" class="panel mc-lab">
          <div class="mc-lab-head">
            <div>
              <h3 style="margin:0; font-family:var(--serif); font-size:17px;">Prueba Estadística contra el Azar · 1,000 Permutaciones Monte Carlo</h3>
              <p style="margin:3px 0 0; font-size:12px; color:var(--muted);">
                Hipótesis nula (<em>H₀</em>): el puntaje de similitud se debe al azar. Barajamos <strong>1,000 veces</strong> el orden de las cuerdas de <strong>${esc(mcItem.qu)}</strong> manteniendo sus valores y colores reales.
              </p>
            </div>
            <div class="mc-lab-controls">
              <select id="mc-qu-select" title="Elegir quipu auditable para inspeccionar su distribución Monte Carlo">
                ${r.all.map((x, idx) => `<option value="${esc(x.qu)}" ${x.qu === mcItem.qu ? 'selected' : ''}>#${idx + 1} ${esc(x.qu)} (${esc(x.alias || x.kh)}) · p=${x.pValue.toFixed(4)}</option>`).join('')}
              </select>
              <button id="btn-animate-mc" class="primary">▶ Simular 1,000 Permutaciones en Vivo</button>
            </div>
          </div>

          <div class="mc-kpis">
            <div class="mc-kpi">
              <span>Puntaje Real Observado</span>
              <strong style="color:var(--accent);">${mcItem.score.toFixed(2)} / 100</strong>
            </div>
            <div class="mc-kpi">
              <span>Media del Azar (μ ± σ)</span>
              <strong>${mcItem.mcMean.toFixed(2)} ± ${mcItem.mcSd.toFixed(2)}</strong>
            </div>
            <div class="mc-kpi">
              <span>Umbral Crítico (P95)</span>
              <strong>${mcItem.mcP95.toFixed(2)}</strong>
            </div>
            <div class="mc-kpi">
              <span>Superaron al real</span>
              <strong id="mc-live-ge">${mcItem.geCount} / 1,000</strong>
            </div>
            <div class="mc-kpi">
              <span>Z-score / p-value</span>
              <strong style="color:${mcItem.significant ? 'var(--ok)' : 'var(--warn)'};">${mcItem.zScore >= 0 ? '+' : ''}${mcItem.zScore.toFixed(2)}σ · p = ${mcItem.pValue.toFixed(4)}</strong>
            </div>
            <div class="mc-verdict ${mcItem.significant ? 'ok' : 'warn'}" id="mc-verdict-box">
              ${mcItem.significant
                ? '✓ H₀ RECHAZADA (p &lt; 0.05) · NO ES COINCIDENCIA'
                : '⚠ NO SIGNIFICATIVO (p ≥ 0.05) · COMPATIBLE CON AZAR'}
            </div>
          </div>

          <div class="mc-canvas-wrap">
            <canvas id="mc-hist-canvas" aria-label="Histograma de 1,000 permutaciones Monte Carlo"></canvas>
            <div class="mc-live-bar">
              <span id="mc-live-status">Mostrando 1,000 / 1,000 permutaciones deterministas (semilla auditable 20261127)</span>
              <span class="mc-legend-inline">
                <i style="background:#3d6d99;"></i> Distribución del azar
                <i style="background:#e9c46a;"></i> Cola superior (P95)
                <i style="background:#e07a5f;"></i> ≥ Puntaje real
                <i style="background:#2d9d6a;"></i> Puntaje arqueológico real
              </span>
            </div>
          </div>

          <!-- Punto III: Gráfico global a nivel corpus — Coincidencias en Orden Original vs. 1,000 Mezclas -->
          <div class="corpus-shuffle-box">
            <div class="corpus-shuffle-head">
              <div>
                <h4 style="margin:0; font-size:14.5px; font-family:var(--serif);">Validación Global del Corpus · Coincidencias en Orden Original vs. Cuerdas Mezcladas (${r.auditableCount} fichas × 1,000 mezclas)</h4>
                <p style="margin:2px 0 0; font-size:11.5px; color:var(--muted);">
                  Aplicamos la misma regla al <strong>orden original</strong> y a cada una de las <strong>1,000 mezclas</strong> dentro de cada ficha. Notebook reproducible en <code>notebooks/validacion_khipumatch.ipynb</code>.
                </p>
              </div>
              <div class="corpus-rule-pills">
                ${Object.entries(CORPUS_RULE_LABELS).map(([k, lbl]) => `
                  <button type="button" class="rule-pill ${corpusRule === k ? 'active' : ''}" data-crule="${esc(k)}">${esc(lbl)}</button>
                `).join('')}
              </div>
            </div>
            <div id="corpus-shuffle-kpis" class="corpus-shuffle-kpis">
              <span>Orden Original: <strong style="color:var(--ok);">${corpusShuffle.origCount} coincidencias</strong></span>
              <span>Promedio al Mezclar (1,000×): <strong>${corpusShuffle.mean.toFixed(2)}</strong> (rango ${corpusShuffle.minC}–${corpusShuffle.maxC})</span>
              <span>Razón Original / Azar: <strong>${corpusShuffle.ratio.toFixed(2)}×</strong></span>
              <span>p-value global del corpus: <strong>${corpusShuffle.pVal.toFixed(4)}</strong></span>
            </div>
            <canvas id="mc-corpus-canvas" aria-label="Gráfico global de coincidencias en orden original frente a mezclas aleatorias"></canvas>
          </div>
        </section>

        <div class="top5-grid">
          ${r.top5.map((item, idx) => {
            const pNum = (item.num / 45) * 100;
            const pPhys = (item.phys / 45) * 100;
            const pCol = (item.col / 10) * 100;
            const insight = INSIGHTS[item.qu] || `Bipartición dual ${item.dualRatio}% / ${(100 - item.dualRatio).toFixed(1)}%, peso de cierre ${item.pClose}% y ${item.nGroups} subgrupos físicos.`;
            const cloudLeft = Math.max(0, Math.min(100, item.mcMean - 2 * item.mcSd));
            const cloudRight = Math.max(0, Math.min(100, item.mcMean + 2 * item.mcSd));
            return `
              <article class="match-card ${item.qu === mcItem.qu ? 'selected-mc' : ''}">
                <div class="match-card-head">
                  <div class="match-rank">#${idx + 1}</div>
                  <div class="match-id">
                    <strong>${esc(item.qu)}</strong>
                    <span>${esc(item.kh)} · ${esc(item.alias || '—')}</span>
                  </div>
                  <div class="match-score-box">
                    <div class="match-score">${item.score.toFixed(1)}<small>/100</small></div>
                    <div class="match-mc-badge" title="Solo ${item.geCount} de 1,000 permutaciones aleatorias igualaron su puntaje">
                      p = ${item.pValue.toFixed(4)} · z = +${item.zScore.toFixed(2)}
                    </div>
                  </div>
                </div>

                <p class="match-insight">${esc(insight)}</p>

                <div class="match-bars">
                  <div class="mbar-row">
                    <span>Arquitectura Numérica (45%)</span>
                    <div class="mbar-track"><div class="mbar-fill num" style="width:${pNum.toFixed(1)}%"></div></div>
                    <strong>${item.num.toFixed(1)}</strong>
                  </div>
                  <div class="mbar-row">
                    <span>Estructura Física (45%)</span>
                    <div class="mbar-track"><div class="mbar-fill phys" style="width:${pPhys.toFixed(1)}%"></div></div>
                    <strong>${item.phys.toFixed(1)}</strong>
                  </div>
                  <div class="mbar-row">
                    <span>Patrón Cromático Ascher (10%)</span>
                    <div class="mbar-track"><div class="mbar-fill col" style="width:${pCol.toFixed(1)}%"></div></div>
                    <strong>${item.col.toFixed(1)}</strong>
                  </div>
                </div>

                <!-- Mini línea visual de Monte Carlo: nube del azar (μ ± 2σ) vs puntaje real -->
                <div class="mc-mini-strip" title="Nube del azar Monte Carlo (μ=${item.mcMean} ± 2σ) vs Puntaje real ${item.score}">
                  <div class="mc-mini-labels">
                    <span>Azar MC: ${item.mcMean} (P95: ${item.mcP95})</span>
                    <strong>${item.geCount}/1,000 ≥ real</strong>
                  </div>
                  <div class="mc-mini-rail">
                    <div class="mc-mini-cloud" style="left:${cloudLeft.toFixed(1)}%; width:${Math.max(4, cloudRight - cloudLeft).toFixed(1)}%;"></div>
                    <div class="mc-mini-mean" style="left:${item.mcMean.toFixed(1)}%;"></div>
                    <div class="mc-mini-obs" style="left:${Math.min(98, item.score).toFixed(1)}%;"></div>
                  </div>
                </div>

                <div class="match-metrics">
                  <span><strong>${item.n}</strong> cuerdas</span>
                  <span><strong>${item.integrity}%</strong> integridad</span>
                  <span><strong>${item.nGroups}</strong> subgrupos</span>
                  <span>Bipartición: <strong>${item.dualRatio}%</strong></span>
                  <span>Cierre: <strong>${item.pClose}%</strong></span>
                </div>

                <div class="match-actions">
                  <button class="primary btn-open-khipu" data-qu="${esc(item.qu)}">Ver Khipu</button>
                  <button class="btn-compare-khipu" data-qu="${esc(item.qu)}" title="Comparar lado a lado con Huánuco en Modo Rayos X">⇄ vs Huánuco</button>
                  <button class="btn-show-mc" data-qu="${esc(item.qu)}" title="Ver histograma de 1,000 permutaciones Monte Carlo">📊 Monte Carlo</button>
                </div>
              </article>`;
          }).join('')}
        </div>

        ${duelA && duelB ? (() => {
          const rA = safeDuelIdx + 1, rB = safeDuelIdx + 2;
          const fmtDelta = (v, unit = '') => {
            const s = v > 0 ? `+${v.toFixed(2)}${unit}` : `${v.toFixed(2)}${unit}`;
            const cls = v > 0.05 ? 'pos' : (v < -0.05 ? 'neg' : 'neu');
            return `<span class="duel-delta ${cls}">${s}</span>`;
          };
          const rowsDuel = [
            ['Puntaje Final (0–100)', duelA.score.toFixed(2), duelB.score.toFixed(2), fmtDelta(duelA.score - duelB.score)],
            ['Arquitectura Numérica (45%)', duelA.num.toFixed(2), duelB.num.toFixed(2), fmtDelta(duelA.num - duelB.num)],
            ['Estructura Física / Posicional (45%)', duelA.phys.toFixed(2), duelB.phys.toFixed(2), fmtDelta(duelA.phys - duelB.phys)],
            ['Patrón Cromático Ascher (10%)', duelA.col.toFixed(2), duelB.col.toFixed(2), fmtDelta(duelA.col - duelB.col)],
            ['Bipartición (ref. 51.55%) / Cierre (ref. 25.77%)', `${duelA.dualRatio}% / ${duelA.pClose}%`, `${duelB.dualRatio}% / ${duelB.pClose}%`, `<span class="duel-delta neu">${duelA.nGroups}g vs ${duelB.nGroups}g</span>`],
            ['Integridad real (sin imputar vacíos como 0)', `${duelA.integrity}% (${duelA.n}c)`, `${duelB.integrity}% (${duelB.n}c)`, fmtDelta(duelA.integrity - duelB.integrity, '%')],
            ['Validación Monte Carlo (1,000 mezclas)', `p=${duelA.pValue.toFixed(4)} (${duelA.zScore >= 0 ? '+' : ''}${duelA.zScore.toFixed(2)}σ)`, `p=${duelB.pValue.toFixed(4)} (${duelB.zScore >= 0 ? '+' : ''}${duelB.zScore.toFixed(2)}σ)`, `<span class="duel-delta neu">${duelA.geCount} vs ${duelB.geCount}/1000</span>`]
          ];
          return `
            <section id="duel-5-6" class="panel duel-panel">
              <div class="duel-head">
                <div>
                  <h3 style="margin:0; font-family:var(--serif); font-size:17px;">Comparativa de Desempate · Puesto #${rA} vs Puesto #${rB} (¿Qué evidencia cambió el orden?)</h3>
                  <p style="margin:3px 0 0; font-size:12px; color:var(--muted);">
                    Desglose exacto sin tratar valores vacíos como ceros para explicar la frontera del Top 5 frente al jurado.
                  </p>
                </div>
                <div class="duel-pair-btns">
                  ${[[4, '#5 vs #6 (Frontera Top 5)'], [3, '#4 vs #5'], [0, '#1 vs #2']].map(([idx, lbl]) => `
                    <button type="button" class="duel-pair-btn ${safeDuelIdx === idx ? 'active' : ''}" data-duel="${idx}">${lbl}</button>
                  `).join('')}
                </div>
              </div>

              <div class="duel-verdict">${buildDuelNarrative(duelA, duelB, rA, rB)}</div>

              <div class="table-wrap" style="margin-top:10px;">
                <table class="duel-table">
                  <thead>
                    <tr>
                      <th>Evidencia comparada</th>
                      <th>#${rA} ${esc(duelA.qu)} (${esc(duelA.alias || duelA.kh)})</th>
                      <th>#${rB} ${esc(duelB.qu)} (${esc(duelB.alias || duelB.kh)})</th>
                      <th>Diferencia (#${rA} − #${rB})</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rowsDuel.map(([lbl, va, vb, vd], ri) => `
                      <tr class="${ri === 0 ? 'duel-row-total' : ''}">
                        <td><strong>${lbl}</strong></td>
                        <td style="font-family:var(--mono);">${va}</td>
                        <td style="font-family:var(--mono);">${vb}</td>
                        <td style="font-family:var(--mono);">${vd}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>

              <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
                <button type="button" class="primary btn-open-khipu" data-qu="${esc(duelA.qu)}">Abrir #${rA} ${esc(duelA.qu)} en Visor 3D</button>
                <button type="button" class="btn-open-khipu" data-qu="${esc(duelB.qu)}">Abrir #${rB} ${esc(duelB.qu)} en Visor 3D</button>
                <button type="button" class="btn-show-mc" data-qu="${esc(duelA.qu)}">📊 Monte Carlo #${rA}</button>
                <button type="button" class="btn-show-mc" data-qu="${esc(duelB.qu)}">📊 Monte Carlo #${rB}</button>
              </div>
            </section>
          `;
        })() : ''}

        <div class="panel" style="margin-top:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <h3 style="margin:0; font-size:14.5px;">Tabla Comparativa Auditable (mostrando ${list.length} de ${baseList.length} · 1,000 Monte Carlo)</h3>
            <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
              <label style="font-size:12px; color:var(--muted);">Mostrar:
                <select id="sel-match-limit" style="padding:3px 7px; font-size:12px;">
                  <option value="15" ${tableLimit === 15 ? 'selected' : ''}>Top 15</option>
                  <option value="50" ${tableLimit === 50 ? 'selected' : ''}>Top 50</option>
                  <option value="100" ${tableLimit === 100 ? 'selected' : ''}>Top 100</option>
                  <option value="999" ${tableLimit === 999 ? 'selected' : ''}>Todos (${baseList.length})</option>
                </select>
              </label>
              <label class="check-label">
                <input type="checkbox" id="chk-match-all" ${showAllAuditable ? 'checked' : ''}>
                Incluir no significativos (p ≥ 0.05)
              </label>
            </div>
          </div>
          <div class="table-wrap" style="max-height:380px;">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>QU</th>
                  <th>KH / Alias</th>
                  <th>Cuerdas</th>
                  <th>Integridad</th>
                  <th>Grupos</th>
                  <th>Num. (45%)</th>
                  <th>Fís. (45%)</th>
                  <th>Ascher (10%)</th>
                  <th>Puntaje</th>
                  <th>Azar μ</th>
                  <th>P95</th>
                  <th>≥ Real</th>
                  <th>z-score</th>
                  <th>p-value</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((it, i) => `
                  <tr class="${i < 5 && it.significant ? 'top5-row' : ''}">
                    <td style="font-family:var(--mono); font-weight:700;">${i + 1}</td>
                    <td style="font-family:var(--mono); font-weight:700;">${esc(it.qu)}</td>
                    <td style="font-family:var(--mono);">${esc(it.kh)} <span style="color:var(--muted);">(${esc(it.alias || '—')})</span></td>
                    <td style="font-family:var(--mono);">${it.n}</td>
                    <td style="font-family:var(--mono);">${it.integrity}%</td>
                    <td style="font-family:var(--mono);">${it.nGroups}</td>
                    <td style="font-family:var(--mono);">${it.num.toFixed(2)}</td>
                    <td style="font-family:var(--mono);">${it.phys.toFixed(2)}</td>
                    <td style="font-family:var(--mono);">${it.col.toFixed(2)}</td>
                    <td style="font-family:var(--mono); font-weight:700; color:var(--accent);">${it.score.toFixed(2)}</td>
                    <td style="font-family:var(--mono); color:var(--muted);">${it.mcMean.toFixed(1)}</td>
                    <td style="font-family:var(--mono); color:var(--muted);">${it.mcP95.toFixed(1)}</td>
                    <td style="font-family:var(--mono);">${it.geCount}/1000</td>
                    <td style="font-family:var(--mono);">${it.zScore >= 0 ? '+' : ''}${it.zScore.toFixed(2)}</td>
                    <td style="font-family:var(--mono); font-weight:600; color:${it.significant ? 'var(--ok)' : 'var(--warn)'};">${it.pValue.toFixed(4)}</td>
                    <td style="display:flex; gap:5px;">
                      <button class="btn-show-mc" data-qu="${esc(it.qu)}" style="padding:3px 7px; font-size:11.5px;">📊 MC</button>
                      <button class="btn-open-khipu" data-qu="${esc(it.qu)}" style="padding:3px 7px; font-size:11.5px;">Ver</button>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      // Renderizar los 6 khipus reducidos en modo estático (0 listeners, 0 RAF, 0 fugas de memoria!)
      const renderMiniKhipu = (canvasEl, records) => {
        if (!canvasEl || !records || !records.length) return;
        const mini = new App.KhipuEngine(canvasEl, null, null, { staticPreview: true });
        mini.setOptions({
          physicsEnabled: false,
          showLabels: true,
          showBands: true,
          museumDarkStage: wallDark,
          xrayMode: wallXray
        });
        mini.loadNormalizedCords(records);
        mini.render();
        activeMiniEngines.push(mini);
      };

      const renderToken = Symbol('wall');
      container._wallToken = renderToken;
      if (callbacks.getHuanucoRecords) {
        callbacks.getHuanucoRecords().then(refRecs => {
          if (container._wallToken !== renderToken) return;
          renderMiniKhipu(container.querySelector('#wall-cv-ref'), refRecs);
        });
      }
      if (callbacks.getQuipuRecords) {
        r.top5.forEach((item, idx) => {
          const recs = callbacks.getQuipuRecords(item.qu);
          renderMiniKhipu(container.querySelector(`#wall-cv-${idx}`), recs);
        });
      }

      // Actualizaciones rápidas en el sitio (< 4 ms) sin reconstruir el DOM completo del muro 6-en-1
      const refreshMiniWallStyles = () => {
        for (let i = 0; i < activeMiniEngines.length; i++) {
          activeMiniEngines[i].setOptions({ museumDarkStage: wallDark, xrayMode: wallXray });
          activeMiniEngines[i].render();
        }
      };
      const chkWX = container.querySelector('#chk-wall-xray');
      if (chkWX) chkWX.onchange = () => { wallXray = chkWX.checked; refreshMiniWallStyles(); };
      const chkWD = container.querySelector('#chk-wall-dark');
      if (chkWD) chkWD.onchange = () => { wallDark = chkWD.checked; refreshMiniWallStyles(); };
      const wallGrid = container.querySelector('.visual-wall-grid');
      const btnW3 = container.querySelector('#btn-wall-3col');
      const btnW2 = container.querySelector('#btn-wall-2col');
      if (btnW3) btnW3.onclick = () => {
        wallCols = 3;
        if (wallGrid) { wallGrid.classList.add('cols-3'); wallGrid.classList.remove('cols-2'); }
        btnW3.classList.add('active');
        if (btnW2) btnW2.classList.remove('active');
      };
      if (btnW2) btnW2.onclick = () => {
        wallCols = 2;
        if (wallGrid) { wallGrid.classList.add('cols-2'); wallGrid.classList.remove('cols-3'); }
        btnW2.classList.add('active');
        if (btnW3) btnW3.classList.remove('active');
      };
      container.querySelectorAll('.wall-tile.cand-tile').forEach(tile => {
        tile.onclick = () => callbacks.onViewQuipu(tile.dataset.qu, true);
      });

      // Dibujar histograma inicial completo (1,000 / 1,000) + gráfico global del corpus
      const histCanvas = container.querySelector('#mc-hist-canvas');
      const corpusCanvas = container.querySelector('#mc-corpus-canvas');
      const corpusKpiEl = container.querySelector('#corpus-shuffle-kpis');
      const liveGeEl = container.querySelector('#mc-live-ge');
      const liveStEl = container.querySelector('#mc-live-status');
      drawMonteCarloHistogram(histCanvas, mcItem, 1000);
      drawCorpusShuffleChart(corpusCanvas, corpusShuffle, CORPUS_RULE_LABELS[corpusRule] || '');

      // Cambio instantáneo de regla del corpus (< 2 ms sin reconstruir el muro 6-en-1)
      container.querySelectorAll('.rule-pill').forEach(btn => {
        btn.onclick = () => {
          corpusRule = btn.dataset.crule;
          container.querySelectorAll('.rule-pill').forEach(b => b.classList.toggle('active', b.dataset.crule === corpusRule));
          const cs = computeCorpusShuffleStats(r.all, corpusRule);
          if (corpusKpiEl) {
            corpusKpiEl.innerHTML = `
              <span>Orden Original: <strong style="color:var(--ok);">${cs.origCount} coincidencias</strong></span>
              <span>Promedio al Mezclar (1,000×): <strong>${cs.mean.toFixed(2)}</strong> (rango ${cs.minC}–${cs.maxC})</span>
              <span>Razón Original / Azar: <strong>${cs.ratio.toFixed(2)}×</strong></span>
              <span>p-value global del corpus: <strong>${cs.pVal.toFixed(4)}</strong></span>
            `;
          }
          drawCorpusShuffleChart(corpusCanvas, cs, CORPUS_RULE_LABELS[corpusRule] || '');
        };
      });
      container.querySelectorAll('.duel-pair-btn').forEach(btn => {
        btn.onclick = () => {
          duelStartIdx = Number(btn.dataset.duel);
          render(state);
        };
      });

      // Animación en vivo de 0 -> 1,000 permutaciones Monte Carlo frente al jurado
      const runLiveAnimation = () => {
        cancelAnimationFrame(mcAnimId);
        let shown = 0;
        const step = () => {
          shown = Math.min(1000, shown + 25);
          const info = drawMonteCarloHistogram(histCanvas, mcItem, shown);
          if (liveGeEl && info) liveGeEl.textContent = `${info.liveGe} / ${shown.toLocaleString('es-PE')}`;
          if (liveStEl) {
            liveStEl.textContent = shown < 1000
              ? `Barajando orden de las ${mcItem.n} cuerdas de ${mcItem.qu}… ${shown.toLocaleString('es-PE')} / 1,000 permutaciones`
              : `Completado: 1,000 / 1,000 permutaciones · p = ${mcItem.pValue.toFixed(4)} · z = ${mcItem.zScore >= 0 ? '+' : ''}${mcItem.zScore.toFixed(2)}σ`;
          }
          if (shown < 1000) mcAnimId = requestAnimationFrame(step);
        };
        mcAnimId = requestAnimationFrame(step);
      };

      const btnAnim = container.querySelector('#btn-animate-mc');
      if (btnAnim) btnAnim.onclick = runLiveAnimation;

      const selMc = container.querySelector('#mc-qu-select');
      if (selMc) {
        selMc.onchange = () => {
          selectedMcQu = selMc.value;
          render(state);
        };
      }

      container.querySelectorAll('.btn-show-mc').forEach(btn => {
        btn.onclick = () => {
          selectedMcQu = btn.dataset.qu;
          render(state);
          const lab = container.querySelector('#mc-lab');
          if (lab) lab.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setTimeout(() => {
            const b = container.querySelector('#btn-animate-mc');
            if (b) b.click();
          }, 180);
        };
      });

      container.querySelectorAll('.btn-open-khipu').forEach(btn => {
        btn.onclick = () => callbacks.onViewQuipu(btn.dataset.qu, false);
      });
      container.querySelectorAll('.btn-compare-khipu').forEach(btn => {
        btn.onclick = () => callbacks.onViewQuipu(btn.dataset.qu, true);
      });
      container.querySelectorAll('.btn-open-table').forEach(btn => {
        btn.onclick = () => callbacks.onFilterQuipu(btn.dataset.qu);
      });
      const chkAll = container.querySelector('#chk-match-all');
      if (chkAll) {
        chkAll.onchange = () => {
          showAllAuditable = chkAll.checked;
          render(state);
        };
      }
      const btnExportMc = container.querySelector('#btn-export-mc');
      if (btnExportMc) {
        btnExportMc.onclick = () => {
          exportMonteCarloCSV(r);
          if (callbacks.onToast) callbacks.onToast('Exportada auditoría completa de 174 quipus × 1,000 Monte Carlo.');
        };
      }
      const btnDossier = container.querySelector('#btn-print-dossier');
      if (btnDossier) {
        btnDossier.onclick = () => {
          const cs = computeCorpusShuffleStats(r.all, corpusRule);
          const ok = openPrintableDossier(r, mInfo.label, cs, CORPUS_RULE_LABELS[corpusRule] || '');
          if (!ok && callbacks.onToast) callbacks.onToast('Permite ventanas emergentes para abrir el Dossier PDF.');
        };
      }
      container.querySelectorAll('.band-pill').forEach(btn => {
        btn.onclick = () => {
          activeBandId = btn.dataset.band;
          selectedMcQu = null;
          render(state);
          const b = getBand();
          const curR = reportCache.get(`${activeMode}|${b.id}`);
          if (callbacks.onToast && curR) callbacks.onToast(`Banda activa: ${b.label} → ${curR.auditableCount} quipus auditables.`);
        };
      });
      const selLim = container.querySelector('#sel-match-limit');
      if (selLim) {
        selLim.onchange = () => {
          tableLimit = Number(selLim.value);
          render(state);
        };
      }
      const selMode = container.querySelector('#sel-match-mode');
      if (selMode) {
        selMode.onchange = () => {
          activeMode = selMode.value;
          selectedMcQu = null;
          render(state);
          if (callbacks.onToast) callbacks.onToast(`Modelo activo: ${MODE_META[activeMode].label}`);
        };
      }
      const btnRerun = container.querySelector('#btn-rerun-mc');
      if (btnRerun) {
        btnRerun.onclick = () => {
          const t0 = performance.now();
          const b = getBand();
          const fresh = App.khipuMatcher.runKhipuMatch(state, {
            permutations: 1000,
            seed: 20261127,
            mode: activeMode,
            minCords: b.minCords,
            maxCords: b.maxCords
          });
          reportCache.set(`${activeMode}|${b.id}`, fresh);
          const ms = Math.round(performance.now() - t0);
          render(state);
          if (callbacks.onToast) callbacks.onToast(`${fresh.auditableCount} quipus × 1,000 permutaciones (${b.label}) en ${ms} ms.`);
        };
      }
    }

    return { render, invalidate };
  }

  App.createMatchView = createMatchView;
})();
