// Motor de Visión Computacional KHIPUMATCH v4 (100% cliente, universal para fotos reales de museo, close-ups e ilustraciones):
// 1. Histograma 3D RGB del núcleo interior (moda real del fondo): inmune a barras negras/watermarks, marcos y carteles.
// 2. Auto-ROI bidireccional contiguo: aísla vitrinas oscuras sobre pared clara Y láminas claras dentro de marcos/barras oscuras.
// 3. Señal unificada de contraste 1D (crestas de luminancia en fondo oscuro + distancia cromática en fondo claro/papel/lino).
// 4. Rastreador multi-fila con inercia de pendiente + detector híbrido de nudos (ensanchamiento + textura |Gy|).
// 5. Validación estructural estricta (cuerda superior o cortina densa en primer plano) + clasificación Ascher invariante a luz.
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  let PAL_TABLE = null;
  function getPalTable() {
    if (PAL_TABLE) return PAL_TABLE;
    const pal = App.colors ? App.colors.PALETTE : {};
    const out = [];
    for (const [code, info] of Object.entries(pal)) {
      if (!info.hex || info.hex.length !== 7) continue;
      const [pr, pg, pb] = hexToRgb(info.hex);
      const pAvg = (pr + pg + pb) / 3;
      out.push({ code, name: info.name, hex: info.hex, r: pr, g: pg, b: pb, cr: pr - pAvg, cg: pg - pAvg, cb: pb - pAvg });
    }
    PAL_TABLE = out;
    return out;
  }

  function matchAscherColor(r, g, b) {
    const tbl = getPalTable();
    const avg = (r + g + b) / 3;
    const cr = r - avg, cg = g - avg, cb = b - avg;
    let bestCode = 'MB', bestName = 'Marrón medio', bestHex = '#945b32', bestD = Infinity;
    for (let i = 0; i < tbl.length; i++) {
      const p = tbl[i];
      const rm = (r + p.r) * 0.5;
      const dr = r - p.r, dg = g - p.g, db = b - p.b;
      const redmean = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      const dcr = cr - p.cr, dcg = cg - p.cg, dcb = cb - p.cb;
      const d = redmean * 0.65 + (dcr * dcr + dcg * dcg + dcb * dcb) * 3.4;
      if (d < bestD) {
        bestD = d;
        bestCode = p.code;
        bestName = p.name;
        bestHex = p.hex;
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

  // Estima el color real dominante del fondo (moda del histograma 3D 8×8×8 en el interior de la imagen)
  // Inmune a marcos oscuros, bandas de marcas de agua (ej. alamy/getty) o carteles externos!
  function estimateInteriorBgRgb(px, W, H) {
    const bins = new Uint32Array(512);
    const sumR = new Float64Array(512);
    const sumG = new Float64Array(512);
    const sumB = new Float64Array(512);
    const x0 = Math.floor(W * 0.14), x1 = Math.floor(W * 0.86);
    const y0 = Math.floor(H * 0.08), y1 = Math.floor(H * 0.78);
    let total = 0;
    for (let y = y0; y < y1; y += 2) {
      const ro = y * W;
      for (let x = x0; x < x1; x += 2) {
        const o = (ro + x) * 4;
        if (px[o + 3] < 80) continue;
        const r = px[o], g = px[o + 1], b = px[o + 2];
        const bi = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        bins[bi]++;
        sumR[bi] += r;
        sumG[bi] += g;
        sumB[bi] += b;
        total++;
      }
    }
    let bestBi = 0, bestCnt = 0;
    for (let i = 0; i < 512; i++) {
      if (bins[i] > bestCnt) { bestCnt = bins[i]; bestBi = i; }
    }
    const bgR = bestCnt ? sumR[bestBi] / bestCnt : 240;
    const bgG = bestCnt ? sumG[bestBi] / bestCnt : 240;
    const bgB = bestCnt ? sumB[bestBi] / bestCnt : 240;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    return { bgR, bgG, bgB, bgLum, bgShare: total ? bestCnt / total : 0 };
  }

  // Auto-ROI bidireccional contiguo:
  // - Caso A: tablero/vitrina oscura dentro de pared o cartel claro (ej. foto real de museo Huánuco)
  // - Caso B: lámina/tela/papel claro rodeado por bordes o franjas negras (ej. marcos, letterbox o barra watermark)
  // - Caso C: escena completa (oscura o clara) sin marcos externos
  function detectDisplayROI(px, lum, W, H, hasAlphaBg) {
    if (hasAlphaBg) {
      return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: false, boardLum: 255, bgR: 255, bgG: 255, bgB: 255, hasBoard: false };
    }

    const dom = estimateInteriorBgRgb(px, W, H);
    const domLum = dom.bgLum;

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

    const cx0 = Math.floor(W * 0.18), cx1 = Math.floor(W * 0.82);

    // Caso A: Tablero oscuro de museo (domLum < 88) rodeado por pared/cartel claro (outerLum > 130)
    if (domLum < 88 && outerLum > 130) {
      const darkThresh = Math.min(92, domLum + 46);
      let seedY = Math.floor(H * 0.35), bestRowDark = 0;
      for (let y = Math.floor(H * 0.12); y < Math.floor(H * 0.65); y += 2) {
        let dc = 0;
        const ro = y * W;
        for (let x = cx0; x < cx1; x++) if (lum[ro + x] < darkThresh) dc++;
        const frac = dc / Math.max(1, cx1 - cx0);
        if (frac > bestRowDark) { bestRowDark = frac; seedY = y; }
      }
      if (bestRowDark > 0.38) {
        let y0 = seedY, y1 = seedY, gap = 0;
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
            bgR: dom.bgR, bgG: dom.bgG, bgB: dom.bgB,
            hasBoard: true
          };
        }
      }
    }

    // Caso B: Fondo claro / papel / tela (domLum >= 120) con marcos o bandas oscuras externas (letterbox / watermark)
    if (domLum >= 120) {
      const bgNear = (o) => {
        const dr = px[o] - dom.bgR, dg = px[o + 1] - dom.bgG, db = px[o + 2] - dom.bgB;
        return (dr * dr + dg * dg + db * db) < 42 * 42;
      };
      // Recortar columnas/filas externas donde dominan bandas oscuras/marcos (sin bgNear)
      const isRowCanvas = (y) => {
        let near = 0, dark = 0;
        const ro = y * W;
        for (let x = cx0; x < cx1; x += 2) {
          const idx = ro + x;
          if (bgNear(idx * 4)) near++;
          if (lum[idx] < 65) dark++;
        }
        const tot = Math.max(1, (cx1 - cx0) / 2);
        return (near / tot) > 0.22 || (dark / tot) < 0.60;
      };
      const isColCanvas = (x, yA, yB) => {
        let near = 0, dark = 0, tot = 0;
        for (let y = yA; y <= yB; y += 2) {
          const idx = y * W + x;
          if (bgNear(idx * 4)) near++;
          if (lum[idx] < 65) dark++;
          tot++;
        }
        return (near / Math.max(1, tot)) > 0.22 || (dark / Math.max(1, tot)) < 0.60;
      };

      const midY = Math.floor(H * 0.42);
      let y0 = midY, y1 = midY;
      while (y0 > 0 && isRowCanvas(y0 - 1)) y0--;
      while (y1 < H - 1 && isRowCanvas(y1 + 1)) y1++;

      const midX = Math.floor(W * 0.50);
      let x0 = midX, x1 = midX;
      while (x0 > 0 && isColCanvas(x0 - 1, y0, y1)) x0--;
      while (x1 < W - 1 && isColCanvas(x1 + 1, y0, y1)) x1++;

      const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
      const trimmed = (x0 > 4 || x1 < W - 5 || y0 > 4 || y1 < H - 5);
      if (trimmed && rw > W * 0.40 && rh > H * 0.40) {
        // Pequeño margen interno para evitar filos coloreados de marco (ej. borde rojo/negro de tarjetas)
        const padX = Math.max(4, Math.round(rw * 0.025));
        const padY = Math.max(2, Math.round(rh * 0.015));
        return {
          x0: clamp(x0 + padX, 0, W - 2),
          y0: clamp(y0 + (y0 > 4 ? padY : 0), 0, H - 2),
          x1: clamp(x1 - padX, 1, W - 1),
          y1: clamp(y1 - (y1 < H - 5 ? padY : 0), 1, H - 1),
          isDarkBoard: false,
          boardLum: domLum,
          bgR: dom.bgR, bgG: dom.bgG, bgB: dom.bgB,
          hasBoard: true
        };
      }
    }

    // Caso C: Fondo oscuro uniforme en toda la foto
    if (domLum < 88 && outerLum < 105) {
      return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: true, boardLum: domLum, bgR: dom.bgR, bgG: dom.bgG, bgB: dom.bgB, hasBoard: false };
    }

    return { x0: 0, y0: 0, x1: W - 1, y1: H - 1, isDarkBoard: false, boardLum: domLum, bgR: dom.bgR, bgG: dom.bgG, bgB: dom.bgB, hasBoard: false };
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
   * Analiza cualquier imagen (foto real de museo en fondo oscuro o claro, close-up, ilustración, PNG transparente):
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

    // 2. Detectar ROI bidireccional y color dominante real del fondo
    const roi = detectDisplayROI(px, lum, W, H, hasAlphaBg);
    const rw = roi.x1 - roi.x0 + 1;
    const rh = roi.y1 - roi.y0 + 1;

    // 3. Segmentación adaptativa de fibras + señal de contraste 1D unificada
    const fg = new Uint8Array(rw * rh);
    const contrast = new Float32Array(rw * rh);
    let fgTotal = 0;

    if (hasAlphaBg) {
      for (let y = 0; y < rh; y++) {
        const sRow = (roi.y0 + y) * W + roi.x0;
        const dRow = y * rw;
        for (let x = 0; x < rw; x++) {
          const a = px[(sRow + x) * 4 + 3];
          if (a > 95) { fg[dRow + x] = 1; contrast[dRow + x] = a; fgTotal++; }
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
          contrast[dRow + x] = Math.max(0, L - roi.boardLum);
          if (L > globThresh || (L > lm + 18 && L > roi.boardLum + 16)) {
            fg[dRow + x] = 1;
            fgTotal++;
          }
        }
      }
    } else {
      // Fondo claro / papel / lino / mesa de museo: usar la MODA REAL del interior (bgR, bgG, bgB)!
      const bgR = roi.bgR, bgG = roi.bgG, bgB = roi.bgB, bgL = roi.boardLum;
      const satObj = buildIntegral(lum, roi.x0, roi.y0, rw, rh, W);
      const rad = Math.max(10, Math.round(rw * 0.045));
      for (let y = 0; y < rh; y++) {
        const sRow = (roi.y0 + y) * W + roi.x0;
        const dRow = y * rw;
        for (let x = 0; x < rw; x++) {
          const o = (sRow + x) * 4;
          const dr = px[o] - bgR, dg = px[o + 1] - bgG, db = px[o + 2] - bgB;
          const dCol = Math.sqrt(dr * dr + dg * dg + db * db);
          const L = lum[sRow + x];
          const lm = localMean(satObj, x, y, rad, rw, rh);
          const cVal = dCol * 0.65 + Math.max(0, bgL - L) * 0.55;
          contrast[dRow + x] = cVal;
          if (px[o + 3] > 95 && (dCol > 34 || L < lm - 22)) {
            fg[dRow + x] = 1;
            fgTotal++;
          }
        }
      }
    }

    const fgRatio = fgTotal / (rw * rh);

    // 4. Detectar Cuerda Principal Horizontal (barra superior) O cortina de cuerdas entrando por el borde superior (primer plano)
    const yS0 = Math.floor(rh * 0.01), yS1 = Math.floor(rh * 0.34);
    let bestBarY = Math.floor(rh * 0.06), bestBarScore = 0, bestBarSpan = 0, bestBarFill = 0;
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
      if (sc > bestBarScore) { bestBarScore = sc; bestBarY = y; bestBarSpan = span; bestBarFill = fill; }
    }

    // Detectar si las cuerdas ya arrancan separadas desde el mismo borde superior (foto en primer plano / recorte sin barra)
    let topRowRuns = 0;
    {
      const ro0 = Math.min(rh - 1, 2) * rw;
      let inR = false, rStart = 0;
      for (let x = 1; x < rw - 1; x++) {
        if (fg[ro0 + x] && !inR) { inR = true; rStart = x; }
        else if (!fg[ro0 + x] && inR) {
          inR = false;
          if ((x - rStart) >= 2 && (x - rStart) <= rw * 0.14) topRowRuns++;
        }
      }
    }
    const isTopCroppedCurtain = topRowRuns >= 5 && bestBarFill < 0.55;
    const bodyTopY = isTopCroppedCurtain
      ? 2
      : Math.min(Math.floor(rh * 0.40), bestBarY + Math.max(8, Math.round(rh * 0.045)));
    const bodyBotY = Math.floor(rh * 0.97);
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

    // 6. Extractor unificado de candidatos de cuerda por fila:
    // - Fotos reales en tablero oscuro O fondo claro/papel/lino: crestas 1D sobre contrast[y, x] (separa cuerdas pegadas!).
    // - PNG transparente con contornos suaves: runs de primer plano + división por valles internos.
    const rowSigBuf = new Float32Array(rw);
    const maxSingleCordW = Math.max(22, Math.round(rw * 0.11));

    function extractRowCandidates(y) {
      const ro = y * rw;
      const gRow = (roi.y0 + y) * W + roi.x0;

      if (!hasAlphaBg) {
        rowSigBuf[0] = contrast[ro];
        rowSigBuf[rw - 1] = contrast[ro + rw - 1];
        for (let x = 1; x < rw - 1; x++) {
          rowSigBuf[x] = (contrast[ro + x - 1] + 2 * contrast[ro + x] + contrast[ro + x + 1]) * 0.25;
        }
        const peaks = [];
        const minSig = roi.isDarkBoard ? 34 : 30;
        const minProm = roi.isDarkBoard ? 10 : 12;
        for (let x = 2; x < rw - 2; x++) {
          if (!fg[ro + x]) continue;
          const S = rowSigBuf[x];
          if (S < minSig) continue;
          if (S >= rowSigBuf[x - 1] && S > rowSigBuf[x + 1]) {
            let minLeft = S, minRight = S;
            const win = roi.isDarkBoard ? 4 : 6;
            for (let k = 1; k <= win; k++) {
              if (x - k >= 0 && rowSigBuf[x - k] < minLeft) minLeft = rowSigBuf[x - k];
              if (x + k < rw && rowSigBuf[x + k] < minRight) minRight = rowSigBuf[x + k];
            }
            const prom = S - Math.max(minLeft, minRight);
            if (prom >= minProm) {
              let s = x, e = x;
              const halfS = S * 0.45;
              while (s > 1 && fg[ro + s - 1] && rowSigBuf[s - 1] >= halfS && rowSigBuf[s - 1] <= rowSigBuf[s] + 4) {
                s--;
                if (x - s > maxSingleCordW) break;
              }
              while (e < rw - 2 && fg[ro + e + 1] && rowSigBuf[e + 1] >= halfS && rowSigBuf[e + 1] <= rowSigBuf[e] + 4) {
                e++;
                if (e - x > maxSingleCordW) break;
              }
              const w = e - s + 1;
              if (w >= 2 && w <= maxSingleCordW) {
                const prev = peaks[peaks.length - 1];
                const minSep = roi.isDarkBoard ? 3 : 5;
                if (prev && (x - prev.mid) < minSep) {
                  if (S > prev.peakL) peaks[peaks.length - 1] = { s, e, mid: x, w, peakL: S };
                } else {
                  peaks.push({ s, e, mid: x, w, peakL: S });
                }
              }
            }
          }
        }
        return peaks;
      }

      // PNG transparente: runs + división por valles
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
        if (r.w <= maxSingleCordW) { out.push(r); continue; }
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

    const stepY = 2;
    const rowCandidates = new Map();
    const rowYList = [];
    for (let y = bodyTopY; y <= bodyBotY; y += stepY) {
      rowCandidates.set(y, extractRowCandidates(y));
      rowYList.push(y);
    }

    function measurePointFeatures(y, cx, candW) {
      const ro = y * rw;
      const ix = clamp(Math.round(cx), 1, rw - 2);
      let lf = ix, rf = ix;
      while (lf > Math.max(0, ix - 11) && fg[ro + lf - 1]) lf--;
      while (rf < Math.min(rw - 1, ix + 11) && fg[ro + rf + 1]) rf++;
      const fgW = rf - lf + 1;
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
        fgW: Math.min(fgW, Math.max(candW * 2.4, 16)),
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
          const maxShift = Math.max(4.5, Math.min(11, seedRun.w * 1.25));
          let best = null, bestD = Infinity;
          for (const r of cands) {
            const d = Math.abs(r.mid - predX);
            if (d < bestD && d <= maxShift) { bestD = d; best = r; }
          }
          if (best) {
            const dx = best.mid - cx;
            vx = clamp(dx * 0.42 + vx * 0.58, -2.5, 2.5);
            cx = best.mid;
            misses = 0;
            const feat = measurePointFeatures(y, best.mid, best.w);
            pts.push({ y, x: best.mid, s: best.s, e: best.e, ...feat });
          } else {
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

    const seedFracs = [0.46, 0.34, 0.58, 0.22, 0.12];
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
        if (spanH < bodyH * 0.26) continue;
        if (yMin > bodyTopY + bodyH * 0.34) continue;

        let totalAbsDx = 0;
        for (let k = 1; k < pts.length; k++) totalAbsDx += Math.abs(pts[k].x - pts[k - 1].x);
        const meanSlope = totalAbsDx / Math.max(1, spanH);
        if (meanSlope > 0.45) continue;

        const ovStart = Math.floor(pts.length * 0.25);
        let overlap = 0, ovTotal = 0;
        for (let k = ovStart; k < pts.length; k++) {
          const px0 = clamp(Math.round(pts[k].x), 0, rw - 1);
          if (visitedMask[pts[k].y * rw + px0]) overlap++;
          ovTotal++;
        }
        if (ovTotal > 0 && overlap / ovTotal > 0.35) continue;

        for (let k = ovStart; k < pts.length; k++) {
          const p = pts[k];
          const rad = Math.max(1, Math.min(3, Math.floor(p.w * 0.4)));
          const a = clamp(Math.round(p.x) - rad, 0, rw - 1);
          const b = clamp(Math.round(p.x) + rad, 0, rw - 1);
          for (let xx = a; xx <= b; xx++) visitedMask[p.y * rw + xx] = 1;
        }
        trackedCords.push(pts);
      }
    }

    if (trackedCords.length >= 6) {
      const lens = trackedCords.map(pts => pts[pts.length - 1].y - pts[0].y);
      const medLen = median(lens);
      for (let i = trackedCords.length - 1; i >= 0; i--) {
        if (lens[i] < medLen * 0.45) trackedCords.splice(i, 1);
      }
    }

    const cordMidX = pts => {
      const a = Math.floor(pts.length * 0.30), b = Math.max(a + 1, Math.floor(pts.length * 0.72));
      return median(pts.slice(a, b).map(p => p.x));
    };
    trackedCords.sort((a, b) => cordMidX(a) - cordMidX(b));

    // 7. Para cada cuerda: nudos híbridos (ensanchamiento + textura |Gy|) y color Ascher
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

      const smW = smooth1D(Float32Array.from(wArr), 2);
      const smFgW = smooth1D(Float32Array.from(fgWArr), 2);
      const smGy = smooth1D(Float32Array.from(gyArr), 2);
      const knotSig = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const wExc = Math.max(0, smW[i] / baseW - 1.0);
        const fgExc = Math.max(0, smFgW[i] / baseFgW - 1.0);
        const gyExc = Math.max(0, smGy[i] / baseGy - 1.0);
        if (roi.isDarkBoard) {
          knotSig[i] = (gyExc > 0.20 || wExc > 0.48)
            ? (0.42 * Math.min(1.6, Math.max(wExc, fgExc * 0.45)) + 0.58 * gyExc)
            : 0;
        } else if (!hasAlphaBg) {
          knotSig[i] = 0.55 * Math.max(wExc, fgExc * 0.75) + 0.45 * gyExc;
        } else {
          knotSig[i] = 0.75 * wExc + 0.25 * gyExc;
        }
      }

      // Zona de exclusión arqueológica (Ascher/OKR):
      // En fotos reales de khipus (tablero oscuro), el 20% inferior corresponde al nudo de remate terminal
      // (tope anti-deshilachado) y borla — NO son nudos numéricos de unidades (1s)!
      const minKnotIdx = Math.max(2, Math.floor(pts.length * (roi.isDarkBoard ? 0.14 : (isTopCroppedCurtain ? 0.03 : 0.07))));
      const maxKnotIdx = Math.floor(pts.length * (roi.isDarkBoard ? 0.80 : 0.88));
      const hiThresh = roi.isDarkBoard ? 0.38 : (hasAlphaBg ? 0.28 : 0.34);
      const loThresh = roi.isDarkBoard ? 0.19 : (hasAlphaBg ? 0.14 : 0.17);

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
            const midI = Math.floor((bStart + bEnd) / 2);
            const uPos = (pts[midI].y - yStart) / cordLen;
            // En banda inferior (1s reales en fotos de museo), exigir volumen real para descartar remates pequeños
            const minH = (roi.isDarkBoard && uPos >= 0.58)
              ? Math.max(8, baseW * 2.2)
              : Math.max(4, baseW * 0.9);
            if (bH >= minH && bPeakSig >= hiThresh * 1.06) {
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

      let hundreds = 0, tens = 0, units = 0;
      const knotsDecoded = [];
      const unitStepH = roi.isDarkBoard ? Math.max(6.5, baseW * 2.1) : Math.max(5.5, baseW * 1.45);
      const u100Max = roi.isDarkBoard ? 0.34 : 0.36;
      const u10Max = roi.isDarkBoard ? 0.58 : 0.68;
      for (const kb of knotBulges) {
        if (kb.u < u100Max) {
          const estCount = clamp(Math.round(kb.height / unitStepH), 1, 9);
          hundreds = Math.min(9, hundreds + estCount);
          knotsDecoded.push({ ...kb, band: '100s', kind: estCount >= 2 ? `S×${estCount}` : 'S', count: estCount, val: estCount * 100 });
        } else if (kb.u < u10Max) {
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

    // 8. Subgrupos físicos por espaciado horizontal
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

    // 9. VALIDACIÓN ESTRUCTURAL ESTRICTA (fotos oscuras, fondos claros/lino, close-ups en cortina y gráficos; rechaza ajenas)
    const nCords = detectedCords.length;
    const totalKnotsDetected = detectedCords.reduce((s, c) => s + c.knots.length, 0);
    const avgLenRatio = nCords ? detectedCords.reduce((s, c) => s + c.lengthRatio, 0) / nCords : 0;

    const topAnchorLimit = roi.y0 + bodyTopY + bodyH * 0.16;
    const topAnchoredCount = detectedCords.filter(c => c.yStart <= topAnchorLimit).length;
    const topAnchorRatio = nCords ? topAnchoredCount / nCords : 0;

    const croppedArrayOk = isTopCroppedCurtain && nCords >= 5 && topAnchorRatio >= 0.72 && verticalAnisotropy >= 0.60 && totalKnotsDetected >= 3;
    const cBar = croppedArrayOk
      ? 0.88
      : clamp((bestBarSpan - 0.25) / 0.45, 0, 1) * (bestBarScore > 0.22 ? 1 : 0.45);
    const cCords = nCords >= 4 ? clamp((nCords - 2) / 6, 0.48, 1) : (nCords === 3 ? 0.36 : 0);
    const cVert = clamp((verticalAnisotropy - 0.50) / 0.18, 0, 1);
    const cKnots = totalKnotsDetected >= 2 ? clamp(totalKnotsDetected / Math.max(3, nCords * 0.55), 0.35, 1) : 0;
    const cClean = (fgRatio > 0.03 && fgRatio < 0.72) ? 1 : 0.25;
    const cAnchor = clamp((topAnchorRatio - 0.35) / 0.45, 0, 1);

    let confidence = Math.round(100 * (0.22 * cBar + 0.30 * cCords + 0.16 * cVert + 0.14 * cKnots + 0.10 * cAnchor + 0.08 * cClean));
    const isKhipu = nCords >= 3 && cBar >= 0.35 && cVert >= 0.25 && cAnchor >= 0.35 && cClean >= 0.5 && confidence >= 54;
    if (!isKhipu) confidence = Math.min(confidence, 44);

    const checks = [
      { label: roi.hasBoard ? 'Soporte/lámina aislado automáticamente (ROI)' : 'Separación figura / fondo legible', ok: cClean >= 0.5, val: roi.hasBoard ? `ROI ${rw}×${rh}px (${Math.round(fgRatio * 100)}%)` : `${Math.round(fgRatio * 100)}% área` },
      { label: croppedArrayOk ? 'Cortina superior de cuerdas (primer plano)' : 'Cuerda principal superior (barra de suspensión)', ok: cBar >= 0.35, val: croppedArrayOk ? `${topAnchoredCount} fibras en borde sup.` : `${Math.round(bestBarSpan * 100)}% ancho` },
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
      engineVersion: 'CV v4 (Moda RGB + Auto-ROI + Crestas)',
      width: W,
      height: H,
      natW,
      natH,
      barY: roi.y0 + (isTopCroppedCurtain ? 4 : bestBarY),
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
    const isDarkMuseum = !!(r && r.isDarkBoard);
    const bandLines = isDarkMuseum
      ? [['100s', 0.22], ['10s', 0.44], ['1s', 0.68]]
      : [['100s', 0.22], ['10s', 0.52], ['1s', 0.78]];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1;
    bandLines.forEach(([lbl, u]) => {
      const y = analysis.bodyTopY + bodyH * u;
      ctx.beginPath(); ctx.moveTo(xL, y); ctx.lineTo(xR, y); ctx.stroke();
      ctx.fillStyle = 'rgba(20,14,10,0.78)';
      ctx.fillRect(xL, y - 11, 28, 12);
      ctx.fillStyle = '#f5c542';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillText(lbl, xL + 3, y - 2);
    });
    if (isDarkMuseum) {
      const yRem = analysis.bodyTopY + bodyH * 0.80;
      ctx.strokeStyle = 'rgba(224, 122, 95, 0.45)';
      ctx.beginPath(); ctx.moveTo(xL, yRem); ctx.lineTo(xR, yRem); ctx.stroke();
      ctx.fillStyle = 'rgba(20,14,10,0.82)';
      ctx.fillRect(xL, yRem - 11, 108, 12);
      ctx.fillStyle = '#ff9e82';
      ctx.font = '700 8px ui-monospace, monospace';
      ctx.fillText('REMATE (no cuenta)', xL + 3, yRem - 2);
    }
    ctx.setLineDash([]);

    const dense = analysis.cords.length > 16;
    analysis.cords.forEach((c, idx) => {
      ctx.strokeStyle = 'rgba(82, 183, 136, 0.82)';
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
