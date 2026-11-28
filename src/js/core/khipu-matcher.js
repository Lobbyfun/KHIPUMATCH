// Motor KhipuMatch multi-modelo auditable (0 imputación de nulos + 1,000 permutaciones Monte Carlo):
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
    // Constantes Modelo Exponencial / ANOVA
    H_OPEN: 1500 / 4028,        // 0.3724
    H_MID: 1528 / 4028,         // 0.3793
    H_CLOSE: 1000 / 4028,       // 0.2483
    H_DUAL_RATIO: 1500 / 3028,  // 0.4954
    H_COLOR_CONT: 0.48,
    H_GROUPS: 4,
    H_UNIQ_COLORS: 6,
    // Constantes Modelo Lineal Oficial (tramos estatal+local = 3880)
    LIN_P_EST: 51.55,           // 2000 / 3880 = 51.55%
    LIN_P_CIERRE: 25.77,        // 1000 / 3880 = 25.77%
    LIN_G_REF: 6,               // 6 agrupamientos de referencia
    LIN_R_REF: 16 / 27          // 0.5926 tasa de alternancia cromática Ascher en Huánuco (28 filas)
  };

  function resample(arr, M = 26) {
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

  function cumProfile100(vals) {
    let total = 0, validLen = 0;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] !== null) { total += vals[i]; validLen++; }
    }
    const out = new Float64Array(100);
    if (total <= 0 || validLen < 2) return out;
    const cum = new Float64Array(validLen);
    let acc = 0, idx = 0;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] !== null) {
        acc += vals[i];
        cum[idx++] = acc / total;
      }
    }
    const last = validLen - 1;
    for (let i = 0; i < 100; i++) {
      const pos = (i / 99) * last;
      const lo = Math.floor(pos);
      const hi = lo < last ? lo + 1 : last;
      const t = pos - lo;
      out[i] = cum[lo] * (1 - t) + cum[hi] * t;
    }
    return out;
  }

  function cosineSim(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    return (na > 0 && nb > 0) ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
  }

  const hProfile26 = resample(HUANUCO_REF.values.map(v => v / HUANUCO_REF.total), 26);
  const hCum100 = cumProfile100(HUANUCO_REF.values);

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

  /**
   * MODELO 1 (Original KhipuMatch): Fórmula Exponencial + ANOVA η² + Coseno (45% / 45% / 10%)
   */
  function scoreExponential(vals, colors, groupIds, staticPhys) {
    const n = vals.length;
    let total = 0, validCount = 0;
    for (let i = 0; i < n; i++) {
      if (vals[i] !== null) { total += vals[i]; validCount++; }
    }
    if (total <= 0 || validCount < 8) {
      return { total: 0, num: 0, phys: 0, col: 0, details: {} };
    }

    const kClose = Math.max(1, Math.min(4, Math.round(n * 0.08)));
    const bodyEnd = n - kClose;
    const openEnd = Math.max(2, Math.round(n * 0.24));

    let sOpen = 0, cOpen = 0, sMid = 0, cMid = 0, sClose = 0, cClose = 0;
    for (let i = 0; i < n; i++) {
      const v = vals[i];
      if (v === null) continue;
      if (i < openEnd) { sOpen += v; cOpen++; }
      else if (i < bodyEnd) { sMid += v; cMid++; }
      else { sClose += v; cClose++; }
    }

    const pOpen = sOpen / total;
    const pMid = sMid / total;
    const pClose = sClose / total;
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

    // 2. Estructura Física (45%)
    const validProps = [];
    const validGids = [];
    for (let i = 0; i < n; i++) {
      if (vals[i] !== null) {
        validProps.push(vals[i] / total);
        validGids.push(groupIds[i]);
      }
    }
    const gMap = new Map();
    for (let i = 0; i < validProps.length; i++) {
      const g = validGids[i];
      if (!gMap.has(g)) gMap.set(g, []);
      gMap.get(g).push(validProps[i]);
    }
    const grandMean = 1 / validProps.length;
    let ssTotal = 0, ssBetween = 0;
    for (const v of validProps) ssTotal += (v - grandMean) ** 2;
    for (const arr of gMap.values()) {
      const gm = arr.reduce((a, b) => a + b, 0) / arr.length;
      ssBetween += arr.length * (gm - grandMean) ** 2;
    }
    const etaSq = (ssTotal > 0 && gMap.size > 1 && gMap.size < validProps.length)
      ? Math.min(1, ssBetween / ssTotal)
      : 0;

    const prof26 = resample(validProps, 26);
    const seqSim = cosineSim(prof26, hProfile26);

    const physScore = 45 * (
      0.35 * staticPhys.groupStructScore +
      0.20 * etaSq +
      0.15 * staticPhys.ordinalIntegrity +
      0.30 * seqSim
    );

    // 3. Patrón Cromático Ascher (10%)
    let sameCol = 0, colPairs = 0;
    for (let i = 1; i < n; i++) {
      if (colors[i] && colors[i - 1]) {
        colPairs++;
        if (colors[i] === colors[i - 1]) sameCol++;
      }
    }
    const colCont = colPairs > 0 ? sameCol / colPairs : 0;
    const colContScore = Math.exp(-Math.abs(colCont - HUANUCO_REF.H_COLOR_CONT) / 0.30);

    let compBoundary = 0;
    if (staticPhys.hasCompound) {
      const inOpen = colors.slice(0, openEnd).some(c => /[:|*-]/.test(c));
      const inClose = colors.slice(bodyEnd).some(c => /[:|*-]/.test(c));
      compBoundary = (inOpen ? 0.5 : 0) + (inClose ? 0.5 : 0);
    }

    const colScore = 10 * (
      0.35 * staticPhys.paletteScore +
      0.25 * (staticPhys.hasCompound ? (0.4 + 0.6 * compBoundary) : 0.2) +
      0.40 * colContScore
    );

    return {
      total: numScore + physScore + colScore,
      num: numScore,
      phys: physScore,
      col: colScore,
      details: { pOpen, pMid, pClose, dualRatio, etaSq, seqSim, colCont }
    };
  }

  /**
   * MODELO 2 (Fórmula Lineal de Precisión):
   * - 1. Arquitectura Numérica (45%): S_bipartición (vs 51.55%) + S_cierre (último grupo vs 25.77%)
   * - 2. Estructura Física (45%): S_grupos (vs G=6) + S_ordinal (perfil acumulado M=100 L1)
   * - 3. Patrón Cromático Ascher (10%): tasa de alternancia R = C_cambios / (N - 1) vs R_ref
   */
  function scoreLinear(vals, colors, groupIds, staticPhys) {
    const n = vals.length;
    let total = 0;
    for (let i = 0; i < n; i++) if (vals[i] !== null) total += vals[i];
    if (total <= 0) return { total: 0, num: 0, phys: 0, col: 0, details: {} };

    // 1.2 Peso del último grupo físico (P_cierre) vs 25.77%
    const lastG = groupIds[n - 1];
    let sCierreSum = 0, nBody = 0;
    for (let i = 0; i < n; i++) {
      if (groupIds[i] === lastG) {
        if (vals[i] !== null) sCierreSum += vals[i];
      } else {
        nBody++;
      }
    }
    const pCierrePct = (sCierreSum / total) * 100;
    const sCierre = Math.max(0, 1 - Math.abs(pCierrePct - HUANUCO_REF.LIN_P_CIERRE) / HUANUCO_REF.LIN_P_CIERRE) * 100;

    // 1.1 Bipartición estatal/local (P_est) vs 51.55%
    const bodyTotal = total - sCierreSum;
    let pEstPct = 0;
    if (bodyTotal > 0 && nBody >= 2) {
      const halfBody = Math.floor(nBody / 2);
      let sEst = 0, seen = 0;
      for (let i = 0; i < n && seen < halfBody; i++) {
        if (groupIds[i] !== lastG) {
          if (vals[i] !== null) sEst += vals[i];
          seen++;
        }
      }
      pEstPct = (sEst / bodyTotal) * 100;
    } else {
      const half = Math.floor(n / 2);
      let sEst = 0;
      for (let i = 0; i < half; i++) if (vals[i] !== null) sEst += vals[i];
      pEstPct = (sEst / total) * 100;
    }
    const sBip = Math.max(0, 1 - Math.abs(pEstPct - HUANUCO_REF.LIN_P_EST) / HUANUCO_REF.LIN_P_EST) * 100;
    const sNumPct = (sBip + sCierre) / 2;

    // 2.1 Distribución de grupos físicos vs 6
    const sGrupos = Math.max(0, 1 - Math.abs(staticPhys.nGroups - HUANUCO_REF.LIN_G_REF) / HUANUCO_REF.LIN_G_REF) * 100;

    // 2.2 Similitud de secuencia ordinal acumulada M=100 (L1)
    const qCum = cumProfile100(vals);
    let l1 = 0;
    for (let i = 0; i < 100; i++) l1 += Math.abs(hCum100[i] - qCum[i]);
    const sOrdinal = Math.max(0, 1 - l1 / 100) * 100;
    const sPosPct = (sGrupos + sOrdinal) / 2;

    // 3. Tasa de alternancia cromática R = cambios / (N - 1)
    let changes = 0, pairs = 0;
    for (let i = 1; i < n; i++) {
      if (colors[i] && colors[i - 1]) {
        pairs++;
        if (colors[i] !== colors[i - 1]) changes++;
      }
    }
    const rCand = pairs > 0 ? changes / pairs : 0;
    const sColPct = Math.max(0, 1 - Math.abs(rCand - HUANUCO_REF.LIN_R_REF) / HUANUCO_REF.LIN_R_REF) * 100;

    const num = 0.45 * sNumPct;
    const phys = 0.45 * sPosPct;
    const col = 0.10 * sColPct;

    return {
      total: num + phys + col,
      num,
      phys,
      col,
      details: {
        pClose: pCierrePct / 100,
        dualRatio: pEstPct / 100,
        seqSim: sOrdinal / 100,
        colCont: 1 - rCand,
        sBip, sCierre, sGrupos, sOrdinal, sColPct, rCand
      }
    };
  }

  function scoreByMode(mode, vals, colors, groupIds, staticPhys) {
    if (mode === 'linear') return scoreLinear(vals, colors, groupIds, staticPhys);
    if (mode === 'exponential') return scoreExponential(vals, colors, groupIds, staticPhys);
    // Consenso Dual (50% Fórmula Lineal + 50% Fórmula Exponencial/ANOVA)
    const lin = scoreLinear(vals, colors, groupIds, staticPhys);
    const exp = scoreExponential(vals, colors, groupIds, staticPhys);
    return {
      total: 0.5 * lin.total + 0.5 * exp.total,
      num: 0.5 * lin.num + 0.5 * exp.num,
      phys: 0.5 * lin.phys + 0.5 * exp.phys,
      col: 0.5 * lin.col + 0.5 * exp.col,
      linTotal: lin.total,
      expTotal: exp.total,
      details: {
        pOpen: exp.details.pOpen,
        pMid: exp.details.pMid,
        pClose: lin.details.pClose,
        dualRatio: lin.details.dualRatio,
        seqSim: lin.details.seqSim,
        colCont: exp.details.colCont
      }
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

  /**
   * Ejecuta todo el pipeline KhipuMatch sobre el corpus cargado en `state`.
   * Soporta bandas progresivas de cuerdas principales (ej. 0-50, 0-100, 0-150 ... 0-600 o 10-85 oficial).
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

    for (const qu of state.quList) {
      const rowIdxs = state.quMap.get(qu) || [];
      const n = rowIdxs.length;
      if (n < minCords || n > maxCords) continue;
      inBandCount++;

      const rows = rowIdxs.map(i => state.rows[i]);
      let withVal = 0;
      for (const r of rows) {
        const v = r[c.valor];
        if (v !== '' && v != null && !isNaN(Number(v))) withVal++;
      }
      const integrity = withVal / n;
      if (integrity < minIntegrity || n < 2 || withVal < 2) continue;

      const sorted = rows.slice().sort((a, b) =>
        (a[c.codigo_kh] || '').localeCompare(b[c.codigo_kh] || '') ||
        (Number(a[c.posicion]) || 0) - (Number(b[c.posicion]) || 0) ||
        (a[c.cuerda_uid] || '').localeCompare(b[c.cuerda_uid] || '')
      );

      const vals = sorted.map(r => (r[c.valor] === '' || r[c.valor] == null || isNaN(Number(r[c.valor]))) ? null : Number(r[c.valor]));
      const colors = sorted.map(r => r[c.color] || '');
      const groupIds = sorted.map(r => r[c.grupo_uid] || 'G0');

      const nGroups = new Set(groupIds).size;
      const lastGid = groupIds[n - 1];
      let lastGSize = 0;
      for (let i = n - 1; i >= 0 && groupIds[i] === lastGid; i--) lastGSize++;

      const gCountScore = nGroups === 1 ? 0.15 : Math.exp(-Math.abs(nGroups - HUANUCO_REF.H_GROUPS) / 3.5);
      const compactCloseGroup = (nGroups >= 2 && lastGSize >= 1 && lastGSize <= 3) ? 1.0 : (lastGSize <= 5 ? 0.6 : 0.25);
      const scaleScore = Math.exp(-Math.abs(Math.log(n / HUANUCO_REF.N)) / 0.85);
      const groupStructScore = 0.45 * gCountScore + 0.30 * compactCloseGroup + 0.25 * scaleScore;

      const posList = sorted.map(r => Number(r[c.posicion]) || 0);
      let monoOk = 0;
      for (let i = 1; i < n; i++) if (posList[i] > posList[i - 1]) monoOk++;
      const ordinalIntegrity = 0.5 * integrity + 0.5 * (monoOk / (n - 1));

      const uniqColors = new Set(colors.filter(Boolean)).size;
      const paletteScore = uniqColors <= 1 ? 0.15 : Math.exp(-Math.abs(uniqColors - HUANUCO_REF.H_UNIQ_COLORS) / 4.5);
      const hasCompound = colors.some(col => /[:|*-]/.test(col));

      const staticPhys = { groupStructScore, ordinalIntegrity, paletteScore, hasCompound, nGroups };
      const obs = scoreByMode(mode, vals, colors, groupIds, staticPhys);
      const linObs = mode === 'linear' ? obs : scoreLinear(vals, colors, groupIds, staticPhys);
      const expObs = mode === 'exponential' ? obs : scoreExponential(vals, colors, groupIds, staticPhys);

      // Paso 4: 1,000 permutaciones Monte Carlo (semilla determinista por quipu -> p-value 100% estable entre bandas!)
      const rng = mulberry32((seed ^ hashString(qu)) >>> 0);
      const pVals = vals.slice();
      const pCols = colors.slice();
      const mcScores = new Float32Array(nPerm);
      let geCount = 0;
      let sumMc = 0, sumMc2 = 0;
      let mcMin = Infinity, mcMax = -Infinity;
      for (let iter = 0; iter < nPerm; iter++) {
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tv = pVals[i]; pVals[i] = pVals[j]; pVals[j] = tv;
          const tc = pCols[i]; pCols[i] = pCols[j]; pCols[j] = tc;
        }
        const sc = scoreByMode(mode, pVals, pCols, groupIds, staticPhys).total;
        mcScores[iter] = sc;
        if (sc >= obs.total) geCount++;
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
      const zScore = (obs.total - mcMean) / mcSd;

      const totalVal = vals.reduce((s, v) => s + (v || 0), 0);

      results.push({
        qu,
        kh: sorted[0][c.codigo_kh] || '',
        alias: sorted[0][c.alias] || '',
        n,
        withVal,
        integrity: +(integrity * 100).toFixed(1),
        totalVal,
        nGroups,
        lastGSize,
        uniqColors,
        hasCompound,
        score: +obs.total.toFixed(2),
        scoreLinear: +linObs.total.toFixed(2),
        scoreExp: +expObs.total.toFixed(2),
        num: +obs.num.toFixed(2),
        phys: +obs.phys.toFixed(2),
        col: +obs.col.toFixed(2),
        pClose: +((obs.details.pClose || 0) * 100).toFixed(1),
        dualRatio: +((obs.details.dualRatio || 0) * 100).toFixed(1),
        seqSim: +(obs.details.seqSim || 0).toFixed(3),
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
