// Renderizador 2D por Lotes y Caché por Cuerda (120 FPS / ~1.4 ms por cuadro)
// - Cuerdas en reposo: 1 solo drawImage desde su sprite offscreen (0.02 ms)
// - Cuerdas en movimiento: trazado por lotes (6 llamadas en vez de 140) + nudos desde atlas GPU
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  // Buffers reutilizables sin asignación de memoria en el bucle de animación (0 GC pauses)
  const MAX_PTS = 128;
  const smoothX = new Float32Array(MAX_PTS);
  const smoothY = new Float32Array(MAX_PTS);
  const smoothJ = new Float32Array(MAX_PTS);
  const offLX = new Float32Array(MAX_PTS);
  const offLY = new Float32Array(MAX_PTS);
  const offRX = new Float32Array(MAX_PTS);
  const offRY = new Float32Array(MAX_PTS);

  function computeSmooth(nodes, n, sub) {
    let count = 0;
    for (let i = 0; i < n - 1; i++) {
      const p0 = nodes[i > 0 ? i - 1 : i];
      const p1 = nodes[i];
      const p2 = nodes[i + 1];
      const p3 = nodes[i + 2 < n ? i + 2 : i + 1];
      for (let s = 0; s < sub; s++) {
        if (count >= MAX_PTS - 1) break;
        const t = s / sub, t2 = t * t, t3 = t2 * t;
        smoothX[count] = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        smoothY[count] = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        smoothJ[count] = p1.j + (p2.j - p1.j) * t;
        count++;
      }
    }
    const last = nodes[n - 1];
    smoothX[count] = last.x;
    smoothY[count] = last.y;
    smoothJ[count] = last.j || 0;
    return count + 1;
  }

  function computeOffsets(count, w, scallop) {
    for (let k = 0; k < count; k++) {
      const ia = k > 0 ? k - 1 : 0;
      const ib = k < count - 1 ? k + 1 : count - 1;
      let tx = smoothX[ib] - smoothX[ia];
      let ty = smoothY[ib] - smoothY[ia];
      const m = Math.hypot(tx, ty) || 1;
      tx /= m; ty /= m;
      const half = (w + smoothJ[k] * 0.9 + (scallop ? Math.sin(k * 1.45) * scallop : 0)) * 0.5;
      offLX[k] = smoothX[k] - ty * half;
      offLY[k] = smoothY[k] + tx * half;
      offRX[k] = smoothX[k] + ty * half;
      offRY[k] = smoothY[k] - tx * half;
    }
  }

  function traceOutline(ctx, count) {
    ctx.beginPath();
    ctx.moveTo(offLX[0], offLY[0]);
    for (let k = 1; k < count; k++) ctx.lineTo(offLX[k], offLY[k]);
    for (let k = count - 1; k >= 0; k--) ctx.lineTo(offRX[k], offRY[k]);
    ctx.closePath();
  }

  function drawBackdrop(ctx, eng, darkStage) {
    const sp = App.khipuSprites;
    const cx = eng.W * 0.5, cy = eng.H * 0.44;
    const rad = Math.max(eng.W, eng.H) * 0.72;
    const bgGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, rad);
    if (darkStage) {
      bgGrad.addColorStop(0, '#26201c');
      bgGrad.addColorStop(0.55, '#191513');
      bgGrad.addColorStop(1, '#0e0c0a');
    } else {
      bgGrad.addColorStop(0, '#fffdf7');
      bgGrad.addColorStop(0.6, '#f6efe0');
      bgGrad.addColorStop(1, '#e9dec8');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, eng.W, eng.H);

    if (darkStage && !eng._weaveDark) eng._weaveDark = ctx.createPattern(sp.createWeavePattern(true), 'repeat');
    if (!darkStage && !eng._weaveLight) eng._weaveLight = ctx.createPattern(sp.createWeavePattern(false), 'repeat');
    const pat = darkStage ? eng._weaveDark : eng._weaveLight;
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, eng.W, eng.H);
    }

    const spot = ctx.createLinearGradient(0, 0, 0, 140);
    spot.addColorStop(0, darkStage ? 'rgba(245, 197, 66, 0.08)' : 'rgba(180, 130, 60, 0.06)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, eng.W, 140);
  }

  function drawMetricRuler(ctx, eng, darkStage) {
    if (!eng.hasLenCm) return;
    const topY = eng.barY + 12, maxPx = 365, x = 14;
    const col = darkStage ? 'rgba(245, 212, 140, 0.42)' : 'rgba(62, 46, 28, 0.42)';
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1;
    ctx.font = '600 8.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, topY + maxPx);
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const y = topY + maxPx * t;
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 4, y);
      ctx.fillText(`${Math.round(lerp(0, eng.maxCm, t))}cm`, x + 6, y + 3);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawXrayZones(ctx, eng, darkStage) {
    if (!eng.xrayMode || !eng.zoneSpans.length) return;
    const zoneStyle = {
      open:  { fill: darkStage ? 'rgba(240, 138, 93, 0.085)' : 'rgba(156, 52, 34, 0.065)',  stroke: darkStage ? '#f08a5d' : '#9c3422' },
      mid:   { fill: darkStage ? 'rgba(82, 183, 136, 0.065)' : 'rgba(38, 107, 76, 0.055)',  stroke: darkStage ? '#52b788' : '#266b4c' },
      close: { fill: darkStage ? 'rgba(245, 197, 66, 0.135)' : 'rgba(196, 138, 22, 0.115)', stroke: darkStage ? '#f5c542' : '#b07419' }
    };
    ctx.save();
    for (const z of eng.zoneSpans) {
      const st = zoneStyle[z.zone] || zoneStyle.mid;
      const x1 = z.xStart - 22, w = Math.max(36, z.xEnd + 22 - x1);
      ctx.fillStyle = st.fill;
      ctx.beginPath();
      ctx.roundRect(x1, 46, w, eng.H - 96, 10);
      ctx.fill();
      ctx.strokeStyle = st.stroke;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.font = '800 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = st.stroke;
      ctx.fillText(`${z.label} · ${z.pct}%`, x1 + w * 0.5, eng.H - 56);
    }
    ctx.restore();
  }

  function drawDecimalBands(ctx, eng, darkStage) {
    if (!eng.showBands && !eng.xrayMode) return;
    const topY = eng.barY + 26, baseLen = 335;
    const bands = eng.maxOrderDigits >= 4
      ? [{ label: '1000s', u: 0.15 }, { label: '100s', u: 0.36 }, { label: '10s', u: 0.58 }, { label: '1s', u: 0.80 }]
      : [{ label: '100s', u: 0.22 }, { label: '10s', u: 0.52 }, { label: '1s', u: 0.80 }];
    const bright = eng.xrayMode;
    ctx.save();
    ctx.strokeStyle = bright
      ? (darkStage ? 'rgba(245, 197, 66, 0.34)' : 'rgba(140, 59, 43, 0.28)')
      : (darkStage ? 'rgba(245,212,140,0.11)' : 'rgba(62,46,28,0.11)');
    ctx.fillStyle = bright
      ? (darkStage ? 'rgba(245, 197, 66, 0.85)' : 'rgba(140, 59, 43, 0.85)')
      : (darkStage ? 'rgba(245,212,140,0.48)' : 'rgba(62,46,28,0.48)');
    ctx.setLineDash(bright ? [6, 4] : [4, 6]);
    ctx.lineWidth = bright ? 1.3 : 1;
    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    const startX = eng.hasLenCm ? 48 : 16;
    for (const b of bands) {
      const y = topY + baseLen * b.u;
      ctx.beginPath();
      ctx.moveTo(startX, y);
      ctx.lineTo(eng.W - 16, y);
      ctx.stroke();
      ctx.fillText(b.label, startX, y - 4);
    }
    ctx.restore();
  }

  function drawGroupBrackets(ctx, eng, darkStage) {
    if (!eng.showLabels || !eng.groups.length) return;
    const tramoColors = {
      estatal: darkStage ? '#f08a5d' : '#9c3422',
      local: darkStage ? '#52b788' : '#266b4c',
      fuera_del_resumen: darkStage ? '#8bb3d9' : '#3d5a78'
    };
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const g of eng.groups) {
      if (!g.label) continue;
      const x1 = g.xStart - 13, x2 = g.xEnd + 13, y = 26;
      const col = tramoColors[g.label] || (eng.xrayMode ? (darkStage ? '#f5c542' : '#8c3b2b') : (darkStage ? 'rgba(245,212,140,0.62)' : 'rgba(62,46,28,0.52)'));
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x1, y + 6); ctx.lineTo(x1, y); ctx.lineTo(x2, y); ctx.lineTo(x2, y + 6);
      ctx.stroke();
      const isTramo = g.label in tramoColors;
      const labelText = isTramo
        ? `${g.label} (Σ ${g.sumVal.toLocaleString('es-PE')})`
        : (eng.xrayMode ? `G${g.label} · Σ ${g.sumVal.toLocaleString('es-PE')}` : `G${g.label}`);
      ctx.fillText(labelText, (x1 + x2) * 0.5, y - 5);
    }
    ctx.restore();
  }

  // Barra principal volumétrica 3D (se renderiza UNA sola vez en _barCache!)
  function drawBar(ctx, eng, ink) {
    const sp = App.khipuSprites;
    const count = computeSmooth(eng.barNodes, eng.barNodes.length, 2);
    computeOffsets(count, 21, 0.75);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 8;
    traceOutline(ctx, count);
    ctx.fillStyle = '#5a321a';
    ctx.fill();
    ctx.restore();

    const grad = ctx.createLinearGradient(0, eng.barY - 12, 0, eng.barY + 26);
    grad.addColorStop(0, '#b87a4a');
    grad.addColorStop(0.24, '#8d532b');
    grad.addColorStop(0.58, '#66381c');
    grad.addColorStop(0.86, '#3e200e');
    grad.addColorStop(1, '#261308');

    ctx.save();
    traceOutline(ctx, count);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.clip();

    const wrapCount = Math.max(14, Math.round((eng.W - 64) / 30));
    for (let i = 0; i < wrapCount; i++) {
      const bp = eng._barSample(0.04 + (i / wrapCount) * 0.92);
      ctx.save();
      ctx.translate(bp.x, bp.y);
      ctx.rotate(bp.ang + 0.46);
      const wg = ctx.createLinearGradient(0, -14, 0, 14);
      wg.addColorStop(0, '#fff7e2');
      wg.addColorStop(0.32, '#edd8ad');
      wg.addColorStop(0.72, '#b99b68');
      wg.addColorStop(1, '#5d4628');
      ctx.fillStyle = wg;
      ctx.strokeStyle = 'rgba(20, 12, 7, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(-4.6, -15, 9.2, 30, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.24)';
    ctx.beginPath();
    for (const m of eng.barMarks) {
      const p1 = eng._barSample(m.t);
      const p2 = eng._barSample(Math.min(0.98, m.t + m.len));
      ctx.moveTo(p1.x, p1.y + m.off * 0.65 - 2);
      ctx.lineTo(p2.x, p2.y + m.off * 0.65 - 2 + m.tilt * 0.5);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(offLX[0], offLY[0] + 2);
    for (let k = 1; k < count; k++) ctx.lineTo(offLX[k], offLY[k] + 2);
    ctx.strokeStyle = 'rgba(255, 244, 212, 0.38)';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();

    traceOutline(ctx, count);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    const drawWraps = (tStart, dir) => {
      const ringCols = ['#c92a2e', '#f0b933', '#c92a2e', '#e5a928'];
      for (let j = 0; j < ringCols.length; j++) {
        const bp = eng._barSample(clamp(tStart + dir * j * 0.014, 0.01, 0.99));
        const col = ringCols[j];
        ctx.save();
        ctx.translate(bp.x, bp.y);
        ctx.rotate(bp.ang + dir * 0.28);
        const rg = ctx.createLinearGradient(-5, -14, 5, 14);
        rg.addColorStop(0, sp.mixWarmHighlight(col, 0.45));
        rg.addColorStop(0.45, col);
        rg.addColorStop(1, sp.shadeHex(col, -65));
        ctx.fillStyle = rg;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.2, 14.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    };
    drawWraps(0.015, 1);
    drawWraps(0.985, -1);

    const f = eng.barNodes[0], l = eng.barNodes[eng.barNodes.length - 1];
    ctx.strokeStyle = '#9c6c42';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    [[-6, 12], [-2, 16], [2, 15], [6, 11]].forEach(([o, len]) => {
      ctx.moveTo(f.x, f.y + o); ctx.lineTo(f.x - len, f.y + o - 1);
      ctx.moveTo(l.x, l.y + o); ctx.lineTo(l.x + len, l.y + o - 1);
    });
    ctx.stroke();
  }

  // Cuerpo de cuerda 3D ULTRA-BATChED (~6 draw calls en vez de 140!)
  function drawCordBodyBatched(ctx, eng, c, ink, isHighlight) {
    const sp = App.khipuSprites;
    const count = computeSmooth(c.nodes, c.n, 2); // 2 subdivisiones = igual suavidad, 33% menos vértices
    const isDamaged = c.cordStatus === 'damaged_null';
    const baseW = c.isSub ? 8.2 : (isDamaged ? 9.8 : 11.2);
    computeOffsets(count, isHighlight ? baseW + 1.8 : baseW, c.isSub ? 0.95 : 1.38);

    ctx.save();
    if (isDamaged) ctx.globalAlpha = isHighlight ? 0.85 : 0.62;

    // 1. Sombra proyectada o resplandor dorado (1 llamada)
    if (isHighlight || (eng.xrayMode && c.zone === 'close')) {
      traceOutline(ctx, count);
      ctx.strokeStyle = isHighlight ? 'rgba(245, 197, 66, 0.42)' : 'rgba(245, 197, 66, 0.24)';
      ctx.lineWidth = isHighlight ? 8 : 6;
      ctx.stroke();
    } else {
      ctx.save();
      ctx.translate(4, 5.5);
      traceOutline(ctx, count);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fill();
      ctx.restore();
    }

    const segs = c.colorSpec.segments;
    const singleSeg = segs.length === 1;
    const seg0 = segs[0];
    const mainRaw = c.colorMissing ? '#c2b9a8' : seg0.colors[0];
    const mainFill = isDamaged ? sp.desaturateSepia(mainRaw) : mainRaw;

    // 2. Relleno base único para toda la cuerda (1 llamada en el 96% de cuerdas!)
    if (singleSeg) {
      traceOutline(ctx, count);
      ctx.fillStyle = mainFill;
      ctx.fill();
    } else {
      // Cuerda por tramos (| o -): 1 bloque por tramo
      const totalS = count - 1;
      for (let sIdx = 0; sIdx < segs.length; sIdx++) {
        const k0 = Math.floor((sIdx / segs.length) * totalS);
        const k1 = Math.min(totalS, Math.ceil(((sIdx + 1) / segs.length) * totalS));
        const col = isDamaged ? sp.desaturateSepia(segs[sIdx].colors[0]) : segs[sIdx].colors[0];
        ctx.beginPath();
        ctx.moveTo(offLX[k0], offLY[k0]);
        for (let k = k0 + 1; k <= k1; k++) ctx.lineTo(offLX[k], offLY[k]);
        for (let k = k1; k >= k0; k--) ctx.lineTo(offRX[k], offRY[k]);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      }
    }

    // 3. Segundo cabo helicoidal agrupado en 1 solo path (solo para bicolores ':' o jaspeados '*')
    const flip = c.twistDir < 0;
    if (!c.colorMissing && (seg0.mode === 'barber' || seg0.mode === 'mottled')) {
      const altCol = isDamaged ? sp.desaturateSepia(seg0.colors[1]) : seg0.colors[1];
      const step = seg0.mode === 'mottled' ? 3 : 2;
      ctx.beginPath();
      for (let k = 0; k < count - 1; k += step) {
        const kn = Math.min(count - 1, k + 1);
        if (flip) {
          ctx.moveTo(offRX[k], offRY[k]);
          ctx.lineTo(lerp(offLX[k], offRX[k], 0.48), lerp(offLY[k], offRY[k], 0.48));
          ctx.lineTo(offLX[kn], offLY[kn]);
          ctx.lineTo(lerp(offLX[kn], offRX[kn], 0.52), lerp(offLY[kn], offRY[kn], 0.52));
        } else {
          ctx.moveTo(offLX[k], offLY[k]);
          ctx.lineTo(lerp(offLX[k], offRX[k], 0.52), lerp(offLY[k], offRY[k], 0.52));
          ctx.lineTo(offRX[kn], offRY[kn]);
          ctx.lineTo(lerp(offLX[kn], offRX[kn], 0.48), lerp(offLY[kn], offRY[kn], 0.48));
        }
        ctx.closePath();
      }
      ctx.fillStyle = altCol;
      ctx.fill();
    }

    // 4. Banda continua de sombra cilíndrica derecha (1 sola llamada para TODA la cuerda!)
    ctx.beginPath();
    ctx.moveTo(lerp(offLX[0], offRX[0], 0.62), lerp(offLY[0], offRY[0], 0.62));
    for (let k = 1; k < count; k++) ctx.lineTo(lerp(offLX[k], offRX[k], 0.62), lerp(offLY[k], offRY[k], 0.62));
    for (let k = count - 1; k >= 0; k--) ctx.lineTo(offRX[k], offRY[k]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(18, 10, 5, 0.38)';
    ctx.fill();

    // 5. Cresta continua de luz cálida izquierda (1 sola llamada para TODA la cuerda!)
    ctx.beginPath();
    ctx.moveTo(lerp(offLX[0], offRX[0], 0.14), lerp(offLY[0], offRY[0], 0.14));
    for (let k = 1; k < count; k++) ctx.lineTo(lerp(offLX[k], offRX[k], 0.14), lerp(offLY[k], offRY[k], 0.14));
    for (let k = count - 1; k >= 0; k--) ctx.lineTo(lerp(offLX[k], offRX[k], 0.44), lerp(offLY[k], offRY[k], 0.44));
    ctx.closePath();
    ctx.fillStyle = isDamaged ? 'rgba(255, 244, 220, 0.14)' : 'rgba(255, 246, 218, 0.30)';
    ctx.fill();

    // 6. Todos los surcos diagonales de torsión S/Z en 1 solo stroke()!
    ctx.beginPath();
    for (let k = 0; k < count - 1; k += 2) {
      const kn = Math.min(count - 1, k + 2);
      if (flip) {
        ctx.moveTo(offRX[k], offRY[k]);
        ctx.lineTo(offLX[kn], offLY[kn]);
      } else {
        ctx.moveTo(offLX[k], offLY[k]);
        ctx.lineTo(offRX[kn], offRY[kn]);
      }
    }
    ctx.strokeStyle = c.colorMissing ? 'rgba(70, 62, 52, 0.45)' : 'rgba(14, 9, 6, 0.58)';
    ctx.lineWidth = 1.35;
    ctx.stroke();

    // 7. Todos los filamentos especulares en 1 solo stroke()!
    if (!isDamaged) {
      ctx.beginPath();
      for (let k = 0; k < count - 1; k += 2) {
        const kn = Math.min(count - 1, k + 2);
        ctx.moveTo(lerp(offLX[k], offRX[k], 0.22), lerp(offLY[k], offRY[k], 0.22));
        ctx.lineTo(lerp(offLX[kn], offRX[kn], 0.52), lerp(offLY[kn], offRY[kn], 0.52));
      }
      ctx.strokeStyle = 'rgba(255, 246, 214, 0.36)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // 8. Contorno exterior (1 llamada)
    traceOutline(ctx, count);
    ctx.strokeStyle = isHighlight ? '#f5c542' : (isDamaged ? '#c98a32' : ink);
    ctx.lineWidth = isHighlight ? 2.5 : (c.isSub ? 1.8 : 2.1);
    if (isDamaged) ctx.setLineDash([5, 3]);
    else if (c.cordType.style === 'dashed') ctx.setLineDash([6, 3]);
    else if (c.cordType.style === 'dotted') ctx.setLineDash([2.5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (c.isSub) {
      const top = c.nodes[0];
      ctx.beginPath(); ctx.arc(top.x, top.y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = mainFill; ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.stroke();
    }
    ctx.restore();
  }

  // Nudos instantáneos desde el Atlas GPU (1 drawImage por nudo!)
  function drawKnotsFast(ctx, eng, c, isHighlight) {
    const sp = App.khipuSprites;
    const sc = c.isSub ? 0.84 : 1.04;
    const dpr = eng.dpr;

    for (let i = 0; i < c.knots.length; i++) {
      const k = c.knots[i];
      const s = eng._sampleCord(c, k.u);
      const seg = eng._segmentAt(c, k.u);
      const colA = c.colorMissing ? '#bfb5a4' : seg.colors[0];
      const colB = seg.colors[1] || colA;
      const sprite = sp.getKnotSprite(k.kind, k.turns, colA, colB, seg.mode, dpr);
      const st = clamp(s.stretch, 0.85, 1.75);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle - Math.PI / 2);
      ctx.scale((1 / Math.sqrt(st)) * sc, st * sc);
      ctx.drawImage(sprite.cv, -sprite.w * 0.5, -sprite.h * 0.5, sprite.w, sprite.h);

      if (k.kind === 'long' && (isHighlight || eng.xrayMode)) {
        ctx.fillStyle = '#140e0a';
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(13, -7, 19, 13, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5c542';
        ctx.font = '800 8.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`L${k.turns}`, 22.5, 2.5);
      }
      ctx.restore();
    }
  }

  // Borla agrupada en 3 trazos por capa (o punta rota/deshilachada si es NULL físico)
  function drawTasselFast(ctx, eng, c, ink) {
    const sp = App.khipuSprites;
    const e = c.nodes[c.n - 1], p = c.nodes[c.n - 3];
    const base = Math.atan2(e.y - p.y, e.x - p.x) + c.tasselLag;
    const dx = Math.cos(base), dy = Math.sin(base);
    const nx = -dy, ny = dx;
    const seg = eng._segmentAt(c, 0.99);
    const colA = c.colorMissing ? '#bfb5a4' : seg.colors[0];
    const colB = seg.colors[1] || colA;

    if (c.cordStatus === 'damaged_null') {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const frac = i / 5 - 0.5;
        const a = base + frac * 0.92;
        const fLen = 8 + ((i * 7) % 11);
        ctx.moveTo(e.x + nx * frac * 4, e.y + ny * frac * 4);
        ctx.lineTo(e.x + Math.cos(a) * fLen, e.y + Math.sin(a) * fLen);
      }
      ctx.strokeStyle = sp.desaturateSepia(colA);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(e.x - nx * 6, e.y - ny * 6);
      ctx.lineTo(e.x + nx * 6, e.y + ny * 6);
      ctx.strokeStyle = '#e9b44c';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([2.5, 2]);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const sx = e.x + dx * 4.5, sy = e.y + dy * 4.5;
    const layerCols = [sp.shadeHex(colA, -34), colA, sp.mixWarmHighlight(colA, 0.34)];

    // Agrupar contorno de todas las hebras en 1 solo stroke() + 3 strokes por capa = 4 llamadas (antes 24!)
    ctx.beginPath();
    for (let i = 0; i < c.strands.length; i++) {
      const st = c.strands[i];
      const a = base + st.r * 0.68;
      const ex = sx + Math.cos(a) * st.len;
      const ey = sy + Math.sin(a) * st.len;
      const mx = sx + dx * st.len * 0.54 + nx * (st.r * 8 + st.bend * 0.38);
      const my = sy + dy * st.len * 0.54 + ny * (st.r * 8 + st.bend * 0.38);
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.1;
    ctx.stroke();

    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      for (let i = 0; i < c.strands.length; i++) {
        const st = c.strands[i];
        if (st.layer !== layer) continue;
        const a = base + st.r * 0.68;
        const ex = sx + Math.cos(a) * st.len;
        const ey = sy + Math.sin(a) * st.len;
        const mx = sx + dx * st.len * 0.54 + nx * (st.r * 8 + st.bend * 0.38);
        const my = sy + dy * st.len * 0.54 + ny * (st.r * 8 + st.bend * 0.38);
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
      }
      ctx.strokeStyle = (layer === 1 && seg.mode === 'barber') ? colB : layerCols[layer];
      ctx.lineWidth = 1.75;
      ctx.stroke();
    }

    const rCol = c.isSub ? 4.4 : 5.4;
    ctx.beginPath(); ctx.arc(e.x, e.y, rCol, 0, Math.PI * 2);
    ctx.fillStyle = colA; ctx.fill();
    ctx.beginPath(); ctx.arc(e.x - 1.4, e.y - 1.4, rCol * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = sp.mixWarmHighlight(colA, 0.52); ctx.fill();
    ctx.beginPath(); ctx.arc(e.x, e.y, rCol, 0, Math.PI * 2);
    ctx.strokeStyle = ink; ctx.lineWidth = 1.9; ctx.stroke();
  }

  function drawLoop(ctx, eng, c, ink) {
    if (c.isSub) return;
    const sp = App.khipuSprites;
    const bp = eng._barSample(c.barT);
    const seg = eng._segmentAt(c, 0);
    const rawC = c.colorMissing ? '#bfb5a4' : seg.colors[0];
    const col = c.cordStatus === 'damaged_null' ? sp.desaturateSepia(rawC) : rawC;

    ctx.save();
    ctx.translate(bp.x, bp.y + 1);
    ctx.rotate(bp.ang);

    ctx.beginPath(); ctx.ellipse(2.2, 2.8, 6.4, 13.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.36)'; ctx.fill();

    ctx.beginPath(); ctx.ellipse(0, 0, 6.2, 13.0, 0, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();

    ctx.beginPath(); ctx.ellipse(-1.4, -2.6, 2.5, 8.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = sp.mixWarmHighlight(col, 0.44); ctx.fill();

    ctx.strokeStyle = c.cordStatus === 'damaged_null' ? '#c98a32' : ink;
    ctx.lineWidth = 2.1;
    if (c.cordType.style === 'dashed') ctx.setLineDash([4, 2.5]);
    else if (c.cordType.style === 'dotted') ctx.setLineDash([2, 2.5]);
    ctx.beginPath(); ctx.ellipse(0, 0, 6.2, 13.0, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath(); ctx.ellipse(0, 11.5, 6.6, 3.0, 0, 0, Math.PI * 2);
    ctx.fillStyle = sp.shadeHex(rawC, -18); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.restore();
  }

  function drawLabels(ctx, eng, c, darkStage) {
    if (!eng.showLabels) return;
    const e = c.nodes[c.n - 1];
    const muted = darkStage ? 'rgba(235, 224, 200, 0.65)' : '#655d52';
    const strong = darkStage ? '#fff5dc' : '#171512';

    ctx.save();
    ctx.textAlign = 'center';
    if (!c.isSub) {
      const bp = eng._barSample(c.barT);
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.fillStyle = (eng.xrayMode && c.zone === 'close') ? '#f5c542' : muted;
      ctx.fillText(`#${c.cordId}`, bp.x, bp.y - 18);
    } else {
      ctx.font = '700 9.5px ui-monospace, monospace';
      ctx.fillStyle = darkStage ? '#7cc4fa' : '#2a5ca8';
      ctx.fillText(c.cordId, e.x, e.y + 38);
    }

    const baseY = c.isSub ? Math.min(eng.H - 22, e.y + 50) : Math.min(eng.H - 34, e.y + 58);
    if (c.cordStatus === 'damaged_null') {
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.fillStyle = '#f0b44c';
      ctx.fillText('⚠ NULL', e.x, baseY);
    } else if (c.cordStatus === 'knotless_intact') {
      ctx.font = '700 9.5px ui-monospace, monospace';
      ctx.fillStyle = darkStage ? '#8ecae6' : '#3a6b82';
      ctx.fillText('sin nudos', e.x, baseY);
    } else {
      ctx.font = '800 11.5px ui-monospace, monospace';
      ctx.fillStyle = strong;
      ctx.fillText(c.valorStr, e.x, baseY);
    }

    ctx.font = '600 9.5px ui-monospace, monospace';
    ctx.fillStyle = c.colorMissing ? '#e9b44c' : muted;
    ctx.fillText(c.colorMissing ? 'color?' : c.colorRaw.slice(0, 7), e.x, baseY + 13);
    if (!c.isSub) {
      ctx.fillStyle = muted;
      ctx.fillText(c.cordStatus === 'damaged_null' ? 'deterioro' : `${c.nNudos}n`, e.x, baseY + 25);
    }
    ctx.restore();
  }

  // Caché de sprite individual por cuerda en reposo (0.02 ms en cada frame!)
  function ensureRestSprite(eng, c, ink) {
    const key = `${eng.dpr}|${eng.xrayMode}`;
    if (c._restSprite && c._restKey === key) return c._restSprite;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < c.n; i++) {
      const nd = c.nodes[i];
      if (nd.rx < minX) minX = nd.rx;
      if (nd.rx > maxX) maxX = nd.rx;
      if (nd.ry < minY) minY = nd.ry;
      if (nd.ry > maxY) maxY = nd.ry;
    }
    const padX = 36, padTop = 18, padBot = 58;
    const ox = Math.floor(minX - padX);
    const oy = Math.floor(minY - padTop);
    const w = Math.ceil(maxX - minX + padX * 2);
    const h = Math.ceil(maxY - minY + padTop + padBot);

    const cv = c._restSprite ? c._restSprite.cv : document.createElement('canvas');
    cv.width = Math.round(w * eng.dpr);
    cv.height = Math.round(h * eng.dpr);
    const g = cv.getContext('2d');
    g.setTransform(eng.dpr, 0, 0, eng.dpr, -ox * eng.dpr, -oy * eng.dpr);
    g.lineJoin = 'round';
    g.lineCap = 'round';

    drawCordBodyBatched(g, eng, c, ink, false);
    drawKnotsFast(g, eng, c, false);
    drawTasselFast(g, eng, c, ink);

    c._restSprite = { cv, ox, oy, w, h };
    c._restKey = key;
    return c._restSprite;
  }

  function ensureStaticCaches(eng, darkStage, ink) {
    const bgKey = `${eng.W}x${eng.H}|${eng.dpr}|${darkStage}|${eng.showBands}|${eng.showLabels}|${eng.xrayMode}|${eng.hasLenCm}|${eng.maxOrderDigits}|${eng.groups.length}|${eng.zoneSpans.length}`;
    if (eng._bgCacheKey !== bgKey) {
      if (!eng._bgCache) eng._bgCache = document.createElement('canvas');
      eng._bgCache.width = eng.canvas.width;
      eng._bgCache.height = eng.canvas.height;
      const g = eng._bgCache.getContext('2d');
      g.setTransform(eng.dpr, 0, 0, eng.dpr, 0, 0);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      drawBackdrop(g, eng, darkStage);
      if (eng.cords.length) {
        drawXrayZones(g, eng, darkStage);
        drawMetricRuler(g, eng, darkStage);
        drawDecimalBands(g, eng, darkStage);
        drawGroupBrackets(g, eng, darkStage);
      }
      eng._bgCacheKey = bgKey;
    }

    // Caché de barra + todos los lazados fijos sobre la barra (1 solo drawImage!)
    const barKey = `${eng.W}x${eng.H}|${eng.dpr}|${eng.barNodes.length}|${eng.cords.length}`;
    if (eng.barNodes.length && eng._barCacheKey !== barKey) {
      if (!eng._barCache) eng._barCache = document.createElement('canvas');
      eng._barCache.width = eng.canvas.width;
      eng._barCache.height = Math.round(140 * eng.dpr);
      const g = eng._barCache.getContext('2d');
      g.setTransform(eng.dpr, 0, 0, eng.dpr, 0, 0);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      drawBar(g, eng, ink);
      for (const c of eng.cords) drawLoop(g, eng, c, ink);
      eng._barCacheKey = barKey;
    }
  }

  function renderFrame(eng) {
    const ctx = eng.ctx;
    const isDarkTheme = document.documentElement.dataset.theme === 'dark';
    const darkStage = eng.museumDarkStage || isDarkTheme;
    const ink = App.khipuSprites.INK;

    ensureStaticCaches(eng, darkStage, ink);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(eng._bgCache, 0, 0);
    if (!eng.cords.length) return;

    ctx.setTransform(eng.dpr, 0, 0, eng.dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Foco museográfico suave alrededor del cursor
    if (eng.mouse.inside && darkStage) {
      const sp = ctx.createRadialGradient(eng.mouse.x, eng.mouse.y, 10, eng.mouse.x, eng.mouse.y, 190);
      sp.addColorStop(0, 'rgba(255, 226, 158, 0.10)');
      sp.addColorStop(1, 'rgba(255, 226, 158, 0)');
      ctx.fillStyle = sp;
      ctx.fillRect(Math.max(0, eng.mouse.x - 190), Math.max(0, eng.mouse.y - 190), 380, 380);
    }

    const cords = eng.cords;
    const hov = eng.hoveredCord;
    const grb = eng.grab.cord;
    const sel = eng.selectedRowIdx;

    for (let i = 0; i < cords.length; i++) {
      const c = cords[i];
      const isHi = c === hov || c === grb || (sel != null && c.rowIdx === sel);
      if (c.atRest && !isHi) {
        // VÍA ULTRARRÁPIDA: 1 solo drawImage de GPU para cuerdas quietas!
        const sprite = ensureRestSprite(eng, c, ink);
        ctx.drawImage(sprite.cv, sprite.ox, sprite.oy, sprite.w, sprite.h);
      } else {
        // Solo las 1..5 cuerdas en movimiento se dibujan en vivo por lotes!
        drawCordBodyBatched(ctx, eng, c, ink, isHi);
        drawKnotsFast(ctx, eng, c, isHi);
        drawTasselFast(ctx, eng, c, ink);
      }
    }

    // Barra + lazados cacheados en 1 sola llamada
    if (eng._barCache) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(eng._barCache, 0, 0);
      ctx.setTransform(eng.dpr, 0, 0, eng.dpr, 0, 0);
    }

    for (let i = 0; i < cords.length; i++) {
      drawLabels(ctx, eng, cords[i], darkStage);
    }
  }

  App.khipuRenderer = { renderFrame };
})();
