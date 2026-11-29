// Motor KhipuMatch multi-modelo auditable (0 imputación de nulos + 1,000 permutaciones Monte Carlo):
// Optimizado con buffers tipados reutilizables (0 asignaciones por permutación, resultados 100% bit-a-bit idénticos).
// - mode: 'consensus'   -> Consenso Dual (50% Fórmula Lineal Oficial + 50% Fórmula Exponencial/ANOVA)
// - mode: 'linear'      -> Fórmula Lineal (51.55% bipartición · 25.77% cierre · G=6 · M=100 L1 · R Ascher)
// - mode: 'exponential' -> Fórmula Exponencial + ANOVA η² + Coseno (modelo original KhipuMatch)
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  // Perfil de referencia: Modelo Etnohistórico Huánuco (QU10001)
  const HUANUCO_REF = {
    N: 26,
    total: 4028,
    values: [
      400, 400, 150, 150, 200, 200, // estatal (1..6) = 1500 (37.24%)
      120, 60, 120, 60, 400, 40, 240, 40, 40, 40, 60, 40, 40, 40, 40, // local (7..21) = 1380 (34.26%)
      68, 40, 40, // fuera_del_resumen (22..24) = 148 (3.67%)
      500, 500 // cierre dual (25..26) = 1000 (24.83%)
    ],
    H_OPEN: 1500 / 4028,
    H_MID: 1528 / 4028,
    H_CLOSE: 1000 / 4028,
    H_DUAL_RATIO: 1500 / 3028,
    H_COLOR_CONT: 0.48,
    H_GROUPS: 4,
    H_UNIQ_COLORS: 6,
    LIN_P_EST: 51.55,
    LIN_P_CIERRE: 25.77,
    LIN_G_REF: 6,
    LIN_R_REF: 16 / 27
  };

  function resampleRef(arr, M = 26) {
    const n = arr.length;
    const out = new Float64Array(M);
    if (n === 0) return out;
    if (n === 1) { out.fill(arr[0]); return out; }
    for (let j = 0; j < M; j++) {
      const pos = (j / (M - 1)) * (n - 1);
      const lo = Math.floor(pos);
      const hi = Math.min(n - 1, lo + 1);
      const t = pos - lo;
      out[j] = arr[lo] * (1 - t) + arr[hi] * t;
    }
    return out;
  }

  function cumProfileRef(vals) {
    const valid = vals.filter(v => v !== null);
    const total = valid.reduce((a, b) => a + b, 0);
    const out = new Float64Array(100);
    if (total <= 0 || valid.length < 2) return out;
    const cum = new Float64Array(valid.length);
    let acc = 0;
    for (let i = 0; i < valid.length; i++) { acc += valid[i]; cum[i] = acc / total; }
    const last = valid.length - 1;
    for (let i = 0; i < 100; i++) {
      const pos = (i / 99) * last;
      const lo = Math.floor(pos);
      const hi = lo < last ? lo + 1 : last;
      const t = pos - lo;
      out[i] = cum[lo] * (1 - t) + cum[hi] * t;
    }
    return out;
  }

  const hProfile26 = resampleRef(HUANUCO_REF.values.map(v => v / HUANUCO_REF.total), 26);
  let hProfNorm = 0;
  for (let i = 0; i < 26; i++) hProfNorm += hProfile26[i] * hProfile26[i];
  hProfNorm = Math.sqrt(hProfNorm);
  const hCum100 = cumProfileRef(HUANUCO_REF.values);

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // Buffers de trabajo reutilizables (crecen solo si aparece un quipu más grande -> 0 GC en el bucle Monte Carlo)
  let bufValidProps = new Float64Array(256);
  let bufCum = new Float64Array(256);
  let bufGSums = new Float64Array(128);
  let bufGCnts = new Int32Array(128);

  function ensureBuffers(n, nGroups) {
    if (n > bufValidProps.length) {
      const sz = Math.max(n, bufValidProps.length * 2);
      bufValidProps = new Float64Array(sz);
      bufCum = new Float64Array(sz);
    }
    if (nGroups > bufGSums.length) {
      const sz = Math.max(nGroups, bufGSums.length * 2);
      bufGSums = new Float64Array(sz);
      bufGCnts = new Int32Array(sz);
    }
  }

  /**
   * Evaluación rápida sin asignaciones para el Modelo Exponencial + ANOVA η² + Coseno (45% / 45% / 10%).
   * Matemáticamente idéntico a la versión original sobre (vals, colIds, isComp, gIdx).
   */
  function evalExponentialFast(vals, colIds, isComp, gIdx, ctx, outDetails) {
    const n = ctx.n;
    const total = ctx.total;
    const validCount = ctx.validCount;
    if (total <= 0 || validCount < 8) {
      if (outDetails) { outDetails.total = 0; outDetails.num = 0; outDetails.phys = 0; outDetails.col = 0; }
      return 0;
    }

    const openEnd = ctx.openEnd;
    const bodyEnd = ctx.bodyEnd;
    const nGroups = ctx.nGroups;

    let sOpen = 0, cOpen = 0, sMid = 0, cMid = 0, sClose = 0, cClose = 0;
    let vpLen = 0;
    const invTotal = 1 / total;

    for (let g = 0; g < nGroups; g++) { bufGSums[g] = 0; bufGCnts[g] = 0; }

    for (let i = 0; i < n; i++) {
      const v = vals[i];
      if (v === null) continue;
      if (i < openEnd) { sOpen += v; cOpen++; }
      else if (i < bodyEnd) { sMid += v; cMid++; }
      else { sClose += v; cClose++; }

      const prop = v * invTotal;
      bufValidProps[vpLen++] = prop;
      const gi = gIdx[i];
      bufGSums[gi] += prop;
      bufGCnts[gi]++;
    }

    const pClose = sClose * invTotal;
    const bodyTotal = sOpen + sMid;

    // 1. Arquitectura Numérica (45%)
    const dualRatio = bodyTotal > 0 ? sOpen / bodyTotal : 0;
    const dualBalanceScore = Math.exp(-Math.abs(dualRatio - HUANUCO_REF.H_DUAL_RATIO) / 0.18);

    const meanOpen = cOpen > 0 ? sOpen / cOpen : 0;
    const meanMid = cMid > 0 ? sMid / cMid : 0;
    const meanClose = cClose > 0 ? sClose / cClose : 0;
    const meanBody = (cOpen + cMid) > 0 ? bodyTotal / (cOpen + cMid) : 0;

    const openDensityScore = (meanOpen > meanMid && meanMid > 0)
      ? Math.min(1, 0.5 + 0.5 * Math.min(1, (meanOpen / meanMid - 1) / 1.5))
      : 0.35 * (meanMid > 0 ? Math.min(1, meanOpen / meanMid) : 0);

    const closeWeightScore = Math.exp(-Math.abs(pClose - HUANUCO_REF.H_CLOSE) / 0.13);
    const closeHierarchyScore = (meanClose > meanBody && meanBody > 0)
      ? Math.min(1, 0.4 + 0.6 * Math.min(1, (meanClose / meanBody - 1) / 2.5))
      : 0.25 * (meanBody > 0 ? Math.min(1, meanClose / meanBody) : 0);

    const numScore = 45 * (
      0.30 * dualBalanceScore +
      0.20 * openDensityScore +
      0.30 * closeWeightScore +
      0.20 * closeHierarchyScore
    );

    // 2. Estructura Física (45%): ANOVA η² + similitud coseno con perfil remuestreado a 26
    const grandMean = 1 / vpLen;
    let ssTotal = 0;
    for (let i = 0; i < vpLen; i++) {
      const d = bufValidProps[i] - grandMean;
      ssTotal += d * d;
    }
    let ssBetween = 0, activeGroups = 0;
    for (let g = 0; g < nGroups; g++) {
      const cnt = bufGCnts[g];
      if (cnt > 0) {
        activeGroups++;
        const gm = bufGSums[g] / cnt;
        const d = gm - grandMean;
        ssBetween += cnt * d * d;
      }
    }
    const etaSq = (ssTotal > 0 && activeGroups > 1 && activeGroups < vpLen)
      ? Math.min(1, ssBetween / ssTotal)
      : 0;

    let dot = 0, na = 0;
    const lastVp = vpLen - 1;
    for (let j = 0; j < 26; j++) {
      const pos = (j / 25) * lastVp;
      const lo = pos | 0;
      const hi = lo < lastVp ? lo + 1 : lastVp;
      const t = pos - lo;
      const pVal = bufValidProps[lo] * (1 - t) + bufValidProps[hi] * t;
      dot += pVal * hProfile26[j];
      na += pVal * pVal;
    }
    const seqSim = (na > 0 && hProfNorm > 0) ? dot / (Math.sqrt(na) * hProfNorm) : 0;

    const physScore = 45 * (
      ctx.expStaticPhysPart +
      0.20 * etaSq +
      0.30 * seqSim
    );

    // 3. Patrón Cromático Ascher (10%)
    let sameCol = 0, colPairs = 0;
    for (let i = 1; i < n; i++) {
      const ci = colIds[i], cp = colIds[i - 1];
      if (ci && cp) {
        colPairs++;
        if (ci === cp) sameCol++;
      }
    }
    const colCont = colPairs > 0 ? sameCol / colPairs : 0;
    const colContScore = Math.exp(-Math.abs(colCont - HUANUCO_REF.H_COLOR_CONT) / 0.30);

    let compBoundary = 0;
    if (ctx.hasCompound) {
      for (let i = 0; i < openEnd; i++) { if (isComp[i]) { compBoundary += 0.5; break; } }
      for (let i = bodyEnd; i < n; i++) { if (isComp[i]) { compBoundary += 0.5; break; } }
    }

    const colScore = 10 * (
      ctx.expStaticPalPart +
      0.25 * (ctx.hasCompound ? (0.4 + 0.6 * compBoundary) : 0.2) +
      0.40 * colContScore
    );

    const totalScore = numScore + physScore + colScore;
    if (outDetails) {
      outDetails.total = totalScore;
      outDetails.num = numScore;
      outDetails.phys = physScore;
      outDetails.col = colScore;
      outDetails.pOpen = sOpen * invTotal;
      outDetails.pMid = sMid * invTotal;
      outDetails.pClose = pClose;
      outDetails.dualRatio = dualRatio;
      outDetails.seqSim = seqSim;
      outDetails.colCont = colCont;
    }
    return totalScore;
  }

  /**
   * Evaluación rápida sin asignaciones para el Modelo Lineal Oficial (45% / 45% / 10%).
   */
  function evalLinearFast(vals, colIds, gIdx, ctx, outDetails) {
    const n = ctx.n;
    const total = ctx.total;
    if (total <= 0) {
      if (outDetails) { outDetails.total = 0; outDetails.num = 0; outDetails.phys = 0; outDetails.col = 0; }
      return 0;
    }

    const lastG = ctx.lastGIdx;
    const nBody = ctx.nBody;
    const halfBody = nBody >= 2 ? (nBody >> 1) : 0;
    const halfAll = n >> 1;

    let sCierreSum = 0, sEstBody = 0, seenBody = 0, sEstAll = 0;
    let acc = 0, validLen = 0;
    const invTotal = 1 / total;

    for (let i = 0; i < n; i++) {
      const v = vals[i];
      const isLast = gIdx[i] === lastG;
      if (isLast) {
        if (v !== null) sCierreSum += v;
      } else {
        if (seenBody < halfBody && v !== null) sEstBody += v;
        seenBody++;
      }
      if (v !== null) {
        if (i < halfAll) sEstAll += v;
        acc += v;
        bufCum[validLen++] = acc * invTotal;
      }
    }

    const pCierrePct = (sCierreSum * invTotal) * 100;
    const sCierre = Math.max(0, 1 - Math.abs(pCierrePct - HUANUCO_REF.LIN_P_CIERRE) / HUANUCO_REF.LIN_P_CIERRE) * 100;

    const bodyTotal = total - sCierreSum;
    const pEstPct = (bodyTotal > 0 && nBody >= 2)
      ? (sEstBody / bodyTotal) * 100
      : (sEstAll * invTotal) * 100;
    const sBip = Math.max(0, 1 - Math.abs(pEstPct - HUANUCO_REF.LIN_P_EST) / HUANUCO_REF.LIN_P_EST) * 100;
    const sNumPct = (sBip + sCierre) * 0.5;

    // Similitud de secuencia ordinal acumulada M=100 (L1) sin asignar buffers
    let l1 = 0;
    if (validLen >= 2) {
      const last = validLen - 1;
      for (let i = 0; i < 100; i++) {
        const pos = (i / 99) * last;
        const lo = pos | 0;
        const hi = lo < last ? lo + 1 : last;
        const t = pos - lo;
        const qVal = bufCum[lo] * (1 - t) + bufCum[hi] * t;
        l1 += Math.abs(hCum100[i] - qVal);
      }
    } else {
      for (let i = 0; i < 100; i++) l1 += hCum100[i];
    }
    const sOrdinal = Math.max(0, 1 - l1 / 100) * 100;
    const sPosPct = (ctx.sGrupos + sOrdinal) * 0.5;

    // Tasa de alternancia cromática R = cambios / (N - 1)
    let changes = 0, pairs = 0;
    for (let i = 1; i < n; i++) {
      const ci = colIds[i], cp = colIds[i - 1];
      if (ci && cp) {
        pairs++;
        if (ci !== cp) changes++;
      }
    }
    const rCand = pairs > 0 ? changes / pairs : 0;
    const sColPct = Math.max(0, 1 - Math.abs(rCand - HUANUCO_REF.LIN_R_REF) / HUANUCO_REF.LIN_R_REF) * 100;

    const num = 0.45 * sNumPct;
    const phys = 0.45 * sPosPct;
    const col = 0.10 * sColPct;
    const totalScore = num + phys + col;

    if (outDetails) {
      outDetails.total = totalScore;
      outDetails.num = num;
      outDetails.phys = phys;
      outDetails.col = col;
      outDetails.pClose = pCierrePct / 100;
      outDetails.dualRatio = pEstPct / 100;
      outDetails.seqSim = sOrdinal / 100;
      outDetails.colCont = 1 - rCand;
    }
    return totalScore;
  }

  /**
   * Ejecuta todo el pipeline KhipuMatch sobre el corpus cargado en `state`.
   * Soporta bandas progresivas de cuerdas principales (ej. 0-50, 0-100, ... 0-600 o 10-85 oficial).
   */
  function runKhipuMatch(state, options = {}) {
    const nPerm = options.permutations || 1000;
    const seed = options.seed || 20261127;
    const mode = options.mode || 'consensus'; // 'consensus' | 'linear' | 'exponential'
    const minCords = options.minCords != null ? options.minCords : 10;
    const maxCords = options.maxCords != null ? options.maxCords : 85;
    const minIntegrity = options.minIntegrity != null ? options.minIntegrity : 0.85;
    const c = state.colIdx;

    const totalQuipus = state.quList.length;
    let inBandCount = 0;
    const results = [];

    const linOut = {};
    const expOut = {};

    for (const qu of state.quList) {
      const rowIdxs = state.quMap.get(qu) || [];
      const n = rowIdxs.length;
      if (n < minCords || n > maxCords) continue;
      inBandCount++;

      const rows = new Array(n);
      let withVal = 0;
      for (let i = 0; i < n; i++) {
        const r = state.rows[rowIdxs[i]];
        rows[i] = r;
        const v = r[c.valor];
        if (v !== '' && v != null && !isNaN(Number(v))) withVal++;
      }
      const integrity = withVal / n;
      if (integrity < minIntegrity || n < 2 || withVal < 2) continue;

      rows.sort((a, b) =>
        (a[c.codigo_kh] || '').localeCompare(b[c.codigo_kh] || '') ||
        (Number(a[c.posicion]) || 0) - (Number(b[c.posicion]) || 0) ||
        (a[c.cuerda_uid] || '').localeCompare(b[c.cuerda_uid] || '')
      );

      // Codificación numérica compacta (una sola vez por ficha -> cero Map/String/Regex en 1,000 permutaciones)
      const vals = new Array(n);
      const colIds = new Int32Array(n);
      const isComp = new Uint8Array(n);
      const gIdx = new Int32Array(n);
      const colDict = new Map();
      const gDict = new Map();
      let nextColId = 1, nextGId = 0;
      let totalVal = 0, hasCompound = false, monoOk = 0, prevPos = 0;

      for (let i = 0; i < n; i++) {
        const r = rows[i];
        const rawV = r[c.valor];
        if (rawV === '' || rawV == null || isNaN(Number(rawV))) {
          vals[i] = null;
        } else {
          const nv = Number(rawV);
          vals[i] = nv;
          totalVal += nv;
        }

        const colStr = r[c.color] || '';
        if (colStr) {
          let cid = colDict.get(colStr);
          if (!cid) { cid = nextColId++; colDict.set(colStr, cid); }
          colIds[i] = cid;
          if (/[:|*-]/.test(colStr)) { isComp[i] = 1; hasCompound = true; }
        }

        const gStr = r[c.grupo_uid] || 'G0';
        let gid = gDict.get(gStr);
        if (gid === undefined) { gid = nextGId++; gDict.set(gStr, gid); }
        gIdx[i] = gid;

        const pos = Number(r[c.posicion]) || 0;
        if (i > 0 && pos > prevPos) monoOk++;
        prevPos = pos;
      }

      const nGroups = nextGId;
      const lastGIdx = gIdx[n - 1];
      let lastGSize = 0;
      for (let i = n - 1; i >= 0 && gIdx[i] === lastGIdx; i--) lastGSize++;
      let nBody = 0;
      for (let i = 0; i < n; i++) if (gIdx[i] !== lastGIdx) nBody++;

      const gCountScore = nGroups === 1 ? 0.15 : Math.exp(-Math.abs(nGroups - HUANUCO_REF.H_GROUPS) / 3.5);
      const compactCloseGroup = (nGroups >= 2 && lastGSize >= 1 && lastGSize <= 3) ? 1.0 : (lastGSize <= 5 ? 0.6 : 0.25);
      const scaleScore = Math.exp(-Math.abs(Math.log(n / HUANUCO_REF.N)) / 0.85);
      const groupStructScore = 0.45 * gCountScore + 0.30 * compactCloseGroup + 0.25 * scaleScore;

      const ordinalIntegrity = 0.5 * integrity + 0.5 * (monoOk / (n - 1));
      const uniqColors = nextColId - 1;
      const paletteScore = uniqColors <= 1 ? 0.15 : Math.exp(-Math.abs(uniqColors - HUANUCO_REF.H_UNIQ_COLORS) / 4.5);

      const kClose = Math.max(1, Math.min(4, Math.round(n * 0.08)));
      const ctx = {
        n,
        total: totalVal,
        validCount: withVal,
        openEnd: Math.max(2, Math.round(n * 0.24)),
        bodyEnd: n - kClose,
        nGroups,
        lastGIdx,
        nBody,
        hasCompound,
        expStaticPhysPart: 0.35 * groupStructScore + 0.15 * ordinalIntegrity,
        expStaticPalPart: 0.35 * paletteScore,
        sGrupos: Math.max(0, 1 - Math.abs(nGroups - HUANUCO_REF.LIN_G_REF) / HUANUCO_REF.LIN_G_REF) * 100
      };

      ensureBuffers(n, nGroups);

      evalLinearFast(vals, colIds, gIdx, ctx, linOut);
      evalExponentialFast(vals, colIds, isComp, gIdx, ctx, expOut);

      let obsTotal, obsNum, obsPhys, obsCol, obsPClose, obsDual, obsSeq;
      if (mode === 'linear') {
        obsTotal = linOut.total; obsNum = linOut.num; obsPhys = linOut.phys; obsCol = linOut.col;
        obsPClose = linOut.pClose; obsDual = linOut.dualRatio; obsSeq = linOut.seqSim;
      } else if (mode === 'exponential') {
        obsTotal = expOut.total; obsNum = expOut.num; obsPhys = expOut.phys; obsCol = expOut.col;
        obsPClose = expOut.pClose; obsDual = expOut.dualRatio; obsSeq = expOut.seqSim;
      } else {
        obsTotal = 0.5 * linOut.total + 0.5 * expOut.total;
        obsNum = 0.5 * linOut.num + 0.5 * expOut.num;
        obsPhys = 0.5 * linOut.phys + 0.5 * expOut.phys;
        obsCol = 0.5 * linOut.col + 0.5 * expOut.col;
        obsPClose = linOut.pClose;
        obsDual = linOut.dualRatio;
        obsSeq = linOut.seqSim;
      }

      // Paso 4: 1,000 permutaciones Monte Carlo (misma semilla y secuencia Fisher-Yates exacta -> 0 drift!)
      const rng = mulberry32((seed ^ hashString(qu)) >>> 0);
      const pVals = vals.slice();
      const pColIds = new Int32Array(colIds);
      const pIsComp = new Uint8Array(isComp);
      const mcScores = new Float32Array(nPerm);
      let geCount = 0;
      let sumMc = 0, sumMc2 = 0;
      let mcMin = Infinity, mcMax = -Infinity;

      const isLin = mode === 'linear';
      const isExp = mode === 'exponential';

      for (let iter = 0; iter < nPerm; iter++) {
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tv = pVals[i]; pVals[i] = pVals[j]; pVals[j] = tv;
          const tc = pColIds[i]; pColIds[i] = pColIds[j]; pColIds[j] = tc;
          const tk = pIsComp[i]; pIsComp[i] = pIsComp[j]; pIsComp[j] = tk;
        }
        const sc = isLin
          ? evalLinearFast(pVals, pColIds, gIdx, ctx, null)
          : (isExp
            ? evalExponentialFast(pVals, pColIds, pIsComp, gIdx, ctx, null)
            : 0.5 * evalLinearFast(pVals, pColIds, gIdx, ctx, null) + 0.5 * evalExponentialFast(pVals, pColIds, pIsComp, gIdx, ctx, null));

        mcScores[iter] = sc;
        if (sc >= obsTotal) geCount++;
        if (sc < mcMin) mcMin = sc;
        if (sc > mcMax) mcMax = sc;
        sumMc += sc;
        sumMc2 += sc * sc;
      }

      const sortedMc = Float32Array.from(mcScores).sort();
      const mcP95 = sortedMc[Math.min(nPerm - 1, Math.floor(nPerm * 0.95))];
      const mcP99 = sortedMc[Math.min(nPerm - 1, Math.floor(nPerm * 0.99))];
      const mcMean = sumMc / nPerm;
      const mcSd = Math.sqrt(Math.max(1e-9, sumMc2 / nPerm - mcMean * mcMean));
      const pValue = (geCount + 1) / (nPerm + 1);
      const zScore = (obsTotal - mcMean) / mcSd;

      results.push({
        qu,
        kh: rows[0][c.codigo_kh] || '',
        alias: rows[0][c.alias] || '',
        n,
        withVal,
        integrity: +(integrity * 100).toFixed(1),
        totalVal,
        nGroups,
        lastGSize,
        uniqColors,
        hasCompound,
        score: +obsTotal.toFixed(2),
        scoreLinear: +linOut.total.toFixed(2),
        scoreExp: +expOut.total.toFixed(2),
        num: +obsNum.toFixed(2),
        phys: +obsPhys.toFixed(2),
        col: +obsCol.toFixed(2),
        pClose: +((obsPClose || 0) * 100).toFixed(1),
        dualRatio: +((obsDual || 0) * 100).toFixed(1),
        seqSim: +(obsSeq || 0).toFixed(3),
        geCount,
        mcMean: +mcMean.toFixed(2),
        mcSd: +mcSd.toFixed(2),
        mcMin: +mcMin.toFixed(2),
        mcMax: +mcMax.toFixed(2),
        mcP95: +mcP95.toFixed(2),
        mcP99: +mcP99.toFixed(2),
        mcScores,
        zScore: +zScore.toFixed(2),
        pValue: +pValue.toFixed(4),
        significant: pValue < 0.05
      });
    }

    results.sort((a, b) => b.score - a.score);
    const validated = results.filter(r => r.significant);

    return {
      mode,
      minCords,
      maxCords,
      minIntegrity,
      totalQuipus,
      inBandCount,
      auditableCount: results.length,
      significantCount: validated.length,
      permutations: nPerm,
      reference: HUANUCO_REF,
      top5: validated.slice(0, 5),
      all: results,
      validated
    };
  }

  App.khipuMatcher = { runKhipuMatch, HUANUCO_REF };
})();
