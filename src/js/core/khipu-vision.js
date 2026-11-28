// Motor de Visión Computacional KHIPUMATCH (100% cliente, sin dependencias externas):
// 1. Valida estructuralmente si una imagen (PNG/JPG/WEBP/GIF/BMP/SVG/AVIF...) contiene un Khipu
//    (cuerda principal superior + cuerdas colgantes paralelas verticales + abultamientos de nudos).
// 2. Extrae cuerdas, subgrupos físicos por espaciado, colores Ascher (catálogo OKR),
//    nudos por banda decimal (100s/10s/1s) y aplica la metodología de investigación Huánuco (45/45/10).
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Mapea un color RGB promedio muestreado de una cuerda al código Ascher más cercano de App.colors.PALETTE
  function matchAscherColor(r, g, b) {
    const pal = App.colors ? App.colors.PALETTE : {};
    let bestCode = 'MB', bestName = 'Marrón medio', bestHex = '#945b32', bestD = Infinity;
    for (const [code, info] of Object.entries(pal)) {
      if (!info.hex || info.hex.length !== 7) continue;
      const [pr, pg, pb] = hexToRgb(info.hex);
      // Distancia perceptual ponderada (redmean)
      const rm = (r + pr) * 0.5;
      const dr = r - pr, dg = g - pg, db = b - pb;
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bestD) {
        bestD = d;
        bestCode = code;
        bestName = info.name;
        bestHex = info.hex;
      }
    }
    return { code: bestCode, name: bestName, hex: bestHex };
  }

  function smooth1D(arr, radius) {
    const n = arr.length;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      const a = Math.max(0, i - radius), b = Math.min(n - 1, i + radius);
      for (let j = a; j <= b; j++) { s += arr[j]; c++; }
      out[i] = c > 0 ? s / c : 0;
    }
    return out;
  }

  function median(arr) {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) * 0.5;
  }

  /**
   * Analiza un HTMLImageElement o HTMLCanvasElement:
   * - Paso 1: Valida si realmente contiene un Khipu (rechaza fotos/objetos ajenos).
   * - Paso 2: Si es válido, extrae cuerdas, grupos, colores Ascher, nudos decimales, valores y reporte.
   */
  function analyzeImageElement(imgEl) {
    const natW = imgEl.naturalWidth || imgEl.width;
    const natH = imgEl.naturalHeight || imgEl.height;
    if (!natW || !natH) throw new Error('No se pudieron leer las dimensiones de la imagen.');

    // Normalizar resolución de análisis (rápido < 120ms y alta precisión)
    const maxDim = 560;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const W = Math.max(80, Math.round(natW * scale));
    const H = Math.max(80, Math.round(natH * scale));

    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, W, H);
    const imgData = ctx.getImageData(0, 0, W, H);
    const px = imgData.data;

    // 1. Detectar si usa transparencia o color de fondo en bordes
    let alphaZeroBorder = 0, borderTotal = 0;
    let bgR = 0, bgG = 0, bgB = 0, bgSamples = 0;
    const sampleBorder = (x, y) => {
      const o = (y * W + x) * 4;
      borderTotal++;
      if (px[o + 3] < 40) { alphaZeroBorder++; return; }
      bgR += px[o]; bgG += px[o + 1]; bgB += px[o + 2]; bgSamples++;
    };
    for (let x = 0; x < W; x += 2) { sampleBorder(x, 1); sampleBorder(x, H - 2); }
    for (let y = 0; y < H; y += 2) { sampleBorder(1, y); sampleBorder(W - 2, y); }
    const hasAlphaBg = (alphaZeroBorder / Math.max(1, borderTotal)) > 0.35;
    if (bgSamples > 0) { bgR /= bgSamples; bgG /= bgSamples; bgB /= bgSamples; }

    // 2. Construir máscara de primer plano (fg) + luminancia (lum)
    const fg = new Uint8Array(W * H);
    const lum = new Float32Array(W * H);
    let fgTotal = 0;

    // Calcular varianza del fondo en bordes para umbral adaptativo
    let bgSpread = 0;
    if (!hasAlphaBg && bgSamples > 0) {
      let s = 0, c = 0;
      const checkB = (x, y) => {
        const o = (y * W + x) * 4;
        if (px[o + 3] < 40) return;
        s += Math.hypot(px[o] - bgR, px[o + 1] - bgG, px[o + 2] - bgB);
        c++;
      };
      for (let x = 0; x < W; x += 4) { checkB(x, 2); checkB(x, H - 3); }
      for (let y = 0; y < H; y += 4) { checkB(2, y); checkB(W - 3, y); }
      bgSpread = c > 0 ? s / c : 12;
    }
    const fgThresh = clamp(bgSpread * 2.2 + 24, 28, 72);

    for (let i = 0; i < W * H; i++) {
      const o = i * 4;
      const r = px[o], g = px[o + 1], b = px[o + 2], a = px[o + 3];
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      let isFg = false;
      if (hasAlphaBg) {
        isFg = a > 95;
      } else {
        const d = Math.hypot(r - bgR, g - bgG, b - bgB);
        isFg = a > 95 && d > fgThresh;
      }
      if (isFg) { fg[i] = 1; fgTotal++; }
    }

    const fgRatio = fgTotal / (W * H);

    // 3. Buscar Cuerda Principal Horizontal en el tercio superior (y ∈ [2%..36%])
    const rowDensity = new Float32Array(H);
    const rowSpan = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      let cnt = 0, minX = W, maxX = -1;
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        if (fg[rowOff + x]) {
          cnt++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      rowDensity[y] = cnt / W;
      rowSpan[y] = maxX > minX ? (maxX - minX) / W : 0;
    }

    const ySearchStart = Math.floor(H * 0.02);
    const ySearchEnd = Math.floor(H * 0.36);
    let bestBarY = Math.floor(H * 0.12);
    let bestBarScore = 0;
    for (let y = ySearchStart; y <= ySearchEnd; y++) {
      // Una barra principal tiene alta densidad horizontal continua Y gran cobertura de izquierda a derecha
      const sc = rowDensity[y] * 0.65 + rowSpan[y] * 0.35;
      if (sc > bestBarScore) { bestBarScore = sc; bestBarY = y; }
    }

    // Estimar grosor de la barra principal para iniciar las cuerdas justo debajo
    let barBottomY = bestBarY;
    const barPeakDens = rowDensity[bestBarY];
    while (barBottomY < Math.floor(H * 0.44) && rowDensity[barBottomY] > barPeakDens * 0.52) {
      barBottomY++;
    }
    const bodyTopY = Math.min(Math.floor(H * 0.46), barBottomY + Math.max(4, Math.round(H * 0.02)));
    const bodyBotY = Math.floor(H * 0.94);
    const bodyH = Math.max(20, bodyBotY - bodyTopY);

    // 4. Proyección vertical de cuerdas colgantes + anisotropía de bordes Sobel (|Gx| vs |Gy|)
    const colProj = new Float32Array(W);
    let sumGx = 0, sumGy = 0;
    for (let y = bodyTopY; y < bodyBotY; y++) {
      const ro = y * W;
      for (let x = 1; x < W - 1; x++) {
        if (!fg[ro + x]) continue;
        colProj[x] += 1 / bodyH;
        if (y > bodyTopY && y < bodyBotY - 1) {
          const gx = Math.abs(lum[ro + x + 1] - lum[ro + x - 1]);
          const gy = Math.abs(lum[ro + W + x] - lum[ro - W + x]);
          sumGx += gx;
          sumGy += gy;
        }
      }
    }

    // Anisotropía vertical: en cuerdas colgantes verticales, los bordes verticales (|Gx|) predominan
    const verticalAnisotropy = (sumGx + sumGy) > 0 ? sumGx / (sumGx + sumGy) : 0;

    // Suavizar proyección vertical y detectar picos (cuerdas individuales separadas por valles de fondo!)
    const smoothCol = smooth1D(colProj, Math.max(2, Math.round(W * 0.008)));
    let maxCol = 0;
    for (let x = 0; x < W; x++) if (smoothCol[x] > maxCol) maxCol = smoothCol[x];

    const peakThresh = Math.max(0.18, maxCol * 0.28);
    const minPeakDist = Math.max(10, Math.round(W * 0.026));
    const rawPeaks = [];
    for (let x = 3; x < W - 3; x++) {
      const v = smoothCol[x];
      if (v < peakThresh) continue;
      if (v >= smoothCol[x - 1] && v >= smoothCol[x + 1] && v >= smoothCol[x - 2] && v >= smoothCol[x + 2]) {
        // Verificar prominencia respecto a los valles cercanos (separa cuerdas reales de bloques macizos)
        let leftMin = v, rightMin = v;
        const win = Math.min(28, Math.round(W * 0.06));
        for (let lx = Math.max(0, x - win); lx < x; lx++) if (smoothCol[lx] < leftMin) leftMin = smoothCol[lx];
        for (let rx = x + 1; rx <= Math.min(W - 1, x + win); rx++) if (smoothCol[rx] < rightMin) rightMin = smoothCol[rx];
        const prom = v - Math.max(leftMin, rightMin);
        if (prom >= Math.max(0.10, v * 0.26)) {
          if (!rawPeaks.length || (x - rawPeaks[rawPeaks.length - 1].x) >= minPeakDist) {
            rawPeaks.push({ x, h: v, prom });
          } else if (v > rawPeaks[rawPeaks.length - 1].h) {
            rawPeaks[rawPeaks.length - 1] = { x, h: v, prom };
          }
        }
      }
    }

    // 5. Trazar cada cuerda candidata: seguir su centroide X fila por fila, medir ancho (nudos) y color Ascher
    const detectedCords = [];
    const halfTrackWin = rawPeaks.length >= 2
      ? Math.max(8, Math.min(26, Math.round((W / rawPeaks.length) * 0.42)))
      : 18;

    for (let ci = 0; ci < rawPeaks.length; ci++) {
      let cx = rawPeaks[ci].x;
      const widths = [];
      const centers = [];
      const ys = [];
      let yStart = -1, yEnd = -1;
      const rVals = [], gVals = [], bVals = [];

      for (let y = bodyTopY; y < bodyBotY; y++) {
        const ro = y * W;
        const x0 = Math.max(0, Math.round(cx - halfTrackWin));
        const x1 = Math.min(W - 1, Math.round(cx + halfTrackWin));
        // Buscar segmento conectado más cercano a cx
        let bestL = -1, bestR = -1, bestDist = Infinity;
        let x = x0;
        while (x <= x1) {
          if (fg[ro + x]) {
            const s = x;
            while (x <= x1 && fg[ro + x]) x++;
            const e = x - 1;
            const mid = (s + e) * 0.5;
            const d = Math.abs(mid - cx);
            if (d < bestDist && (e - s + 1) >= 2) {
              bestDist = d; bestL = s; bestR = e;
            }
          } else x++;
        }
        if (bestL >= 0 && bestDist <= halfTrackWin * 0.72) {
          const w = bestR - bestL + 1;
          const mid = (bestL + bestR) * 0.5;
          // Suavizar seguimiento de centroide
          cx = cx * 0.75 + mid * 0.25;
          if (yStart < 0) yStart = y;
          yEnd = y;
          widths.push(w);
          centers.push(mid);
          ys.push(y);

          // Muestrear píxeles internos (evitando contorno negro exterior) para color Ascher real
          const pad = Math.max(1, Math.floor(w * 0.22));
          for (let sx = bestL + pad; sx <= bestR - pad; sx++) {
            const o = (ro + sx) * 4;
            const r = px[o], g = px[o + 1], b = px[o + 2];
            // Ignorar tinta negra pura de contorno (< 38 luminancia) salvo que toda la cuerda sea negra
            if (0.299 * r + 0.587 * g + 0.114 * b > 38) {
              rVals.push(r); gVals.push(g); bVals.push(b);
            }
          }
        }
      }

      const cordLen = yEnd - yStart;
      const coverage = ys.length / Math.max(1, cordLen);
      // Descartar falsos picos demasiado cortos o discontinuos
      if (cordLen < bodyH * 0.28 || coverage < 0.55) continue;

      const baseW = Math.max(3, median(widths));
      // Detectar abultamientos de nudos (excluyendo el 14% inferior donde va la borla abierta!)
      const smW = smooth1D(Float32Array.from(widths), 3);
      const maxKnotIdx = Math.floor(ys.length * 0.85);
      const knotBulges = [];
      let inBulge = false, bStart = 0, bPeak = 0;

      for (let i = 2; i < maxKnotIdx; i++) {
        const ratio = smW[i] / baseW;
        if (!inBulge && ratio > 1.36) {
          inBulge = true; bStart = i; bPeak = smW[i];
        } else if (inBulge) {
          if (smW[i] > bPeak) bPeak = smW[i];
          if (ratio < 1.24 || i === maxKnotIdx - 1) {
            const bEnd = i;
            const bH = ys[bEnd] - ys[bStart];
            if (bH >= Math.max(6, baseW * 0.8)) {
              const midI = Math.floor((bStart + bEnd) / 2);
              const uPos = (ys[midI] - yStart) / Math.max(1, cordLen);
              knotBulges.push({
                yTop: ys[bStart],
                yBot: ys[bEnd],
                yMid: ys[midI],
                xMid: centers[midI],
                height: bH,
                peakW: bPeak,
                aspect: bH / Math.max(1, baseW),
                u: uPos
              });
            }
            inBulge = false;
          }
        }
      }

      // Interpretar nudos por banda decimal (100s arriba, 10s centro, 1s abajo)
      let hundreds = 0, tens = 0, units = 0;
      const knotsDecoded = [];
      for (const kb of knotBulges) {
        if (kb.u < 0.36) {
          // Banda de centenas (nudos simples S apilados)
          const estCount = clamp(Math.round(kb.height / Math.max(8, baseW * 1.35)), 1, 9);
          hundreds = Math.min(9, hundreds + estCount);
          knotsDecoded.push({ ...kb, band: '100s', kind: 'S', count: estCount, val: estCount * 100 });
        } else if (kb.u < 0.66) {
          // Banda de decenas (simples S o largo intermedio)
          const estCount = clamp(Math.round(kb.height / Math.max(8, baseW * 1.25)), 1, 9);
          tens = Math.min(9, tens + estCount);
          knotsDecoded.push({ ...kb, band: '10s', kind: estCount >= 2 ? `S×${estCount}` : 'S', count: estCount, val: estCount * 10 });
        } else {
          // Banda de unidades (nudo en ocho E=1 o espiral largo L2..L9)
          const turns = kb.aspect > 2.2
            ? clamp(Math.round(kb.height / Math.max(6.5, baseW * 0.85)), 2, 9)
            : 1;
          units = Math.min(9, units + turns);
          knotsDecoded.push({ ...kb, band: '1s', kind: turns === 1 ? 'E' : `L${turns}`, count: turns, val: turns });
        }
      }
      const estimatedVal = hundreds * 100 + tens * 10 + units;

      // Color Ascher dominante + detección de cuerda bicolor (alta dispersión cromática interna)
      const meanR = rVals.length ? rVals.reduce((a, b) => a + b, 0) / rVals.length : 140;
      const meanG = gVals.length ? gVals.reduce((a, b) => a + b, 0) / gVals.length : 120;
      const meanB = bVals.length ? bVals.reduce((a, b) => a + b, 0) / bVals.length : 95;
      const ascherMain = matchAscherColor(meanR, meanG, meanB);

      let colorRaw = ascherMain.code;
      let colorDesc = ascherMain.name;
      if (rVals.length > 30) {
        // Verificar si hay 2 tonos distintos claros (posible bicolor ':')
        let spread = 0;
        for (let k = 0; k < rVals.length; k += 2) {
          spread += Math.hypot(rVals[k] - meanR, gVals[k] - meanG, bVals[k] - meanB);
        }
        const avgSpread = spread / (rVals.length / 2);
        if (avgSpread > 52) {
          // Separar mitad más clara y más oscura
          const darks = [], lights = [];
          for (let k = 0; k < rVals.length; k++) {
            const lm = 0.3 * rVals[k] + 0.59 * gVals[k] + 0.11 * bVals[k];
            const lmMean = 0.3 * meanR + 0.59 * meanG + 0.11 * meanB;
            if (lm < lmMean - 18) darks.push([rVals[k], gVals[k], bVals[k]]);
            else if (lm > lmMean + 18) lights.push([rVals[k], gVals[k], bVals[k]]);
          }
          if (darks.length > 12 && lights.length > 12) {
            const avg = arr => [
              arr.reduce((s, p) => s + p[0], 0) / arr.length,
              arr.reduce((s, p) => s + p[1], 0) / arr.length,
              arr.reduce((s, p) => s + p[2], 0) / arr.length
            ];
            const c1 = matchAscherColor(...avg(lights));
            const c2 = matchAscherColor(...avg(darks));
            if (c1.code !== c2.code) {
              colorRaw = `${c1.code}:${c2.code}`;
              colorDesc = `Bicolor (${c1.name} + ${c2.name})`;
            }
          }
        }
      }

      detectedCords.push({
        cordId: String(detectedCords.length + 1),
        xTop: rawPeaks[ci].x,
        xMid: median(centers),
        yStart,
        yEnd,
        baseW,
        lengthRatio: cordLen / bodyH,
        knots: knotsDecoded,
        nKnots: knotsDecoded.reduce((s, k) => s + k.count, 0),
        estimatedVal,
        colorRaw,
        colorDesc,
        colorHex: ascherMain.hex
      });
    }

    // 6. Detectar subgrupos físicos a partir de los espacios horizontales entre cuerdas contiguas
    const gaps = [];
    for (let i = 1; i < detectedCords.length; i++) {
      gaps.push(detectedCords[i].xTop - detectedCords[i - 1].xTop);
    }
    const medGap = gaps.length ? median(gaps) : 0;
    let curGroup = 1;
    detectedCords.forEach((c, idx) => {
      if (idx > 0 && medGap > 0 && (c.xTop - detectedCords[idx - 1].xTop) > medGap * 1.42) {
        curGroup++;
      }
      c.group = curGroup;
    });

    // 7. VALIDACIÓN ESTRUCTURAL: ¿La imagen contiene realmente un Khipu?
    const nCords = detectedCords.length;
    const totalKnotsDetected = detectedCords.reduce((s, c) => s + c.knots.length, 0);
    const avgLenRatio = nCords ? detectedCords.reduce((s, c) => s + c.lengthRatio, 0) / nCords : 0;

    // Criterios auditables (cada uno 0..1)
    const cBar = clamp((rowSpan[bestBarY] - 0.30) / 0.45, 0, 1) * (rowDensity[bestBarY] > 0.14 ? 1 : 0.4);
    const cCords = nCords >= 3 ? clamp((nCords - 2) / 5, 0.35, 1) : 0;
    const cVert = clamp((verticalAnisotropy - 0.46) / 0.22, 0, 1);
    const cKnots = totalKnotsDetected >= 2 ? clamp(totalKnotsDetected / Math.max(3, nCords * 0.8), 0.35, 1) : 0;
    const cClean = (fgRatio > 0.04 && fgRatio < 0.72) ? 1 : 0.25; // Rechaza fotos llenas de fondo complejo o vacías

    const confidence = Math.round(100 * (0.24 * cBar + 0.32 * cCords + 0.16 * cVert + 0.18 * cKnots + 0.10 * cClean));
    const isKhipu = nCords >= 3 && cBar >= 0.35 && cClean >= 0.5 && confidence >= 52;

    const checks = [
      { label: 'Cuerda principal superior (barra horizontal)', ok: cBar >= 0.35, val: `${Math.round(rowSpan[bestBarY] * 100)}% ancho` },
      { label: 'Cuerdas colgantes paralelas detectadas (≥ 3)', ok: nCords >= 3, val: `${nCords} cuerdas` },
      { label: 'Orientación vertical de fibras colgantes', ok: cVert >= 0.35, val: `${Math.round(verticalAnisotropy * 100)}% vertical` },
      { label: 'Abultamientos de nudos en cuerdas', ok: totalKnotsDetected >= 2, val: `${totalKnotsDetected} nodos` },
      { label: 'Separación figura / fondo legible', ok: cClean >= 0.5, val: `${Math.round(fgRatio * 100)}% área` }
    ];

    // 8. Métricas de nuestra investigación (Huánuco 45% / 45% / 10%) sobre el khipu escaneado
    const totalSum = detectedCords.reduce((s, c) => s + c.estimatedVal, 0);
    const nGroups = detectedCords.length ? detectedCords[detectedCords.length - 1].group : 0;
    const kClose = Math.max(1, Math.min(2, Math.round(nCords * 0.12)));
    const closeSum = detectedCords.slice(-kClose).reduce((s, c) => s + c.estimatedVal, 0);
    const bodyCords = detectedCords.slice(0, Math.max(0, nCords - kClose));
    const bodySum = totalSum - closeSum;
    const halfBody = Math.floor(bodyCords.length / 2);
    const openSum = bodyCords.slice(0, halfBody).reduce((s, c) => s + c.estimatedVal, 0);

    const pCierre = totalSum > 0 ? (closeSum / totalSum) * 100 : 0;
    const pEst = bodySum > 0 ? (openSum / bodySum) * 100 : 0;

    let colorChanges = 0;
    for (let i = 1; i < nCords; i++) {
      if (detectedCords[i].colorRaw !== detectedCords[i - 1].colorRaw) colorChanges++;
    }
    const rAlt = nCords > 1 ? colorChanges / (nCords - 1) : 0;
    const uniqColors = [...new Set(detectedCords.map(c => c.colorRaw))];
    const hasBicolor = detectedCords.some(c => c.colorRaw.includes(':'));

    // Puntaje de afinidad con el Modelo Huánuco (QU10001) usando las fórmulas oficiales 45/45/10
    const sBip = Math.max(0, 1 - Math.abs(pEst - 51.55) / 51.55) * 100;
    const sCie = Math.max(0, 1 - Math.abs(pCierre - 25.77) / 25.77) * 100;
    const sNum = 0.45 * ((sBip + sCie) / 2);
    const sGrp = Math.max(0, 1 - Math.abs(nGroups - 6) / 6) * 100;
    const sPos = 0.45 * sGrp;
    const sCol = 0.10 * Math.max(0, 1 - Math.abs(rAlt - 16 / 27) / (16 / 27)) * 100;
    const huanucoScore = +(sNum + sPos + sCol).toFixed(1);

    // Agrupar resumen por subgrupo
    const groupsSummary = [];
    for (let g = 1; g <= nGroups; g++) {
      const members = detectedCords.filter(c => c.group === g);
      const sum = members.reduce((s, c) => s + c.estimatedVal, 0);
      groupsSummary.push({
        group: g,
        count: members.length,
        sum,
        pct: totalSum > 0 ? +((sum / totalSum) * 100).toFixed(1) : 0,
        colors: [...new Set(members.map(c => c.colorRaw))]
      });
    }

    return {
      isKhipu,
      confidence,
      checks,
      width: W,
      height: H,
      natW,
      natH,
      barY: bestBarY,
      bodyTopY,
      bodyBotY,
      cords: detectedCords,
      nCords,
      nGroups,
      totalKnots: totalKnotsDetected,
      totalSum,
      pEst: +pEst.toFixed(1),
      pCierre: +pCierre.toFixed(1),
      rAlt: +rAlt.toFixed(3),
      uniqColors,
      hasBicolor,
      huanucoScore,
      groupsSummary,
      avgLenRatio: +avgLenRatio.toFixed(2)
    };
  }

  // Dibuja la anotación de visión computacional sobre un canvas visible
  function renderAnnotatedOverlay(canvas, imgEl, analysis) {
    const W = analysis.width, H = analysis.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.aspectRatio = `${W} / ${H}`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(imgEl, 0, 0, W, H);

    if (!analysis.isKhipu) {
      // Sello visual de rechazo si no es khipu
      ctx.fillStyle = 'rgba(180, 38, 30, 0.20)';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#ff6b57';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, W - 8, H - 8);
      return;
    }

    // 1. Línea de Cuerda Principal detectada
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 197, 66, 0.92)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(12, analysis.barY);
    ctx.lineTo(W - 12, analysis.barY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(20, 14, 10, 0.85)';
    ctx.beginPath();
    ctx.roundRect(10, Math.max(4, analysis.barY - 22), 124, 18, 5);
    ctx.fill();
    ctx.fillStyle = '#f5c542';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.fillText('CUERDA PRINCIPAL', 18, Math.max(16, analysis.barY - 10));

    // 2. Bandas decimales 100s / 10s / 1s
    const bodyH = analysis.bodyBotY - analysis.bodyTopY;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1;
    [['100s', 0.22], ['10s', 0.52], ['1s', 0.78]].forEach(([lbl, u]) => {
      const y = analysis.bodyTopY + bodyH * u;
      ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(W - 8, y); ctx.stroke();
      ctx.fillStyle = 'rgba(20,14,10,0.75)';
      ctx.fillRect(6, y - 12, 30, 12);
      ctx.fillStyle = '#f5c542';
      ctx.font = '700 9px ui-monospace, monospace';
      ctx.fillText(lbl, 9, y - 3);
    });
    ctx.setLineDash([]);

    // 3. Cuerdas detectadas, nudos y valores estimados
    analysis.cords.forEach(c => {
      // Eje vertical de cuerda
      ctx.strokeStyle = 'rgba(82, 183, 136, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(c.xTop, c.yStart);
      ctx.lineTo(c.xMid, c.yEnd);
      ctx.stroke();

      // Etiqueta superior #cuerda
      ctx.fillStyle = 'rgba(20, 14, 10, 0.88)';
      ctx.beginPath();
      ctx.roundRect(c.xTop - 13, Math.max(2, c.yStart - 20), 26, 15, 4);
      ctx.fill();
      ctx.fillStyle = '#52b788';
      ctx.font = '800 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`#${c.cordId}`, c.xTop, Math.max(13, c.yStart - 9));

      // Cajas de nudos detectados
      c.knots.forEach(k => {
        const bw = Math.max(16, k.peakW + 6);
        const bh = Math.max(12, k.height + 4);
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(k.xMid - bw * 0.5, k.yTop - 2, bw, bh);
        ctx.fillStyle = 'rgba(20, 14, 10, 0.88)';
        ctx.fillRect(k.xMid + bw * 0.5 + 2, k.yMid - 7, 24, 13);
        ctx.fillStyle = '#ffd97d';
        ctx.font = '800 8.5px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(k.kind, k.xMid + bw * 0.5 + 4, k.yMid + 3);
      });

      // Valor estimado + código Ascher abajo
      const botY = Math.min(H - 18, c.yEnd + 14);
      ctx.fillStyle = 'rgba(20, 14, 10, 0.90)';
      ctx.beginPath();
      ctx.roundRect(c.xMid - 20, botY - 11, 40, 26, 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(c.estimatedVal), c.xMid, botY);
      ctx.fillStyle = '#f5c542';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillText(c.colorRaw.slice(0, 6), c.xMid, botY + 11);
    });
    ctx.restore();
  }

  App.khipuVision = { analyzeImageElement, renderAnnotatedOverlay, matchAscherColor };
})();
