// Motor de Visión Computacional KHIPUMATCH v3 (100% cliente, apto para fotos reales de museo e ilustraciones):
// 1. Auto-ROI contiguo desde el núcleo de la imagen: aísla vitrinas/tableros oscuros excluyendo paredes y carteles.
// 2. Segmentación adaptativa por imagen integral (Summed-Area Table O(1)/píxel) + extracción de crestas 1D (ridge peaks).
// 3. Rastreador multi-fila con inercia de pendiente (cuerdas reales en abanico y paquetes densos de 20-35+ cuerdas).
// 4. Detección híbrida de nudos (ensanchamiento local + textura vertical |Gy|) por bandas decimales (100s/10s/1s).
// 5. Clasificación cromática Ascher/OKR, subgrupos por espaciado superior y estadística Huánuco (45/45/10).
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function matchAscherColor(r, g, b) {
    const pal = App.colors ? App.colors.PALETTE : {};
    const avg = (r + g + b) / 3;
    const cr = r - avg, cg = g - avg, cb = b - avg;
    let bestCode = 'MB', bestName = 'Marrón medio', bestHex = '#945b32', bestD = Infinity;
    for (const [code, info] of Object.entries(pal)) {
      if (!info.hex || info.hex.length !== 7) continue;
      const [pr, pg, pb] = hexToRgb(info.hex);
      const rm = (r + pr) * 0.5;
      const dr = r - pr, dg = g - pg, db = b - pb;
      const redmean = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      // Componente de cromaticidad invariante a iluminación (evita que azules/verdes claros de museo caigan en gris G)
      const pAvg = (pr + pg + pb) / 3;
      const dcr = cr - (pr - pAvg), dcg = cg - (pg - pAvg), dcb = cb - (pb - pAvg);
      const chromaD = dcr * dcr + dcg * dcg + dcb * dcb;
      const d = redmean * 0.65 + chromaD * 3.4;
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

  // Detecta tablero/panel de montaje interno (ej. panel negro de museo sobre pared clara con cartel debajo)
  // Expande CONTIGUAMENTE desde el núcleo oscuro para no saltar nunca sobre texto negro de carteles externos.
  function detectDisplayROI(lum, W, H, hasAlphaBg) {
    if (hasAlphaBg) return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: false, boardLum: 255, hasBoard: false };

    let outerSum = 0, outerCnt = 0;
    for (let x = 0; x < W; x += 2) {
      outerSum += lum[x] + lum[(H - 1) * W + x];
      outerCnt += 2;
    }
    for (let y = 0; y < H; y += 2) {
      outerSum += lum[y * W] + lum[y * W + (W - 1)];
      outerCnt += 2;
    }
    const outerLum = outerSum / Math.max(1, outerCnt);

    // Histograma del núcleo central para identificar el fondo real del soporte
    const hist = new Uint32Array(16);
    const cx0 = Math.floor(W * 0.18), cx1 = Math.floor(W * 0.82);
    const cy0 = Math.floor(H * 0.08), cy1 = Math.floor(H * 0.72);
    for (let y = cy0; y < cy1; y += 2) {
      const ro = y * W;
      for (let x = cx0; x < cx1; x += 2) {
        const b = Math.min(15, Math.floor(lum[ro + x] / 16));
        hist[b]++;
      }
    }
    let domBin = 0, domCnt = 0;
    for (let b = 0; b < 16; b++) {
      if (hist[b] > domCnt) { domCnt = hist[b]; domBin = b; }
    }
    const domLum = domBin * 16 + 8;

    // Caso A: Tablero oscuro de museo (domLum < 85) rodeado por pared/cartel claro (outerLum > 130)
    if (domLum < 85 && outerLum > 130) {
      const darkThresh = Math.min(92, domLum + 46);
      // Buscar fila semilla más oscura en el tercio medio-superior
      let seedY = Math.floor(H * 0.35), bestRowDark = 0;
      for (let y = Math.floor(H * 0.12); y < Math.floor(H * 0.65); y += 2) {
        let dc = 0;
        const ro = y * W;
        for (let x = cx0; x < cx1; x++) if (lum[ro + x] < darkThresh) dc++;
        const frac = dc / Math.max(1, cx1 - cx0);
        if (frac > bestRowDark) { bestRowDark = frac; seedY = y; }
      }
      if (bestRowDark > 0.38) {
        // Expandir contiguamente arriba y abajo desde seedY
        let y0 = seedY, y1 = seedY;
        let gap = 0;
        for (let y = seedY - 1; y >= 0; y--) {
          let dc = 0;
          const ro = y * W;
          for (let x = cx0; x < cx1; x++) if (lum[ro + x] < darkThresh) dc++;
          if (dc / Math.max(1, cx1 - cx0) > 0.30) { y0 = y; gap = 0; }
          else if (++gap > 4) break;
        }
        gap = 0;
        for (let y = seedY + 1; y < H; y++) {
          let dc = 0;
          const ro = y * W;
          for (let x = cx0; x < cx1; x++) if (lum[ro + x] < darkThresh) dc++;
          if (dc / Math.max(1, cx1 - cx0) > 0.30) { y1 = y; gap = 0; }
          else if (++gap > 4) break;
        }

        // Expandir contiguamente izquierda y derecha desde el centro horizontal
        const seedX = Math.floor(W * 0.50);
        let x0 = seedX, x1 = seedX;
        const nRows = Math.max(1, Math.floor((y1 - y0) / 2));
        gap = 0;
        for (let x = seedX - 1; x >= 0; x--) {
          let dc = 0;
          for (let y = y0; y <= y1; y += 2) if (lum[y * W + x] < darkThresh) dc++;
          if (dc / nRows > 0.32) { x0 = x; gap = 0; }
          else if (++gap > 4) break;
        }
        gap = 0;
        for (let x = seedX + 1; x < W; x++) {
          let dc = 0;
          for (let y = y0; y <= y1; y += 2) if (lum[y * W + x] < darkThresh) dc++;
          if (dc / nRows > 0.32) { x1 = x; gap = 0; }
          else if (++gap > 4) break;
        }

        const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
        if (rw > W * 0.35 && rh > H * 0.35) {
          const padX = Math.round(rw * 0.025), padY = Math.round(rh * 0.015);
          return {
            x0: clamp(x0 + padX, 0, W - 2),
            y0: clamp(y0 + padY, 0, H - 2),
            x1: clamp(x1 - padX, 1, W - 1),
            y1: clamp(y1 - padY, 1, H - 1),
            isDarkBoard: true,
            boardLum: domLum,
            hasBoard: true
          };
        }
      }
    }

    // Caso B: Fondo oscuro uniforme en toda la foto (vitrina oscura sin marco claro)
    if (domLum < 80 && outerLum < 95) {
      return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: true, boardLum: domLum, hasBoard: false };
    }

    return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: false, boardLum: outerLum, hasBoard: false };
  }

  function buildIntegral(lum, x0, y0, rw, rh, W) {
    const stride = rw + 1;
    const sat = new Float64Array((rh + 1) * stride);
    for (let y = 0; y < rh; y++) {
      let rowSum = 0;
      const srcOff = (y0 + y) * W + x0;
      const dstOff = (y + 1) * stride;
      const prevOff = y * stride;
      for (let x = 0; x < rw; x++) {
        rowSum += lum[srcOff + x];
        sat[dstOff + x + 1] = sat[prevOff + x + 1] + rowSum;
      }
    }
    return { sat, stride };
  }

  function localMean(satObj, x, y, r, rw, rh) {
    const ax = Math.max(0, x - r), ay = Math.max(0, y - r);
    const bx = Math.min(rw - 1, x + r), by = Math.min(rh - 1, y + r);
    const s = satObj.sat, st = satObj.stride;
    const area = (bx - ax + 1) * (by - ay + 1);
    const sum = s[(by + 1) * st + (bx + 1)] - s[ay * st + (bx + 1)] - s[(by + 1) * st + ax] + s[ay * st + ax];
    return sum / area;
  }

  /**
   * Analiza cualquier imagen (foto real de museo, dibujo, PNG transparente, captura del visor 3D):
   * Devuelve validación estructural, ROI, cuerdas trazadas, nudos por banda, colores Ascher y métricas Huánuco.
   */
  function analyzeImageElement(imgEl) {
    const natW = imgEl.naturalWidth || imgEl.width;
    const natH = imgEl.naturalHeight || imgEl.height;
    if (!natW || !natH) throw new Error('No se pudieron leer las dimensiones de la imagen.');

    const maxDim = 600;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const W = Math.max(80, Math.round(natW * scale));
    const H = Math.max(80, Math.round(natH * scale));

    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;

    // 1. Luminancia global y detección de transparencia
    const lum = new Float32Array(W * H);
    let alphaZeroBorder = 0, borderTotal = 0;
    for (let i = 0; i < W * H; i++) {
      const o = i * 4;
      lum[i] = 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2];
    }
    for (let x = 0; x < W; x += 2) {
      borderTotal += 2;
      if (px[(W + x) * 4 + 3] < 40) alphaZeroBorder++;
      if (px[((H - 2) * W + x) * 4 + 3] < 40) alphaZeroBorder++;
    }
    const hasAlphaBg = (alphaZeroBorder / Math.max(1, borderTotal)) > 0.35;

    // 2. Detectar ROI (tablero de museo / vitrina) contiguamente
    const roi = detectDisplayROI(lum, W, H, hasAlphaBg);
    const rw = roi.x1 - roi.x0 + 1;
    const rh = roi.y1 - roi.y0 + 1;

    // 3. Segmentación adaptativa de fibras dentro del ROI
    const fg = new Uint8Array(rw * rh);
    let fgTotal = 0;

    if (hasAlphaBg) {
      for (let y = 0; y < rh; y++) {
        const sRow = (roi.y0 + y) * W + roi.x0;
        const dRow = y * rw;
        for (let x = 0; x < rw; x++) {
          if (px[(sRow + x) * 4 + 3] > 95) { fg[dRow + x] = 1; fgTotal++; }
        }
      }
    } else if (roi.isDarkBoard) {
      const satObj = buildIntegral(lum, roi.x0, roi.y0, rw, rh, W);
      const rad = Math.max(10, Math.round(rw * 0.045));
      const globThresh = roi.boardLum + 32;
      for (let y = 0; y < rh; y++) {
        const sRow = (roi.y0 + y) * W + roi.x0;
        const dRow = y * rw;
        for (let x = 0; x < rw; x++) {
          const L = lum[sRow + x];
          const lm = localMean(satObj, x, y, rad, rw, rh);
          if (L > globThresh || (L > lm + 18 && L > roi.boardLum + 16)) {
            fg[dRow + x] = 1;
            fgTotal++;
          }
        }
      }
    } else {
      let bgR = 0, bgG = 0, bgB = 0, bgN = 0;
      for (let x = roi.x0; x <= roi.x1; x += 2) {
        const o1 = (roi.y0 * W + x) * 4, o2 = (roi.y1 * W + x) * 4;
        bgR += px[o1] + px[o2]; bgG += px[o1 + 1] + px[o2 + 1]; bgB += px[o1 + 2] + px[o2 + 2]; bgN += 2;
      }
      bgR /= Math.max(1, bgN); bgG /= Math.max(1, bgN); bgB /= Math.max(1, bgN);
      const satObj = buildIntegral(lum, roi.x0, roi.y0, rw, rh, W);
      const rad = Math.max(10, Math.round(rw * 0.045));
      for (let y = 0; y < rh; y++) {
        const sRow = (roi.y0 + y) * W + roi.x0;
        const dRow = y * rw;
        for (let x = 0; x < rw; x++) {
          const o = (sRow + x) * 4;
          const d = Math.hypot(px[o] - bgR, px[o + 1] - bgG, px[o + 2] - bgB);
          const L = lum[sRow + x];
          const lm = localMean(satObj, x, y, rad, rw, rh);
          if (px[o + 3] > 95 && (d > 34 || L < lm - 22)) {
            fg[dRow + x] = 1;
            fgTotal++;
          }
        }
      }
    }

    const fgRatio = fgTotal / (rw * rh);

    // 4. Detectar Cuerda Principal Horizontal (barra superior de suspensión, soporta curvatura real)
    const yS0 = Math.floor(rh * 0.01), yS1 = Math.floor(rh * 0.34);
    let bestBarY = Math.floor(rh * 0.10), bestBarScore = 0, bestBarSpan = 0;
    for (let y = yS0; y <= yS1; y++) {
      let bandMinX = rw, bandMaxX = -1, coveredCols = 0;
      const ya = Math.max(0, y - 5), yb = Math.min(rh - 1, y + 5);
      for (let x = 0; x < rw; x++) {
        let hit = false;
        for (let yy = ya; yy <= yb; yy++) if (fg[yy * rw + x]) { hit = true; break; }
        if (hit) {
          coveredCols++;
          if (x < bandMinX) bandMinX = x;
          if (x > bandMaxX) bandMaxX = x;
        }
      }
      const span = bandMaxX > bandMinX ? (bandMaxX - bandMinX) / rw : 0;
      const fill = coveredCols / rw;
      const sc = fill * 0.58 + span * 0.42;
      if (sc > bestBarScore) { bestBarScore = sc; bestBarY = y; bestBarSpan = span; }
    }

    const bodyTopY = Math.min(Math.floor(rh * 0.40), bestBarY + Math.max(8, Math.round(rh * 0.045)));
    const bodyBotY = Math.floor(rh * 0.96);
    const bodyH = Math.max(24, bodyBotY - bodyTopY);

    // 5. Anisotropía de gradientes verticales en la zona colgante
    let sumGx = 0, sumGy = 0;
    for (let y = bodyTopY + 1; y < bodyBotY - 1; y++) {
      const ro = y * rw;
      const gRow = (roi.y0 + y) * W + roi.x0;
      for (let x = 1; x < rw - 1; x++) {
        if (!fg[ro + x]) continue;
        sumGx += Math.abs(lum[gRow + x + 1] - lum[gRow + x - 1]);
        sumGy += Math.abs(lum[gRow + W + x] - lum[gRow - W + x]);
      }
    }
    const verticalAnisotropy = (sumGx + sumGy) > 0 ? sumGx / (sumGx + sumGy) : 0;

    // 6. Extractor de candidatos de cuerda por fila:
    // - En tablero oscuro: detección directa de crestas 1D de luminancia (separa incluso 28 cuerdas densas tocándose!).
    // - En fondo claro/alfa: runs de primer plano + división por valles internos sin descartar bloques antes de dividir.
    const rowLumBuf = new Float32Array(rw);
    const maxSingleCordW = Math.max(22, Math.round(rw * 0.11));

    function extractRowCandidates(y) {
      const ro = y * rw;
      const gRow = (roi.y0 + y) * W + roi.x0;

      if (roi.isDarkBoard) {
        // Suavizado ligero [1, 2, 1]/4 para eliminar grano fotográfico preservando fibras de 2-4px
        rowLumBuf[0] = lum[gRow];
        rowLumBuf[rw - 1] = lum[gRow + rw - 1];
        for (let x = 1; x < rw - 1; x++) {
          rowLumBuf[x] = (lum[gRow + x - 1] + 2 * lum[gRow + x] + lum[gRow + x + 1]) * 0.25;
        }
        const peaks = [];
        const minL = roi.boardLum + 34;
        for (let x = 2; x < rw - 2; x++) {
          if (!fg[ro + x]) continue;
          const L = rowLumBuf[x];
          if (L < minL) continue;
          if (L >= rowLumBuf[x - 1] && L > rowLumBuf[x + 1]) {
            // Prominencia local en ventana +-4px
            let minLeft = L, minRight = L;
            for (let k = 1; k <= 4; k++) {
              if (x - k >= 0 && rowLumBuf[x - k] < minLeft) minLeft = rowLumBuf[x - k];
              if (x + k < rw && rowLumBuf[x + k] < minRight) minRight = rowLumBuf[x + k];
            }
            const prom = L - Math.max(minLeft, minRight);
            if (prom >= 10) {
              // Medir semiancho hasta valle local o fin de fg
              let s = x, e = x;
              const halfL = roi.boardLum + (L - roi.boardLum) * 0.45;
              while (s > 1 && fg[ro + s - 1] && rowLumBuf[s - 1] >= halfL && rowLumBuf[s - 1] <= rowLumBuf[s] + 4) {
                s--;
                if (x - s > maxSingleCordW) break;
              }
              while (e < rw - 2 && fg[ro + e + 1] && rowLumBuf[e + 1] >= halfL && rowLumBuf[e + 1] <= rowLumBuf[e] + 4) {
                e++;
                if (e - x > maxSingleCordW) break;
              }
              const w = e - s + 1;
              if (w >= 2 && w <= maxSingleCordW) {
                // Evitar picos dobles en la misma cuerda (< 3px de separación)
                const prev = peaks[peaks.length - 1];
                if (prev && (x - prev.mid) < 3) {
                  if (L > prev.peakL) peaks[peaks.length - 1] = { s, e, mid: x, w, peakL: L };
                } else {
                  peaks.push({ s, e, mid: x, w, peakL: L });
                }
              }
            }
          }
        }
        return peaks;
      }

      // Fondo claro o transparente: extraer TODOS los runs primero y luego dividir los anchos por valles
      const rawRuns = [];
      let x = 1;
      while (x < rw - 1) {
        if (fg[ro + x]) {
          const s = x;
          while (x < rw - 1 && fg[ro + x]) x++;
          const e = x - 1;
          const w = e - s + 1;
          if (w >= 2 && w <= rw * 0.55) rawRuns.push({ s, e, mid: (s + e) * 0.5, w });
        } else x++;
      }

      const out = [];
      for (const r of rawRuns) {
        if (r.w <= maxSingleCordW) {
          out.push(r);
          continue;
        }
        // Intentar dividir bloques anchos usando claros/valles internos
        const splits = [r.s];
        for (let sx = r.s + 3; sx <= r.e - 3; sx++) {
          const L = lum[gRow + sx];
          if (L >= lum[gRow + sx - 1] && L >= lum[gRow + sx + 1] && L > lum[gRow + sx - 2] + 10 && L > lum[gRow + sx + 2] + 10) {
            if (sx - splits[splits.length - 1] >= 4) splits.push(sx);
          }
        }
        splits.push(r.e);
        if (splits.length >= 3) {
          for (let k = 0; k < splits.length - 1; k++) {
            const a = splits[k], b = splits[k + 1], sw = b - a + 1;
            if (sw >= 2 && sw <= maxSingleCordW) out.push({ s: a, e: b, mid: (a + b) * 0.5, w: sw });
          }
        }
      }
      return out;
    }

    // Precomputar candidatos cada stepY = 2px (usando índices alineados a bodyTopY para cero bugs de paridad!)
    const stepY = 2;
    const rowCandidates = new Map();
    const rowYList = [];
    for (let y = bodyTopY; y <= bodyBotY; y += stepY) {
      rowCandidates.set(y, extractRowCandidates(y));
      rowYList.push(y);
    }

    // Medir anchura bruta de fg + gradiente vertical |Gy| alrededor de un punto trazado (para detectar nudos!)
    function measurePointFeatures(y, cx, candW) {
      const ro = y * rw;
      const gRow = (roi.y0 + y) * W + roi.x0;
      const ix = clamp(Math.round(cx), 1, rw - 2);
      // Ancho de fg local acotado a +-9px para no absorber vecinos lejanos
      let lf = ix, rf = ix;
      while (lf > Math.max(0, ix - 9) && fg[ro + lf - 1]) lf--;
      while (rf < Math.min(rw - 1, ix + 9) && fg[ro + rf + 1]) rf++;
      const fgW = rf - lf + 1;
      // Gradiente vertical |Gy| en banda 3px alrededor de la cuerda
      let gySum = 0, gyCnt = 0;
      const gyRowUp = Math.max(0, roi.y0 + y - 1) * W + roi.x0;
      const gyRowDn = Math.min(H - 1, roi.y0 + y + 1) * W + roi.x0;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = clamp(ix + dx, 0, rw - 1);
        gySum += Math.abs(lum[gyRowDn + xx] - lum[gyRowUp + xx]);
        gyCnt++;
      }
      return {
        w: candW,
        fgW: Math.min(fgW, Math.max(candW * 2.2, 12)),
        gy: gyCnt ? gySum / gyCnt : 0
      };
    }

    function traceCordFromSeed(seedY, seedRun) {
      const traceDir = (dir) => {
        const pts = [];
        let cx = seedRun.mid;
        let vx = 0;
        let misses = 0;
        for (let y = seedY + dir * stepY; y >= bodyTopY && y <= bodyBotY; y += dir * stepY) {
          const cands = rowCandidates.get(y);
          if (!cands) continue;
          const predX = cx + vx;
          const maxShift = Math.max(4.2, Math.min(10, seedRun.w * 1.15));
          let best = null, bestD = Infinity;
          for (const r of cands) {
            const d = Math.abs(r.mid - predX);
            if (d < bestD && d <= maxShift) { bestD = d; best = r; }
          }
          if (best) {
            const dx = best.mid - cx;
            vx = clamp(dx * 0.42 + vx * 0.58, -2.4, 2.4);
            cx = best.mid;
            misses = 0;
            const feat = measurePointFeatures(y, best.mid, best.w);
            pts.push({ y, x: best.mid, s: best.s, e: best.e, ...feat });
          } else {
            // Si el pico se fusionó momentáneamente dentro de un nudo denso, seguir si el píxel sigue siendo fg!
            const pxTry = clamp(Math.round(predX), 1, rw - 2);
            const onFg = fg[y * rw + pxTry] || fg[y * rw + pxTry - 1] || fg[y * rw + pxTry + 1];
            if (onFg && misses < 7) {
              cx = predX;
              misses++;
              const feat = measurePointFeatures(y, cx, seedRun.w * 1.35);
              pts.push({ y, x: cx, s: Math.max(0, Math.round(cx - 2)), e: Math.min(rw - 1, Math.round(cx + 2)), ...feat });
            } else {
              misses += 2;
              cx += vx * 0.5;
              if (misses > 7) break;
            }
          }
        }
        return pts;
      };

      const up = traceDir(-1).reverse();
      const down = traceDir(1);
      const seedFeat = measurePointFeatures(seedY, seedRun.mid, seedRun.w);
      return [...up, { y: seedY, x: seedRun.mid, s: seedRun.s, e: seedRun.e, ...seedFeat }, ...down];
    }

    // Sembrar en cortes donde las cuerdas cuelgan claramente separadas (alineados a rowYList!)
    const seedFracs = [0.46, 0.34, 0.58, 0.24];
    const trackedCords = [];
    const visitedMask = new Uint8Array(rw * rh);

    for (const frac of seedFracs) {
      const idx = clamp(Math.round((rowYList.length - 1) * frac), 0, rowYList.length - 1);
      const sy = rowYList[idx];
      const cands = rowCandidates.get(sy) || [];
      for (const run of cands) {
        const mx = clamp(Math.round(run.mid), 0, rw - 1);
        if (visitedMask[sy * rw + mx]) continue;
        const pts = traceCordFromSeed(sy, run);
        if (pts.length < 12) continue;

        const yMin = pts[0].y, yMax = pts[pts.length - 1].y;
        const spanH = yMax - yMin;
        if (spanH < bodyH * 0.28) continue;

        // Exigir que nazca en el tercio superior del cuerpo (anclado a la cuerda principal o subsidiaria superior)
        if (yMin > bodyTopY + bodyH * 0.34) continue;

        // Exigir trayectoria suave (descarta contornos quebrados de cuerpos, texto u objetos)
        let totalAbsDx = 0;
        for (let k = 1; k < pts.length; k++) totalAbsDx += Math.abs(pts[k].x - pts[k - 1].x);
        const meanSlope = totalAbsDx / Math.max(1, spanH);
        if (meanSlope > 0.45) continue;

        // Evitar duplicados comprobando el tramo medio-bajo (donde las cuerdas en abanico ya se separaron)
        const ovStart = Math.floor(pts.length * 0.25);
        let overlap = 0, ovTotal = 0;
        for (let k = ovStart; k < pts.length; k++) {
          const px0 = clamp(Math.round(pts[k].x), 0, rw - 1);
          if (visitedMask[pts[k].y * rw + px0]) overlap++;
          ovTotal++;
        }
        if (ovTotal > 0 && overlap / ovTotal > 0.35) continue;

        // Marcar trayectoria como visitada (radio estrecho en la parte media-baja para separar cuerdas a 4-5px)
        for (let k = ovStart; k < pts.length; k++) {
          const p = pts[k];
          const rad = Math.max(1, Math.min(2, Math.floor(p.w * 0.35)));
          const a = clamp(Math.round(p.x) - rad, 0, rw - 1);
          const b = clamp(Math.round(p.x) + rad, 0, rw - 1);
          for (let xx = a; xx <= b; xx++) visitedMask[p.y * rw + xx] = 1;
        }
        trackedCords.push(pts);
      }
    }

    // Filtrar segmentos atípicamente cortos (ej. cola suelta de la cuerda principal en un borde)
    if (trackedCords.length >= 6) {
      const lens = trackedCords.map(pts => pts[pts.length - 1].y - pts[0].y);
      const medLen = median(lens);
      for (let i = trackedCords.length - 1; i >= 0; i--) {
        if (lens[i] < medLen * 0.48) trackedCords.splice(i, 1);
      }
    }

    // Ordenar cuerdas de izquierda a derecha por su posición en la zona media libre (evita empates por abanico superior)
    const cordMidX = pts => {
      const a = Math.floor(pts.length * 0.35), b = Math.max(a + 1, Math.floor(pts.length * 0.72));
      return median(pts.slice(a, b).map(p => p.x));
    };
    trackedCords.sort((a, b) => cordMidX(a) - cordMidX(b));

    // 7. Para cada cuerda: detección híbrida de nudos (ensanchamiento + textura |Gy|) y color Ascher real
    const detectedCords = [];
    for (let ci = 0; ci < trackedCords.length; ci++) {
      const pts = trackedCords[ci];
      const yStart = pts[0].y, yEnd = pts[pts.length - 1].y;
      const cordLen = Math.max(1, yEnd - yStart);
      const wArr = pts.map(p => p.w);
      const fgWArr = pts.map(p => p.fgW);
      const gyArr = pts.map(p => p.gy);
      const baseW = Math.max(2.2, median(wArr));
      const baseFgW = Math.max(2.4, median(fgWArr));
      const baseGy = Math.max(10, median(gyArr));

      // Muestrear color RGB puro en el núcleo central de la cuerda (sin bordes anti-aliased del tablero oscuro)
      const rVals = [], gVals = [], bVals = [];
      const thinCord = baseW <= 5.5;
      for (const p of pts) {
        const gRow = (roi.y0 + p.y) * W + roi.x0;
        const ix = clamp(Math.round(p.x), 0, rw - 1);
        const half = thinCord ? 0 : Math.min(2, Math.floor(p.w * 0.30));
        for (let sx = Math.max(0, ix - half); sx <= Math.min(rw - 1, ix + half); sx++) {
          const o = (gRow + sx) * 4;
          const r = px[o], g = px[o + 1], b = px[o + 2];
          const L = 0.299 * r + 0.587 * g + 0.114 * b;
          if (roi.isDarkBoard ? (L > roi.boardLum + 42) : (L > 36)) {
            rVals.push(r); gVals.push(g); bVals.push(b);
          }
        }
      }

      // Señal combinada de nudo:
      // En fotos de museo con cuerdas juntas, exigir textura vertical |Gy| real para no confundir
      // el apiñamiento horizontal superior con nudos gigantes falsos!
      const smW = smooth1D(Float32Array.from(wArr), 2);
      const smFgW = smooth1D(Float32Array.from(fgWArr), 2);
      const smGy = smooth1D(Float32Array.from(gyArr), 2);
      const knotSig = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const wExc = Math.max(0, smW[i] / baseW - 1.0);
        const fgExc = Math.max(0, smFgW[i] / baseFgW - 1.0);
        const gyExc = Math.max(0, smGy[i] / baseGy - 1.0);
        if (roi.isDarkBoard) {
          // Exigir pulso real de textura vertical |Gy| O ensanchamiento nítido de cresta aislada (ej. nudo largo L8 azul)
          knotSig[i] = (gyExc > 0.20 || wExc > 0.48)
            ? (0.42 * Math.min(1.6, Math.max(wExc, fgExc * 0.45)) + 0.58 * gyExc)
            : 0;
        } else {
          knotSig[i] = 0.75 * wExc + 0.25 * gyExc;
        }
      }

      // Escanear nudos excluyendo el amarre superior (10% en fotos reales, 7% en gráficos) y la borla inferior (11%)
      const minKnotIdx = Math.max(3, Math.floor(pts.length * (roi.isDarkBoard ? 0.14 : 0.07)));
      const maxKnotIdx = Math.floor(pts.length * 0.89);
      const hiThresh = roi.isDarkBoard ? 0.36 : 0.28;
      const loThresh = roi.isDarkBoard ? 0.18 : 0.14;

      const knotBulges = [];
      let inBulge = false, bStart = 0, bPeakW = 0, bPeakSig = 0;
      for (let i = minKnotIdx; i < maxKnotIdx; i++) {
        const sig = knotSig[i];
        if (!inBulge && sig > hiThresh) {
          inBulge = true; bStart = i; bPeakW = Math.max(smW[i], Math.min(smFgW[i], baseW * 2.4)); bPeakSig = sig;
        } else if (inBulge) {
          const curW = Math.max(smW[i], Math.min(smFgW[i], baseW * 2.4));
          if (curW > bPeakW) bPeakW = curW;
          if (sig > bPeakSig) bPeakSig = sig;
          if (sig < loThresh || i === maxKnotIdx - 1) {
            const bEnd = i;
            const bH = pts[bEnd].y - pts[bStart].y;
            if (bH >= Math.max(4, baseW * 0.9) && bPeakSig >= hiThresh * 1.08) {
              const midI = Math.floor((bStart + bEnd) / 2);
              const uPos = (pts[midI].y - yStart) / cordLen;
              knotBulges.push({
                yTop: roi.y0 + pts[bStart].y,
                yBot: roi.y0 + pts[bEnd].y,
                yMid: roi.y0 + pts[midI].y,
                xMid: roi.x0 + pts[midI].x,
                height: bH,
                peakW: bPeakW,
                aspect: bH / Math.max(2, baseW),
                u: uPos
              });
            }
            inBulge = false;
          }
        }
      }

      // Decodificar nudos por banda decimal (100s / 10s / 1s)
      let hundreds = 0, tens = 0, units = 0;
      const knotsDecoded = [];
      const unitStepH = roi.isDarkBoard ? Math.max(6.5, baseW * 2.1) : Math.max(5.5, baseW * 1.45);
      for (const kb of knotBulges) {
        if (kb.u < 0.36) {
          const estCount = clamp(Math.round(kb.height / unitStepH), 1, 9);
          hundreds = Math.min(9, hundreds + estCount);
          knotsDecoded.push({ ...kb, band: '100s', kind: estCount >= 2 ? `S×${estCount}` : 'S', count: estCount, val: estCount * 100 });
        } else if (kb.u < 0.68) {
          const estCount = clamp(Math.round(kb.height / (unitStepH * 0.92)), 1, 9);
          tens = Math.min(9, tens + estCount);
          knotsDecoded.push({ ...kb, band: '10s', kind: estCount >= 2 ? `S×${estCount}` : 'S', count: estCount, val: estCount * 10 });
        } else {
          const turns = kb.aspect > 2.2
            ? clamp(Math.round(kb.height / Math.max(5.0, baseW * 1.15)), 2, 9)
            : 1;
          units = Math.min(9, units + turns);
          knotsDecoded.push({ ...kb, band: '1s', kind: turns === 1 ? 'E' : `L${turns}`, count: turns, val: turns });
        }
      }
      const estimatedVal = hundreds * 100 + tens * 10 + units;

      const meanR = rVals.length ? rVals.reduce((a, b) => a + b, 0) / rVals.length : 150;
      const meanG = gVals.length ? gVals.reduce((a, b) => a + b, 0) / gVals.length : 130;
      const meanB = bVals.length ? bVals.reduce((a, b) => a + b, 0) / bVals.length : 105;
      const ascherMain = matchAscherColor(meanR, meanG, meanB);

      let colorRaw = ascherMain.code;
      let colorDesc = ascherMain.name;
      // Detección de cuerda bicolor solo cuando el grosor permite distinguir dos hebras sin contaminación del fondo
      if (!thinCord && rVals.length > 36) {
        let spread = 0;
        for (let k = 0; k < rVals.length; k += 2) {
          spread += Math.hypot(rVals[k] - meanR, gVals[k] - meanG, bVals[k] - meanB);
        }
        if ((spread / (rVals.length / 2)) > 54) {
          const darks = [], lights = [];
          const lmMean = 0.3 * meanR + 0.59 * meanG + 0.11 * meanB;
          for (let k = 0; k < rVals.length; k++) {
            const lm = 0.3 * rVals[k] + 0.59 * gVals[k] + 0.11 * bVals[k];
            if (lm < lmMean - 20) darks.push([rVals[k], gVals[k], bVals[k]]);
            else if (lm > lmMean + 20) lights.push([rVals[k], gVals[k], bVals[k]]);
          }
          if (darks.length > 14 && lights.length > 14) {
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
        xTop: roi.x0 + pts[0].x,
        xBot: roi.x0 + pts[pts.length - 1].x,
        xMid: roi.x0 + cordMidX(pts),
        yStart: roi.y0 + yStart,
        yEnd: roi.y0 + yEnd,
        baseW: +baseW.toFixed(1),
        lengthRatio: cordLen / bodyH,
        pathPts: pts.filter((_, idx) => idx % 3 === 0).map(p => ({ x: roi.x0 + p.x, y: roi.y0 + p.y })),
        knots: knotsDecoded,
        nKnots: knotsDecoded.reduce((s, k) => s + k.count, 0),
        estimatedVal,
        colorRaw,
        colorDesc,
        colorHex: ascherMain.hex
      });
    }

    // 8. Subgrupos físicos por espaciado horizontal (en el tramo medio libre donde los grupos se ven nítidos)
    const gaps = [];
    for (let i = 1; i < detectedCords.length; i++) {
      gaps.push(detectedCords[i].xMid - detectedCords[i - 1].xMid);
    }
    const medGap = gaps.length ? median(gaps) : 0;
    let curGroup = 1;
    detectedCords.forEach((c, idx) => {
      if (idx > 0 && medGap > 0 && (c.xMid - detectedCords[idx - 1].xMid) > Math.max(medGap * 1.95, 11)) {
        curGroup++;
      }
      c.group = curGroup;
    });

    // 9. VALIDACIÓN ESTRUCTURAL ESTRICTA (valida fotos reales de museo + ilustraciones, rechaza ajenas con honestidad)
    const nCords = detectedCords.length;
    const totalKnotsDetected = detectedCords.reduce((s, c) => s + c.knots.length, 0);
    const avgLenRatio = nCords ? detectedCords.reduce((s, c) => s + c.lengthRatio, 0) / nCords : 0;

    // Coherencia de anclaje superior (en un khipu real, >= 60% de las cuerdas nacen cerca del borde superior)
    const topAnchorLimit = roi.y0 + bodyTopY + bodyH * 0.16;
    const topAnchoredCount = detectedCords.filter(c => c.yStart <= topAnchorLimit).length;
    const topAnchorRatio = nCords ? topAnchoredCount / nCords : 0;

    const cBar = clamp((bestBarSpan - 0.25) / 0.45, 0, 1) * (bestBarScore > 0.22 ? 1 : 0.45);
    const cCords = nCords >= 4 ? clamp((nCords - 2) / 6, 0.48, 1) : (nCords === 3 ? 0.36 : 0);
    const cVert = clamp((verticalAnisotropy - 0.50) / 0.18, 0, 1);
    const cKnots = totalKnotsDetected >= 2 ? clamp(totalKnotsDetected / Math.max(3, nCords * 0.55), 0.35, 1) : 0;
    const cClean = (fgRatio > 0.03 && fgRatio < 0.72) ? 1 : 0.25;
    const cAnchor = clamp((topAnchorRatio - 0.35) / 0.45, 0, 1);

    let confidence = Math.round(100 * (0.22 * cBar + 0.30 * cCords + 0.16 * cVert + 0.14 * cKnots + 0.10 * cAnchor + 0.08 * cClean));
    const isKhipu = nCords >= 3 && cBar >= 0.35 && cVert >= 0.25 && cAnchor >= 0.35 && cClean >= 0.5 && confidence >= 54;
    if (!isKhipu) {
      // Si falla alguna compuerta morfológica obligatoria, la confianza nunca puede reportar un falso valor alto
      confidence = Math.min(confidence, 44);
    }

    const checks = [
      { label: roi.hasBoard ? 'Soporte/tablero de museo aislado (ROI)' : 'Separación figura / fondo legible', ok: cClean >= 0.5, val: roi.hasBoard ? `ROI ${rw}×${rh}px` : `${Math.round(fgRatio * 100)}% área` },
      { label: 'Cuerda principal superior (barra de suspensión)', ok: cBar >= 0.35, val: `${Math.round(bestBarSpan * 100)}% ancho` },
      { label: 'Cuerdas colgantes ancladas arriba (≥ 3)', ok: nCords >= 3 && cAnchor >= 0.35, val: `${nCords} cuerdas (${Math.round(topAnchorRatio * 100)}% sup.)` },
      { label: 'Orientación vertical predominante de fibras', ok: cVert >= 0.25, val: `${Math.round(verticalAnisotropy * 100)}% vertical` },
      { label: 'Nudos / abultamientos sobre las cuerdas', ok: totalKnotsDetected >= 2, val: `${totalKnotsDetected} nodos` }
    ];

    // 10. Estadísticas basadas en nuestra investigación Huánuco (45/45/10)
    const totalSum = detectedCords.reduce((s, c) => s + c.estimatedVal, 0);
    const nGroups = detectedCords.length ? detectedCords[detectedCords.length - 1].group : 0;
    const kClose = Math.max(1, Math.min(2, Math.round(nCords * 0.10)));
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

    const sBip = Math.max(0, 1 - Math.abs(pEst - 51.55) / 51.55) * 100;
    const sCie = Math.max(0, 1 - Math.abs(pCierre - 25.77) / 25.77) * 100;
    const sNum = 0.45 * ((sBip + sCie) / 2);
    const sGrp = Math.max(0, 1 - Math.abs(nGroups - 6) / 6) * 100;
    const sPos = 0.45 * sGrp;
    const sCol = 0.10 * Math.max(0, 1 - Math.abs(rAlt - 16 / 27) / (16 / 27)) * 100;
    const huanucoScore = +(sNum + sPos + sCol).toFixed(1);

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
      roi,
      engineVersion: 'CV v3 (Ridge + ROI)',
      width: W,
      height: H,
      natW,
      natH,
      barY: roi.y0 + bestBarY,
      bodyTopY: roi.y0 + bodyTopY,
      bodyBotY: roi.y0 + bodyBotY,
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
      ctx.fillStyle = 'rgba(180, 38, 30, 0.20)';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#ff6b57';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, W - 8, H - 8);
      return;
    }

    const r = analysis.roi;
    ctx.save();

    if (r && r.hasBoard) {
      ctx.strokeStyle = 'rgba(82, 183, 136, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      ctx.setLineDash([]);
    }

    const xL = r ? r.x0 + 8 : 12;
    const xR = r ? r.x1 - 8 : W - 12;
    ctx.strokeStyle = 'rgba(245, 197, 66, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(xL, analysis.barY);
    ctx.lineTo(xR, analysis.barY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(20, 14, 10, 0.86)';
    ctx.beginPath();
    ctx.roundRect(xL, Math.max(4, analysis.barY - 19), 124, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#f5c542';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.fillText('CUERDA PRINCIPAL', xL + 8, Math.max(15, analysis.barY - 8));

    const bodyH = analysis.bodyBotY - analysis.bodyTopY;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1;
    [['100s', 0.22], ['10s', 0.52], ['1s', 0.78]].forEach(([lbl, u]) => {
      const y = analysis.bodyTopY + bodyH * u;
      ctx.beginPath(); ctx.moveTo(xL, y); ctx.lineTo(xR, y); ctx.stroke();
      ctx.fillStyle = 'rgba(20,14,10,0.78)';
      ctx.fillRect(xL, y - 11, 28, 12);
      ctx.fillStyle = '#f5c542';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillText(lbl, xL + 3, y - 2);
    });
    ctx.setLineDash([]);

    // Trayectorias reales + etiquetas limpias (si hay > 16 cuerdas, escalonamos en 3 niveles para no solapar)
    const dense = analysis.cords.length > 16;
    analysis.cords.forEach((c, idx) => {
      ctx.strokeStyle = 'rgba(82, 183, 136, 0.78)';
      ctx.lineWidth = dense ? 1.2 : 1.7;
      ctx.beginPath();
      if (c.pathPts && c.pathPts.length >= 2) {
        ctx.moveTo(c.pathPts[0].x, c.pathPts[0].y);
        for (let k = 1; k < c.pathPts.length; k++) ctx.lineTo(c.pathPts[k].x, c.pathPts[k].y);
      } else {
        ctx.moveTo(c.xTop, c.yStart);
        ctx.lineTo(c.xBot, c.yEnd);
      }
      ctx.stroke();

      const tier = dense ? (idx % 3) : (idx % 2);
      const yLbl = Math.max(12, c.yStart - 6 - tier * 11);
      if (!dense || idx % 2 === 0 || idx === analysis.cords.length - 1) {
        ctx.fillStyle = 'rgba(20, 14, 10, 0.88)';
        ctx.beginPath();
        ctx.roundRect(c.xTop - 9, yLbl - 9, 18, 11, 3);
        ctx.fill();
        ctx.fillStyle = '#52b788';
        ctx.font = dense ? '700 7.5px ui-monospace, monospace' : '800 8.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`#${c.cordId}`, c.xTop, yLbl);
      }

      c.knots.forEach(k => {
        const bw = Math.max(dense ? 8 : 12, k.peakW + 4);
        const bh = Math.max(dense ? 7 : 10, k.height + 3);
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = dense ? 1.3 : 1.7;
        ctx.strokeRect(k.xMid - bw * 0.5, k.yTop - 1.5, bw, bh);
      });
    });
    ctx.restore();
  }

  App.khipuVision = { analyzeImageElement, renderAnnotatedOverlay, matchAscherColor };
})();
