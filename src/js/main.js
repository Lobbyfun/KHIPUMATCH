// Coordinador principal del Visor de Quipus (Corpus 582 Quipus + Modelo Huánuco + CSV/SCV genérico)
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const $ = id => document.getElementById(id);
  const esc = App.escHtml;

  const state = {
    fileName: '',
    sep: ',',
    headers: [],
    colIdx: {},
    rows: [],
    filtered: [],
    visibleCols: new Set(),
    schema: 'generic',    // 'corpus' | 'huanuco' | 'generic'
    isKhipu: false,       // true para 'corpus' y 'huanuco'
    rainbow: true,
    sortCol: -1,
    sortDir: 1,
    page: 1,
    pageSize: 100,
    activeTab: 'quipu',
    customQueryFn: null,
    quList: [],
    quMap: new Map(),
    quipuWindowStart: 0,
    quipuWindowSize: 32,
    codeIndex: new Map(),     // CÓDIGO (mayúsculas) -> { type, qu, kh?, rowIdx? }
    pendingFocus: null,       // { match(rec), exact } para posicionar la ventana de cuerdas
    highlightRowIdx: null,    // cuerda resaltada tras una búsqueda
    scrollToHighlight: false
  };

  const els = {
    fileInput: $('file-input'),
    fileBadge: $('file-badge'),
    sepBadge: $('sep-badge'),
    dropzone: $('dropzone'),
    autoloadNote: $('autoload-note'),
    workspace: $('workspace'),
    kpis: $('kpis'),
    fSearch: $('f-search'),
    fQu: $('f-qu'),
    fTramo: $('f-tramo'),
    fColor: $('f-color'),
    fEc: $('f-ec'),
    fEv: $('f-ev'),
    fVmin: $('f-vmin'),
    fVmax: $('f-vmax'),
    fFuente: $('f-fuente'),
    fComplete: $('f-complete'),
    fInc: $('f-inc'),
    fMulti: $('f-multi'),
    colBar: $('col-bar'),
    table: $('data-table'),
    quipuSelect: $('quipu-select'),
    quipuGroupJump: $('quipu-group-jump'),
    quipuWindowSize: $('quipu-window-size'),
    quipuWindowInfo: $('quipu-window-info'),
    quipuWinPrev: $('quipu-win-prev'),
    quipuWinNext: $('quipu-win-next'),
    quipuMeta: $('quipu-meta'),
    quipuPalette: $('quipu-palette'),
    quipuAudit: $('quipu-huanuco-audit'),
    quipuPhysicsToggle: $('quipu-physics-toggle'),
    quipuLabelsToggle: $('quipu-labels-toggle'),
    quipuBandsToggle: $('quipu-bands-toggle'),
    quipuMuseumToggle: $('quipu-museum-toggle'),
    quipuXrayToggle: $('quipu-xray-toggle'),
    quipuCompareBtn: $('quipu-compare-btn'),
    quipuCompare5Btn: $('quipu-compare5-btn'),
    stagesGrid: $('khipu-stages-grid'),
    comparePanel: $('compare-huanuco-panel'),
    compareMetricsPill: $('compare-metrics-pill'),
    candidateCompareHead: $('candidate-compare-head'),
    candidateCompareTitle: $('candidate-compare-title'),
    candidateComparePill: $('candidate-compare-pill'),
    compareStageWrap: $('compare-stage-wrap'),
    mainStageWrap: $('main-stage-wrap'),
    chkFitCompare: $('chk-fit-compare'),
    chkSyncScroll: $('chk-sync-scroll'),
    btnToggleCompareLayout: $('btn-toggle-compare-layout'),
    statsGrid: $('stats-grid'),
    toast: $('toast'),
    codeForm: $('code-search-form'),
    codeInput: $('code-search-input'),
    codeStatus: $('code-search-status'),
    codeDatalist: $('code-datalist')
  };

  let toastTimer = 0;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
  }

  // ================== INSTANCIAR SUBVISTAS ==================
  const introSplash = App.createIntroSplash ? App.createIntroSplash() : { start() {}, setDataReady() {}, replay() {} };
  const btnReplayIntro = $('btn-replay-intro');
  if (btnReplayIntro) btnReplayIntro.onclick = () => introSplash.replay();

  const drawer = App.createDrawer({
    backdrop: $('drawer-backdrop'),
    titleEl: $('drawer-title'),
    summaryEl: $('drawer-summary'),
    actionsEl: $('drawer-actions'),
    bodyEl: $('drawer-body'),
    closeBtn: $('drawer-close')
  }, {
    onViewQuipu(qu) {
      els.quipuSelect.value = qu;
      state.quipuWindowStart = 0;
      switchTab('quipu');
    },
    onFilterQuipu(qu) {
      els.fQu.value = qu;
      applyFilters();
      switchTab('table');
    }
  });

  const khipuEngine = new App.KhipuEngine(
    $('khipu-canvas'),
    $('cord-tooltip'),
    rowIdx => drawer.open(state, rowIdx)
  );

  // Motor secundario para Comparación Lado a Lado con Modelo Huánuco (QU10001)
  const compareEngine = $('compare-canvas')
    ? new App.KhipuEngine($('compare-canvas'), $('compare-tooltip'), null)
    : null;
  let huanucoRefCache = null;
  let compareActive = false;

  async function getHuanucoRefRecords() {
    if (!huanucoRefCache) {
      try {
        const res = await fetch('data/huanuco-QU10001.csv');
        if (!res.ok) throw new Error();
        const txt = await res.text();
        const parsed = App.csv.parseCSV(txt);
        const col = {};
        parsed.headers.forEach((h, i) => col[h] = i);
        huanucoRefCache = parsed.rows.map((r, rowIdx) => {
          const cordId = String(r[col.cuerda] || (rowIdx + 1)).trim();
          const isSub = cordId.includes('.');
          const numId = Number(cordId);
          const zone = isSub ? '' : (numId <= 6 ? 'open' : (numId >= 25 ? 'close' : 'mid'));
          return {
            rowIdx, row: r, colIdx: col,
            title: 'Huánuco (QU10001)',
            cordId,
            parentId: isSub ? cordId.split('.')[0] : null,
            posicion: cordId,
            colorRaw: r[col.color_ascher] || '',
            valorStr: r[col.valor] ?? '',
            estadoValor: 'suma_de_valores_registrados',
            estadoColor: 'un_codigo',
            hasIncidencia: false,
            zone,
            nNudos: null,
            grupo: '',
            tramo: col.tramo_comparado != null ? (r[col.tramo_comparado] || '') : '',
            lenCm: null,
            conexionEstado: 'primary'
          };
        });
      } catch {
        return null;
      }
    }
    return huanucoRefCache;
  }

  async function ensureHuanucoCompareLoaded() {
    if (!compareEngine) return;
    const refRecs = await getHuanucoRefRecords();
    if (!refRecs) {
      showToast('No se pudo cargar data/huanuco-QU10001.csv para comparación.');
      return;
    }
    compareEngine.setOptions({
      physicsEnabled: els.quipuPhysicsToggle.checked,
      showLabels: els.quipuLabelsToggle.checked,
      showBands: els.quipuBandsToggle.checked,
      museumDarkStage: els.quipuMuseumToggle ? els.quipuMuseumToggle.checked : true,
      xrayMode: els.quipuXrayToggle ? els.quipuXrayToggle.checked : false
    });
    compareEngine.loadNormalizedCords(refRecs);
  }

  let compareStacked = false;
  let syncingScroll = false;

  function updateCandidateCompareBadge(qu, allRecords) {
    if (!els.candidateCompareTitle || !els.candidateComparePill) return;
    const totalN = allRecords.length;
    let totalVal = 0, validCnt = 0;
    let openSum = 0, bodySum = 0, closeSum = 0;
    for (const r of allRecords) {
      const v = (r.valorStr !== '' && r.valorStr != null && !isNaN(Number(r.valorStr))) ? Number(r.valorStr) : null;
      if (v !== null) {
        validCnt++;
        totalVal += v;
        if (r.zone === 'open') { openSum += v; bodySum += v; }
        else if (r.zone === 'mid') { bodySum += v; }
        else if (r.zone === 'close') { closeSum += v; }
      }
    }
    const intPct = totalN > 0 ? ((validCnt / totalN) * 100).toFixed(1) : '0.0';
    const bipPct = bodySum > 0 ? ((openSum / bodySum) * 100).toFixed(1) : '—';
    const ciePct = totalVal > 0 ? ((closeSum / totalVal) * 100).toFixed(1) : '—';
    els.candidateCompareTitle.textContent = `Candidato · ${qu}`;
    els.candidateComparePill.textContent = `${totalN} cuerdas · ${intPct}% int. · Bip. ${bipPct}% · Cierre ${ciePct}%`;
  }

  function setCompareMode(on) {
    if (!els.comparePanel) return;
    compareActive = on && state.schema === 'corpus';
    els.comparePanel.classList.toggle('hidden', !compareActive);
    if (els.candidateCompareHead) els.candidateCompareHead.classList.toggle('hidden', !compareActive);
    if (els.stagesGrid) {
      els.stagesGrid.classList.toggle('is-comparing', compareActive);
      els.stagesGrid.classList.toggle('is-stacked', compareActive && compareStacked);
      els.stagesGrid.classList.toggle('is-fit-scale', compareActive && (!els.chkFitCompare || els.chkFitCompare.checked));
    }
    if (els.quipuCompareBtn) els.quipuCompareBtn.classList.toggle('active', compareActive);
    if (compareActive) ensureHuanucoCompareLoaded();
    khipuEngine._cachedRect = null;
    if (compareEngine) compareEngine._cachedRect = null;
  }

  if (els.chkFitCompare) {
    els.chkFitCompare.onchange = () => {
      if (els.stagesGrid) els.stagesGrid.classList.toggle('is-fit-scale', compareActive && els.chkFitCompare.checked);
      khipuEngine._cachedRect = null;
      if (compareEngine) compareEngine._cachedRect = null;
    };
  }

  // Sincronización proporcional de scroll horizontal entre Huánuco (izquierda) y Candidato (derecha)
  function wireSyncScroll(src, dst) {
    if (!src || !dst) return;
    src.addEventListener('scroll', () => {
      if (!compareActive || syncingScroll) return;
      if (els.chkSyncScroll && !els.chkSyncScroll.checked) return;
      const maxS = src.scrollWidth - src.clientWidth;
      const maxD = dst.scrollWidth - dst.clientWidth;
      if (maxS <= 0 || maxD <= 0) return;
      syncingScroll = true;
      dst.scrollLeft = (src.scrollLeft / maxS) * maxD;
      requestAnimationFrame(() => { syncingScroll = false; });
    }, { passive: true });
  }
  wireSyncScroll(els.compareStageWrap, els.mainStageWrap);
  wireSyncScroll(els.mainStageWrap, els.compareStageWrap);

  if (els.btnToggleCompareLayout) {
    els.btnToggleCompareLayout.onclick = () => {
      compareStacked = !compareStacked;
      if (els.stagesGrid) els.stagesGrid.classList.toggle('is-stacked', compareActive && compareStacked);
      els.btnToggleCompareLayout.textContent = compareStacked ? '⇄ Al costado' : '↕ Apilar';
      khipuEngine._cachedRect = null;
      if (compareEngine) compareEngine._cachedRect = null;
    };
  }

  const tableView = App.createTableView({
    colBar: els.colBar,
    thead: $('thead'),
    tbody: $('tbody'),
    pagerInfo: $('pager-info'),
    pgNum: $('pg-num'),
    pageSize: $('page-size'),
    pgFirst: $('pg-first'),
    pgPrev: $('pg-prev'),
    pgNext: $('pg-next'),
    pgLast: $('pg-last')
  }, state, {
    onSort(col) {
      if (state.sortCol === col) state.sortDir *= -1;
      else { state.sortCol = col; state.sortDir = 1; }
      sortFiltered();
      state.page = 1;
      tableView.render();
    },
    onSelectRow(rowIdx) { drawer.open(state, rowIdx); }
  });

  const queryView = App.createQueryView({
    exprEl: $('query-expr'),
    presetsEl: $('query-presets'),
    statusEl: $('query-status'),
    runBtn: $('btn-run-query'),
    clearBtn: $('btn-clear-query')
  }, state, {
    onApplied(jumpToTable) {
      applyFilters();
      if (jumpToTable) switchTab('table');
    }
  });

  const matchView = App.createMatchView($('view-match'), {
    onViewQuipu(qu, withCompare = false) {
      els.quipuSelect.value = qu;
      state.quipuWindowStart = 0;
      state.highlightRowIdx = null;
      if (withCompare && els.quipuXrayToggle) {
        els.quipuXrayToggle.checked = true;
        khipuEngine.setOptions({ xrayMode: true });
      }
      setCompareMode(!!withCompare);
      switchTab('quipu');
      $('view-quipu').scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    onFilterQuipu(qu) {
      els.fQu.value = qu;
      applyFilters();
      switchTab('table');
    },
    onLoadCorpus() {
      loadServerDataset('data/quipus_hackathon.csv', 'quipus_hackathon.csv');
    },
    getHuanucoRecords: getHuanucoRefRecords,
    getQuipuRecords(qu) {
      return buildNormalizedRecords(qu);
    },
    onToast(msg) {
      showToast(msg);
    }
  });

  const visionView = App.createVisionView($('view-vision'), {
    onViewQuipu(qu) {
      els.quipuSelect.value = qu;
      state.quipuWindowStart = 0;
      state.highlightRowIdx = null;
      switchTab('quipu');
      $('view-quipu').scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    onLoadScannedAsCsv(csvText, name) {
      loadText(csvText, name);
      showToast(`Khipu escaneado cargado en el Visor 3D interactivo (${name}).`);
    },
    onToast(msg) {
      showToast(msg);
    }
  });

  // ================== CARGA Y DETECCIÓN DE ESQUEMA ==================
  function fillSelect(sel, values) {
    sel.innerHTML = '<option value="">Todos</option>' +
      values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
  }

  function detectSchema(colIdx) {
    if (['codigo_qu', 'codigo_kh', 'posicion', 'color', 'valor'].every(k => k in colIdx)) return 'corpus';
    if (['cuerda', 'color_ascher', 'valor'].every(k => k in colIdx)) return 'huanuco';
    return 'generic';
  }

  function loadText(text, fileName) {
    const t0 = performance.now();
    const { sep, headers, rows } = App.csv.parseCSV(text);
    if (!headers.length) { showToast('El archivo está vacío o sin encabezados.'); return; }

    state.fileName = fileName;
    state.sep = sep;
    state.headers = headers;
    state.colIdx = {};
    headers.forEach((h, i) => state.colIdx[h] = i);
    state.rows = rows;
    state.sortCol = -1;
    state.sortDir = 1;
    state.page = 1;
    state.customQueryFn = null;
    state.quipuWindowStart = 0;

    state.schema = detectSchema(state.colIdx);
    state.isKhipu = state.schema === 'corpus' || state.schema === 'huanuco';

    document.querySelectorAll('.khipu-only').forEach(n => n.classList.toggle('hidden', !state.isKhipu));
    document.querySelectorAll('.corpus-only').forEach(n => n.classList.toggle('hidden', state.schema !== 'corpus'));
    document.querySelectorAll('.huanuco-only').forEach(n => n.classList.toggle('hidden', state.schema !== 'huanuco'));

    // Resaltar botón del dataset activo
    $('btn-load-corpus').classList.toggle('active', fileName.includes('quipus_hackathon'));
    $('btn-load-huanuco').classList.toggle('active', fileName.toLowerCase().includes('huanuco'));

    state.visibleCols = new Set(
      state.schema === 'corpus'
        ? headers.filter(h => tableView.KEY_KHIPU_COLS.includes(h))
        : headers
    );

    state.quMap.clear();
    state.quList = [];
    const c = state.colIdx;

    if (state.schema === 'corpus') {
      const ecSet = new Set(), evSet = new Set(), fnSet = new Set(), colorCounts = new Map();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const qu = r[c.codigo_qu];
        if (!state.quMap.has(qu)) state.quMap.set(qu, []);
        state.quMap.get(qu).push(i);
        if (c.estado_color != null && r[c.estado_color]) ecSet.add(r[c.estado_color]);
        if (c.estado_valor != null && r[c.estado_valor]) evSet.add(r[c.estado_valor]);
        if (c.fuente != null && r[c.fuente]) fnSet.add(r[c.fuente]);
        if (r[c.color]) colorCounts.set(r[c.color], (colorCounts.get(r[c.color]) || 0) + 1);
      }

      state.quList = [...state.quMap.keys()].sort();
      $('qu-datalist').innerHTML = state.quList.map(q => `<option value="${esc(q)}">`).join('');
      const topColors = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80);
      $('color-datalist').innerHTML = topColors.map(([col]) => `<option value="${esc(col)}">`).join('');

      fillSelect(els.fEc, [...ecSet].sort());
      fillSelect(els.fEv, [...evSet].sort());
      fillSelect(els.fFuente, [...fnSet].sort());

      els.quipuSelect.innerHTML = state.quList.map(q => {
        const cnt = state.quMap.get(q).length;
        return `<option value="${esc(q)}">${esc(q)} (${cnt} cuerdas)</option>`;
      }).join('');
    } else if (state.schema === 'huanuco') {
      const unitName = fileName.replace(/\.(csv|scv|svc)$/i, '');
      state.quList = [unitName];
      state.quMap.set(unitName, rows.map((_, i) => i));

      const tramos = new Set(), colorCounts = new Map();
      for (const r of rows) {
        if (c.tramo_comparado != null && r[c.tramo_comparado]) tramos.add(r[c.tramo_comparado]);
        if (r[c.color_ascher]) colorCounts.set(r[c.color_ascher], (colorCounts.get(r[c.color_ascher]) || 0) + 1);
      }
      fillSelect(els.fTramo, [...tramos]);
      $('color-datalist').innerHTML = [...colorCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([col]) => `<option value="${esc(col)}">`).join('');
      els.quipuSelect.innerHTML = `<option value="${esc(unitName)}">${esc(unitName)} (${rows.length} cuerdas)</option>`;
    }

    // Índice del buscador por código
    state.highlightRowIdx = null;
    state.pendingFocus = null;
    buildCodeIndex();
    els.codeInput.value = '';
    els.codeStatus.textContent = '';
    els.codeInput.placeholder = state.schema === 'huanuco'
      ? 'Número de cuerda: 1, 3.1, 4.1, 26 ...'
      : 'QU0001, KH0002, AS001, as1_as9:cord:3059018 ...';

    const sepLabel = sep === '\t' ? 'TAB' : sep;
    els.fileBadge.textContent = `${fileName} · ${rows.length.toLocaleString('es-PE')} filas × ${headers.length} cols`;
    els.fileBadge.classList.add('ok');
    els.sepBadge.textContent = `Sep: "${sepLabel}"`;
    els.sepBadge.classList.remove('hidden');
    $('btn-export').disabled = false;

    els.dropzone.classList.add('hidden');
    els.workspace.classList.remove('hidden');

    setCompareMode(false);
    matchView.invalidate();
    tableView.buildColBar();
    queryView.buildPresets();
    resetFilters(false);
    applyFilters(false);
    switchTab(state.isKhipu ? 'quipu' : 'table');

    showToast(`Cargado ${fileName} (${rows.length.toLocaleString('es-PE')} filas) en ${Math.round(performance.now() - t0)} ms`);
  }

  // ================== FILTRADO Y ORDENAMIENTO ==================
  function resetFilters(run = true) {
    els.fSearch.value = '';
    els.fQu.value = '';
    els.fTramo.value = '';
    els.fColor.value = '';
    els.fEc.value = '';
    els.fEv.value = '';
    els.fVmin.value = '';
    els.fVmax.value = '';
    els.fFuente.value = '';
    els.fComplete.checked = false;
    els.fInc.checked = false;
    els.fMulti.checked = false;
    state.customQueryFn = null;
    $('query-expr').value = '';
    $('query-status').textContent = '';
    if (run) applyFilters();
  }

  function applyFilters(shouldRender = true) {
    const q = els.fSearch.value.trim().toLowerCase();
    const qu = els.fQu.value.trim().toUpperCase();
    const tramo = els.fTramo.value;
    const colQ = els.fColor.value.trim().toLowerCase();
    const ec = els.fEc.value;
    const ev = els.fEv.value;
    const fn = els.fFuente.value;
    const vmin = els.fVmin.value !== '' ? Number(els.fVmin.value) : null;
    const vmax = els.fVmax.value !== '' ? Number(els.fVmax.value) : null;
    const onlyComplete = els.fComplete.checked;
    const onlyInc = els.fInc.checked;
    const onlyMulti = els.fMulti.checked;
    const customFn = state.customQueryFn;

    const c = state.colIdx;
    const rows = state.rows;
    const headers = state.headers;

    // Vía rápida cuando no hay filtros activos (evita 37,526 iteraciones innecesarias)
    const noFilters = !q && !qu && !tramo && !colQ && !ec && !ev && !fn &&
      vmin === null && vmax === null && !onlyComplete && !onlyInc && !onlyMulti && !customFn;

    let out;
    if (noFilters) {
      out = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) out[i] = i;
    } else {
      out = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];

        if (state.schema === 'corpus') {
          if (qu && r[c.codigo_qu].toUpperCase() !== qu) continue;
          if (colQ && !(r[c.color] || '').toLowerCase().includes(colQ)) continue;
          if (ec && r[c.estado_color] !== ec) continue;
          if (ev && r[c.estado_valor] !== ev) continue;
          if (fn && r[c.fuente] !== fn) continue;
          if (onlyComplete) {
            const okColor = r[c.estado_color] === 'un_codigo' || r[c.estado_color] === 'varios_codigos';
            const okVal = r[c.estado_valor] === 'suma_de_valores_registrados' && r[c.valor] !== '';
            const okPos = Number(r[c.posicion]) > 0;
            if (!(okColor && okVal && okPos)) continue;
          }
          if (onlyInc) {
            const inc = r[c.incidencias_json];
            if (!inc || inc === '[]') continue;
          }
        } else if (state.schema === 'huanuco') {
          if (tramo && c.tramo_comparado != null && r[c.tramo_comparado] !== tramo) continue;
          if (colQ && !(r[c.color_ascher] || '').toLowerCase().includes(colQ)) continue;
        }

        if (state.isKhipu) {
          if (vmin !== null || vmax !== null) {
            const vStr = r[c.valor];
            if (vStr === '' || vStr == null) continue;
            const v = Number(vStr);
            if (vmin !== null && v < vmin) continue;
            if (vmax !== null && v > vmax) continue;
          }
          if (onlyMulti) {
            const colVal = (state.schema === 'huanuco' ? r[c.color_ascher] : r[c.color]) || '';
            if (!colVal.includes(':') && !colVal.includes('|') && !colVal.includes('-') && !colVal.includes('*')) continue;
          }
        }

        if (q) {
          let hit = false;
          for (let j = 0; j < r.length; j++) {
            if (r[j] && r[j].toLowerCase().includes(q)) { hit = true; break; }
          }
          if (!hit) continue;
        }

        if (customFn) {
          const obj = {};
          for (let j = 0; j < headers.length; j++) obj[headers[j]] = r[j];
          try { if (!customFn(obj, i)) continue; } catch { continue; }
        }

        out.push(i);
      }
    }

    state.filtered = out;
    if (state.sortCol >= 0) sortFiltered();
    state.page = 1;

    if (state.schema === 'corpus' && qu && state.quMap.has(qu)) {
      els.quipuSelect.value = qu;
      state.quipuWindowStart = 0;
    }

    App.statsView.renderKpis(els.kpis, state);
    if (shouldRender) renderActiveView();
  }

  function sortFiltered() {
    const col = state.sortCol, dir = state.sortDir, rows = state.rows;
    let numHits = 0, checked = 0;
    for (let k = 0; k < Math.min(state.filtered.length, 80); k++) {
      const v = rows[state.filtered[k]][col];
      if (v !== '' && v != null) { checked++; if (!isNaN(Number(v))) numHits++; }
    }
    const isNum = checked > 0 && numHits / checked > 0.85;

    state.filtered.sort((ia, ib) => {
      const a = rows[ia][col] ?? '', b = rows[ib][col] ?? '';
      if (a === '' && b === '') return 0;
      if (a === '') return 1;
      if (b === '') return -1;
      if (isNum) return (Number(a) - Number(b)) * dir;
      return a.localeCompare(b, 'es', { numeric: true }) * dir;
    });
  }

  // ================== RENDER DEL KHIPU REALISTA A COLOR ==================
  function buildNormalizedRecords(qu) {
    const c = state.colIdx;
    if (state.schema === 'huanuco') {
      // Usar las filas filtradas para que filtrar por tramo o color se refleje al instante en el khipu
      return state.filtered.map(rowIdx => {
        const r = state.rows[rowIdx];
        const cordId = String(r[c.cuerda] || (rowIdx + 1)).trim();
        const isSub = cordId.includes('.');
        const numId = Number(cordId);
        const zone = isSub ? '' : (numId <= 6 ? 'open' : (numId >= 25 ? 'close' : 'mid'));
        return {
          rowIdx,
          row: r,
          colIdx: c,
          title: qu,
          cordId,
          parentId: isSub ? cordId.split('.')[0] : null,
          posicion: cordId,
          colorRaw: r[c.color_ascher] || '',
          valorStr: r[c.valor] ?? '',
          estadoValor: 'suma_de_valores_registrados',
          estadoColor: 'un_codigo',
          hasIncidencia: false,
          zone,
          nNudos: null, // se calcula automáticamente con el desglose decimal de valor
          grupo: '',
          tramo: c.tramo_comparado != null ? (r[c.tramo_comparado] || '') : '',
          lenCm: null,
          conexionEstado: 'primary'
        };
      });
    }

    // Corpus completo: ordenar según LEEME.txt (codigo_kh, posicion, cuerda_uid)
    const idxs = [...(state.quMap.get(qu) || [])];
    idxs.sort((ia, ib) => {
      const a = state.rows[ia], b = state.rows[ib];
      const khCmp = (a[c.codigo_kh] || '').localeCompare(b[c.codigo_kh] || '');
      if (khCmp) return khCmp;
      const pa = Number(a[c.posicion]) || 0, pb = Number(b[c.posicion]) || 0;
      if (pa !== pb) return pa - pb;
      return (a[c.cuerda_uid] || '').localeCompare(b[c.cuerda_uid] || '');
    });

    const totalN = idxs.length;
    const kClose = Math.max(1, Math.min(4, Math.round(totalN * 0.08)));
    const openEnd = Math.max(2, Math.round(totalN * 0.24));
    const bodyEnd = totalN - kClose;

    return idxs.map((rowIdx, idx) => {
      const r = state.rows[rowIdx];
      const lenCm = Number(r[c.longitud_cm]);
      const inc = c.incidencias_json != null ? r[c.incidencias_json] : '';
      const zone = totalN >= 6 ? (idx < openEnd ? 'open' : (idx >= bodyEnd ? 'close' : 'mid')) : '';
      return {
        rowIdx,
        row: r,
        colIdx: c,
        title: `${r[c.codigo_qu]} / ${r[c.codigo_kh]}`,
        cordId: r[c.posicion] || String(idx + 1),
        parentId: null,
        posicion: r[c.posicion] || String(idx + 1),
        colorRaw: r[c.color] || '',
        valorStr: r[c.valor] ?? '',
        estadoValor: r[c.estado_valor] || '',
        estadoColor: r[c.estado_color] || '',
        hasIncidencia: !!(inc && inc !== '[]'),
        zone,
        nNudos: Number(r[c.n_nudos]) || 0,
        grupo: r[c.grupo_ordinal] || '',
        tramo: '',
        lenCm: lenCm > 0 ? lenCm : null,
        conexionEstado: r[c.conexion_estado] || 'primary'
      };
    });
  }

  function renderKhipuScene() {
    if (!state.isKhipu || !state.quList.length) return;
    const qu = els.quipuSelect.value || state.quList[0];
    const allRecords = buildNormalizedRecords(qu);
    const total = allRecords.length;
    if (state.schema === 'corpus') updateCandidateCompareBadge(qu, allRecords);

    const colorMap = new Map(), groupFirstIdx = new Map();
    let totalVal = 0, valCount = 0, totalKnots = 0, subCount = 0;

    allRecords.forEach((rec, idx) => {
      const col = rec.colorRaw || '(NULL)';
      colorMap.set(col, (colorMap.get(col) || 0) + 1);
      if (rec.parentId) subCount++;
      const kCnt = rec.nNudos != null ? rec.nNudos : App.describeKnotsBreakdown(rec.valorStr).knotCount;
      totalKnots += kCnt;
      if (rec.valorStr !== '' && rec.valorStr != null && !isNaN(Number(rec.valorStr))) {
        totalVal += Number(rec.valorStr);
        valCount++;
      }
      const g = rec.tramo || rec.grupo;
      if (g && !groupFirstIdx.has(g)) groupFirstIdx.set(g, idx);
    });

    els.quipuMeta.textContent = state.schema === 'huanuco'
      ? `${total} cuerdas (${total - subCount} primarias + ${subCount} subsidiarias) · ${totalKnots} nudos decimales · suma total: ${totalVal.toLocaleString('es-PE')}`
      : `${total} cuerdas · ${totalKnots} nudos · suma valor: ${totalVal.toLocaleString('es-PE')} (${valCount} con valor)`;

    const groups = [...groupFirstIdx.entries()];
    els.quipuGroupJump.innerHTML = `<option value="">Saltar a ${state.schema === 'huanuco' ? 'tramo' : 'grupo'} (${groups.length})</option>` +
      groups.map(([g, idx]) => `<option value="${idx}">${esc(g)} (cuerda #${idx + 1})</option>`).join('');

    const topColors = [...colorMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
    els.quipuPalette.innerHTML =
      `<span style="font-size:11.5px; color:var(--muted); font-weight:600;">Colores en ${esc(qu)}:</span>` +
      topColors.map(([col, cnt]) => {
        const sw = col === '(NULL)' ? App.colors.colorToCss('') : App.colors.colorToCss(col);
        return `<span class="palette-pill"><span class="swatch" style="background:${sw}; margin-right:0;"></span>${esc(col)} <strong>(${cnt})</strong></span>`;
      }).join('');

    // Punto I (Buscador Visual): Diagnóstico de reglas Huánuco que coinciden + qué datos faltan (NULL ≠ 0)
    if (els.quipuAudit) {
      const missingValIds = [], missingColIds = [], missingPosIds = [], incIds = [];
      let sOpen = 0, sMid = 0, sClose = 0, colChanges = 0, colPairs = 0;
      const openIds = [], closeIds = [];
      const groupSet = new Set();

      allRecords.forEach((rec, idx) => {
        const idTag = `#${rec.posicion || (idx + 1)}`;
        const hasVal = rec.valorStr !== '' && rec.valorStr != null && !isNaN(Number(rec.valorStr));
        const vNum = hasVal ? Number(rec.valorStr) : null;
        if (!hasVal) missingValIds.push(idTag);
        if (!rec.colorRaw || !rec.colorRaw.trim()) missingColIds.push(idTag);
        if (state.schema === 'corpus' && (!rec.row[rec.colIdx.posicion] || Number(rec.row[rec.colIdx.posicion]) <= 0)) missingPosIds.push(idTag);
        if (rec.hasIncidencia) incIds.push(idTag);
        const gKey = rec.tramo || rec.grupo;
        if (gKey) groupSet.add(gKey);
        if (idx > 0 && rec.colorRaw && allRecords[idx - 1].colorRaw) {
          colPairs++;
          if (rec.colorRaw !== allRecords[idx - 1].colorRaw) colChanges++;
        }
        if (rec.zone === 'open') { openIds.push(idx + 1); if (vNum !== null) sOpen += vNum; }
        else if (rec.zone === 'close') { closeIds.push(idx + 1); if (vNum !== null) sClose += vNum; }
        else { if (vNum !== null) sMid += vNum; }
      });

      const bodySum = sOpen + sMid;
      const pBip = bodySum > 0 ? (sOpen / bodySum) * 100 : null;
      const pClose = totalVal > 0 ? (sClose / totalVal) * 100 : null;
      const rAlt = colPairs > 0 ? colChanges / colPairs : null;
      const nGrps = groupSet.size || 1;
      const integrityPct = total > 0 ? ((valCount / total) * 100).toFixed(1) : '0.0';

      const okBip = pBip !== null && Math.abs(pBip - 51.55) <= 15;
      const okClose = pClose !== null && Math.abs(pClose - 25.77) <= 10;
      const okGrp = nGrps >= 4 && nGrps <= 7;
      const okCol = rAlt !== null && Math.abs(rAlt - 0.593) <= 0.20;
      const rulesHit = [okBip, okClose, okGrp, okCol].filter(Boolean).length;

      const fmtList = arr => arr.length <= 5 ? arr.join(', ') : `${arr.slice(0, 5).join(', ')} (+${arr.length - 5})`;
      const openRange = openIds.length ? `#${openIds[0]}–#${openIds[openIds.length - 1]}` : '—';
      const closeRange = closeIds.length ? `#${closeIds[0]}–#${closeIds[closeIds.length - 1]}` : '—';
      const xrayOn = els.quipuXrayToggle && els.quipuXrayToggle.checked;

      els.quipuAudit.classList.remove('hidden');
      els.quipuAudit.innerHTML = `
        <div class="audit-section">
          <span class="audit-title">Reglas Modelo Huánuco (${rulesHit}/4):</span>
          <span class="audit-pill ${okBip ? 'ok' : 'muted'}" title="Referencia Huánuco: 51.55% Apertura vs Cuerpo (${openRange})">
            ${okBip ? '✓' : '·'} Apertura ${openRange}: <b>${pBip !== null ? pBip.toFixed(1) + '%' : 'NULL'}</b>
          </span>
          <span class="audit-pill ${okClose ? 'ok' : 'muted'}" title="Referencia Huánuco: 25.77% en tramo de cierre (${closeRange})">
            ${okClose ? '✓' : '·'} Cierre ${closeRange}: <b>${pClose !== null ? pClose.toFixed(1) + '%' : 'NULL'}</b>
          </span>
          <span class="audit-pill ${okGrp ? 'ok' : 'muted'}" title="Referencia Huánuco: 4–6 subgrupos físicos">
            ${okGrp ? '✓' : '·'} Subgrupos: <b>${nGrps}</b>
          </span>
          <span class="audit-pill ${okCol ? 'ok' : 'muted'}" title="Referencia Huánuco: alternancia cromática R = 0.593">
            ${okCol ? '✓' : '·'} Color R: <b>${rAlt !== null ? rAlt.toFixed(2) : '—'}</b>
          </span>
        </div>
        <div class="audit-section">
          <span class="audit-title">Datos faltantes (0 imputación):</span>
          <span class="audit-pill ${missingValIds.length ? 'warn' : 'ok'}" title="Valores vacíos conservados como NULL (jamás convertidos a 0)">
            ${missingValIds.length ? `⚠ ${missingValIds.length} valor NULL (${esc(fmtList(missingValIds))})` : `✓ 0 valores NULL (${integrityPct}% íntegro)`}
          </span>
          ${missingColIds.length ? `<span class="audit-pill warn">⚠ ${missingColIds.length} sin color (${esc(fmtList(missingColIds))})</span>` : ''}
          ${missingPosIds.length ? `<span class="audit-pill warn">⚠ ${missingPosIds.length} sin posición</span>` : ''}
          ${incIds.length ? `<span class="audit-pill muted">📋 ${incIds.length} incidencias</span>` : ''}
          ${!xrayOn ? `<button type="button" id="btn-audit-xray" style="padding:2px 8px; font-size:11px;">Resaltar grupos (Rayos X)</button>` : ''}
        </div>
      `;
      const btnAx = els.quipuAudit.querySelector('#btn-audit-xray');
      if (btnAx && els.quipuXrayToggle) {
        btnAx.onclick = () => {
          els.quipuXrayToggle.checked = true;
          els.quipuXrayToggle.dispatchEvent(new Event('change'));
          renderKhipuScene();
        };
      }
    }

    // Si venimos del buscador, posicionar la ventana en la cuerda / ficha encontrada
    if (state.pendingFocus) {
      const fi = allRecords.findIndex(state.pendingFocus.match);
      if (fi >= 0) {
        state.quipuWindowStart = state.pendingFocus.exact
          ? fi
          : Math.floor(fi / state.quipuWindowSize) * state.quipuWindowSize;
      }
      state.pendingFocus = null;
    }

    const winSize = state.quipuWindowSize;
    if (state.quipuWindowStart >= total) state.quipuWindowStart = 0;
    const start = state.quipuWindowStart;
    const end = Math.min(total, start + winSize);
    const slice = allRecords.slice(start, end);

    els.quipuWindowInfo.textContent = total > winSize
      ? `Mostrando ${start + 1}–${end} de ${total} cuerdas`
      : `Mostrando todas (${total} cuerdas)`;
    els.quipuWinPrev.disabled = start <= 0;
    els.quipuWinNext.disabled = end >= total;

    khipuEngine.loadNormalizedCords(slice);
    khipuEngine.setSelectedRow(state.highlightRowIdx);
    if (state.scrollToHighlight) {
      state.scrollToHighlight = false;
      if (state.highlightRowIdx != null) khipuEngine.scrollToRow(state.highlightRowIdx);
      else khipuEngine.canvas.parentElement.scrollLeft = 0;
    }
  }

  // ================== NAVEGACIÓN DE PESTAÑAS ==================
  let filtersManualOpen = false;
  const filtersPanelEl = $('filters-panel');
  const btnToggleFilters = $('btn-toggle-filters');

  function syncFiltersVisibility() {
    if (!filtersPanelEl) return;
    const show = filtersManualOpen || state.activeTab === 'table';
    filtersPanelEl.classList.toggle('hidden', !show);
    if (btnToggleFilters) {
      btnToggleFilters.classList.toggle('active', show);
      btnToggleFilters.textContent = show ? '⚙ Ocultar filtros' : '⚙ Filtros';
    }
  }

  if (btnToggleFilters) {
    btnToggleFilters.onclick = () => {
      filtersManualOpen = !filtersManualOpen;
      syncFiltersVisibility();
    };
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    ['quipu', 'match', 'vision', 'table', 'stats', 'query'].forEach(t => $(`view-${t}`).classList.toggle('hidden', t !== tab));
    $('btn-cols-toggle').classList.toggle('hidden', tab !== 'table');
    syncFiltersVisibility();
    renderActiveView();
  }

  function renderActiveView() {
    if (state.activeTab === 'quipu') renderKhipuScene();
    else if (state.activeTab === 'match') matchView.render(state);
    else if (state.activeTab === 'vision') visionView.render(state);
    else if (state.activeTab === 'table') tableView.render();
    else if (state.activeTab === 'stats') App.statsView.renderStats(els.statsGrid, state);
  }

  document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  // ================== EVENTOS DE UI ==================
  let debounceTimer = 0;
  function debouncedFilter() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyFilters, 180);
  }
  [els.fSearch, els.fQu, els.fColor, els.fVmin, els.fVmax].forEach(inp => inp.addEventListener('input', debouncedFilter));
  [els.fTramo, els.fEc, els.fEv, els.fFuente, els.fComplete, els.fInc, els.fMulti].forEach(inp => inp.addEventListener('change', applyFilters));
  $('btn-reset').onclick = () => resetFilters(true);

  $('btn-cols-toggle').onclick = () => els.colBar.classList.toggle('hidden');
  $('btn-rainbow').onclick = function () {
    state.rainbow = !state.rainbow;
    this.classList.toggle('active', state.rainbow);
    els.table.classList.toggle('rainbow', state.rainbow);
  };
  $('btn-export').onclick = () => {
    App.csv.exportCSV(state.headers, state.rows, state.filtered, state.sep, state.fileName);
    showToast(`Exportadas ${state.filtered.length.toLocaleString('es-PE')} filas.`);
  };
  $('btn-theme').onclick = function () {
    const dark = document.documentElement.dataset.theme === 'dark';
    document.documentElement.dataset.theme = dark ? '' : 'dark';
    this.textContent = dark ? 'Tema oscuro' : 'Tema claro';
    khipuEngine.dirty = true;
    khipuEngine.render();
  };

  els.quipuSelect.onchange = () => { state.quipuWindowStart = 0; state.highlightRowIdx = null; renderKhipuScene(); };
  $('quipu-prev').onclick = () => {
    if (els.quipuSelect.selectedIndex > 0) { els.quipuSelect.selectedIndex--; state.quipuWindowStart = 0; state.highlightRowIdx = null; renderKhipuScene(); }
  };
  $('quipu-next').onclick = () => {
    if (els.quipuSelect.selectedIndex < els.quipuSelect.options.length - 1) { els.quipuSelect.selectedIndex++; state.quipuWindowStart = 0; state.highlightRowIdx = null; renderKhipuScene(); }
  };
  els.quipuWindowSize.onchange = () => { state.quipuWindowSize = Number(els.quipuWindowSize.value); state.quipuWindowStart = 0; renderKhipuScene(); };
  els.quipuWinPrev.onclick = () => { state.quipuWindowStart = Math.max(0, state.quipuWindowStart - state.quipuWindowSize); renderKhipuScene(); };
  els.quipuWinNext.onclick = () => { state.quipuWindowStart += state.quipuWindowSize; renderKhipuScene(); };
  els.quipuGroupJump.onchange = () => {
    if (els.quipuGroupJump.value === '') return;
    state.quipuWindowStart = Number(els.quipuGroupJump.value);
    renderKhipuScene();
  };
  $('quipu-filter-btn').onclick = () => {
    if (state.schema === 'corpus') { els.fQu.value = els.quipuSelect.value; applyFilters(); }
    switchTab('table');
  };
  const syncEngines = opts => {
    khipuEngine.setOptions(opts);
    if (compareEngine) compareEngine.setOptions(opts);
  };
  els.quipuPhysicsToggle.onchange = () => syncEngines({ physicsEnabled: els.quipuPhysicsToggle.checked });
  els.quipuLabelsToggle.onchange = () => syncEngines({ showLabels: els.quipuLabelsToggle.checked });
  els.quipuBandsToggle.onchange = () => syncEngines({ showBands: els.quipuBandsToggle.checked });
  if (els.quipuMuseumToggle) {
    els.quipuMuseumToggle.onchange = () => syncEngines({ museumDarkStage: els.quipuMuseumToggle.checked });
  }
  if (els.quipuXrayToggle) {
    els.quipuXrayToggle.onchange = () => syncEngines({ xrayMode: els.quipuXrayToggle.checked });
  }
  if (els.quipuCompareBtn) {
    els.quipuCompareBtn.onclick = () => setCompareMode(!compareActive);
  }
  if (els.quipuCompare5Btn) {
    els.quipuCompare5Btn.onclick = () => {
      switchTab('match');
      setTimeout(() => {
        const wall = $('top5-visual-wall');
        if (wall) wall.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    };
  }
  if ($('btn-close-compare')) {
    $('btn-close-compare').onclick = () => setCompareMode(false);
  }

  // ================== BUSCADOR POR CÓDIGO (indexado diferido para arranque instantáneo) ==================
  let cordIndexBuilt = false;

  function ensureCordIndex() {
    if (cordIndexBuilt || state.schema !== 'corpus') return;
    cordIndexBuilt = true;
    const idx = state.codeIndex;
    const c = state.colIdx;
    const rows = state.rows;
    const hasUid = c.cuerda_uid != null;
    const hasSrc = c.cord_id_fuente != null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const qu = r[c.codigo_qu];
      if (hasUid && r[c.cuerda_uid]) {
        const k = r[c.cuerda_uid].toUpperCase();
        if (!idx.has(k)) idx.set(k, { type: 'cord', qu, rowIdx: i });
      }
      if (hasSrc && r[c.cord_id_fuente]) {
        const k = r[c.cord_id_fuente].toUpperCase();
        if (!idx.has(k)) idx.set(k, { type: 'cord', qu, rowIdx: i });
      }
    }
  }

  function buildCodeIndex() {
    cordIndexBuilt = false;
    const idx = new Map();
    const suggestions = [];
    const c = state.colIdx;
    const add = (code, entry, label) => {
      const k = String(code || '').trim().toUpperCase();
      if (!k || idx.has(k)) return;
      idx.set(k, entry);
      if (label) suggestions.push([String(code).trim(), label]);
    };

    if (state.schema === 'corpus') {
      // Indexar solo 582 unidades (QU/KH/Alias) al instante (~2ms); cuerdas individuales en idle
      for (const qu of state.quList) {
        const idxs = state.quMap.get(qu);
        const cnt = idxs.length;
        add(qu, { type: 'qu', qu }, `Khipu ${qu} · ${cnt} cuerdas`);
        const seenKh = new Set();
        for (let k = 0; k < cnt; k++) {
          const r = state.rows[idxs[k]];
          const kh = r[c.codigo_kh];
          if (kh && !seenKh.has(kh)) {
            seenKh.add(kh);
            add(kh, { type: 'kh', qu, kh }, `Ficha KH del khipu ${qu}`);
            if (c.alias != null && r[c.alias]) add(r[c.alias], { type: 'alias', qu }, `Alias del khipu ${qu}`);
          }
        }
      }
      const defer = window.requestIdleCallback || (fn => setTimeout(fn, 600));
      defer(() => ensureCordIndex());
    } else if (state.schema === 'huanuco') {
      const qu = state.quList[0];
      state.rows.forEach((r, i) => {
        const id = String(r[c.cuerda] || '').trim();
        add(id, { type: 'cuerda', qu, rowIdx: i },
          `Cuerda ${id} · ${r[c.color_ascher] || 'NULL'} · valor ${r[c.valor] || 'NULL'}`);
      });
    }

    state.codeIndex = idx;
    els.codeDatalist.innerHTML = suggestions
      .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
      .join('');
  }

  function lookupCode(raw) {
    ensureCordIndex();
    const q = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!q) return null;
    const idx = state.codeIndex;
    if (idx.has(q)) return { key: q, entry: idx.get(q) };

    // Completar ceros: QU1 -> QU0001, KH2 -> KH0002, AS1 -> AS001
    // (si hay varias opciones, priorizar khipu > ficha KH > alias > cuerda)
    const typeRank = { qu: 0, cuerda: 0, kh: 1, alias: 2, cord: 3 };
    const m = q.match(/^([A-Z_]+?)(\d+)$/);
    if (m) {
      let best = null;
      for (const w of [3, 4, 5]) {
        const k = m[1] + m[2].padStart(w, '0');
        if (!idx.has(k)) continue;
        const entry = idx.get(k);
        if (!best || typeRank[entry.type] < typeRank[best.entry.type]) best = { key: k, entry };
      }
      if (best) return best;
    }
    // Solo números en el corpus: interpretar como QU
    if (state.schema === 'corpus' && /^\d+$/.test(q)) {
      const k = 'QU' + q.padStart(4, '0');
      if (idx.has(k)) return { key: k, entry: idx.get(k) };
    }
    // Coincidencia parcial (prefijo): primero khipus/fichas/alias, luego cuerdas
    let cordHit = null;
    for (const [k, entry] of idx) {
      if (!k.startsWith(q)) continue;
      if (entry.type !== 'cord') return { key: k, entry };
      if (!cordHit) cordHit = { key: k, entry };
    }
    return cordHit;
  }

  function searchByCode(raw) {
    const st = els.codeStatus;
    if (!String(raw || '').trim()) {
      st.textContent = 'Escribe un código para buscar.';
      st.className = 'query-status err';
      return;
    }
    const res = lookupCode(raw);
    if (!res) {
      st.textContent = `No se encontró "${raw.trim()}".`;
      st.className = 'query-status err';
      return;
    }

    const { key, entry } = res;
    const c = state.colIdx;

    // En Huánuco el khipu usa las filas filtradas: si la cuerda está oculta, limpiar filtros
    if (state.schema === 'huanuco' && entry.rowIdx != null && !state.filtered.includes(entry.rowIdx)) {
      resetFilters(true);
    }

    els.quipuSelect.value = entry.qu;
    state.quipuWindowStart = 0;
    state.highlightRowIdx = entry.rowIdx ?? null;
    state.scrollToHighlight = true;

    if (entry.type === 'kh') {
      state.pendingFocus = { match: rec => rec.row[c.codigo_kh] === entry.kh, exact: true };
    } else if (entry.rowIdx != null) {
      state.pendingFocus = { match: rec => rec.rowIdx === entry.rowIdx, exact: false };
    } else {
      state.pendingFocus = null;
    }

    const cnt = state.quMap.get(entry.qu)?.length || 0;
    let msg;
    if (entry.type === 'qu') msg = `Khipu ${entry.qu} · ${cnt} cuerdas`;
    else if (entry.type === 'kh') msg = `Ficha ${key} → khipu ${entry.qu} (${cnt} cuerdas)`;
    else if (entry.type === 'alias') msg = `Alias ${key} → khipu ${entry.qu}`;
    else {
      const r = state.rows[entry.rowIdx];
      msg = state.schema === 'huanuco'
        ? `Cuerda #${key} · color ${r[c.color_ascher] || 'NULL'} · valor ${r[c.valor] || 'NULL'} (resaltada)`
        : `Cuerda ${key} → ${entry.qu} / ${r[c.codigo_kh]} · pos. #${r[c.posicion] || '—'} (resaltada)`;
    }
    st.textContent = `Encontrado: ${msg}`;
    st.className = 'query-status';

    switchTab('quipu');
    $('view-quipu').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.codeForm.addEventListener('submit', e => {
    e.preventDefault();
    searchByCode(els.codeInput.value);
  });

  // Atajo de teclado "/" para enfocar el buscador
  window.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (els.workspace.classList.contains('hidden') || !state.isKhipu) return;
    e.preventDefault();
    els.codeInput.focus();
    els.codeInput.select();
  });

  // ================== CARGA DE ARCHIVOS Y DATASETS LOCALES ==================
  async function loadServerDataset(path, displayName) {
    if (location.protocol === 'file:') {
      showToast('Abre con `node server/abrir_visor.js` o usa "Abrir .csv / .scv".');
      return false;
    }
    try {
      const res = await fetch(path);
      if (!res.ok) throw new Error(res.statusText);
      const text = await res.text();
      loadText(text, displayName);
      return true;
    } catch {
      showToast(`No se pudo cargar ${path}.`);
      return false;
    }
  }

  $('btn-load-huanuco').onclick = () => loadServerDataset('data/huanuco-QU10001.csv', 'huanuco-QU10001.csv');
  $('btn-load-corpus').onclick = () => loadServerDataset('data/quipus_hackathon.csv', 'quipus_hackathon.csv');

  function readFile(file) {
    if (!file) return;
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg|ico|tiff?)$/i.test(file.name)) {
      switchTab('vision');
      visionView.analyzeFile(file, state);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => loadText(reader.result, file.name);
    reader.onerror = () => showToast('Error al leer el archivo.');
    reader.readAsText(file, 'UTF-8');
  }

  $('btn-open').onclick = () => els.fileInput.click();
  $('btn-open-hero').onclick = () => els.fileInput.click();
  els.fileInput.onchange = e => { if (e.target.files[0]) readFile(e.target.files[0]); e.target.value = ''; };

  ['dragenter', 'dragover'].forEach(ev => window.addEventListener(ev, e => {
    e.preventDefault();
    els.dropzone.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(ev => window.addEventListener(ev, e => {
    e.preventDefault();
    els.dropzone.classList.remove('dragover');
  }));
  window.addEventListener('drop', e => {
    const file = e.dataTransfer?.files?.[0];
    if (file) readFile(file);
  });

  async function tryAutoLoad() {
    if (location.protocol === 'file:') {
      els.autoloadNote.innerHTML = 'Tip: al abrir por <code>file://</code> selecciona <code>data/quipus_hackathon.csv</code>, o ejecuta <code>node server/abrir_visor.js</code> para carga automática.';
      introSplash.setDataReady();
      return;
    }
    els.autoloadNote.textContent = 'Cargando data/quipus_hackathon.csv (37,526 filas)...';
    const ok = await loadServerDataset('data/quipus_hackathon.csv', 'quipus_hackathon.csv');
    if (!ok) {
      const ok2 = await loadServerDataset('data/huanuco-QU10001.csv', 'huanuco-QU10001.csv');
      if (!ok2) $('btn-retry-fetch').classList.remove('hidden');
    }
    introSplash.setDataReady();
  }
  $('btn-retry-fetch').onclick = tryAutoLoad;

  // Bloqueo SHA-256: solo arranca el intro del Quipukamayoc y carga los datos al ingresar la contraseña
  let appBooted = false;
  const authGate = App.createAuthGate(() => {
    if (!appBooted) {
      appBooted = true;
      if (introSplash.start) introSplash.start();
      tryAutoLoad();
    }
  });
  const btnLockApp = $('btn-lock-app');
  if (btnLockApp && authGate) btnLockApp.onclick = () => authGate.lock();

  // ================== MODO DEMO DEL JURADO (4 ACTOS GUIADOS) ==================
  const juryDock = $('jury-demo-dock');
  const juryCue = $('jury-demo-cue');
  const btnJuryDemo = $('btn-jury-demo');
  const btnJuryClose = $('btn-jury-close');

  const JURY_CUES = {
    1: 'Acto 1 (Punto I): QU0507 (#1) en Rayos X vs Huánuco · observa los grupos que coinciden y la cuerda NULL señalada en la barra de diagnóstico.',
    2: 'Acto 2 (Punto II): Ranking Top 5 y Duelo #5 QU0479 (69.62) vs #6 QU0467 (69.09) · +6.38 pts en Estructura Física (6 vs 8 subgrupos) definieron el orden.',
    3: 'Acto 3 (Punto III): Animando 1,000 mezclas Monte Carlo en vivo (p=0.005) + gráfico global de coincidencias Orden Original vs Mezclado.',
    4: 'Acto 4 (Bonus WOW): Motor CV v3 valida la foto real de museo de Huánuco en <100 ms (99% confianza, Auto-ROI, 24 cuerdas y 54 nodos).'
  };

  function pulseElement(el) {
    if (!el) return;
    el.classList.remove('demo-pulse');
    void el.offsetWidth;
    el.classList.add('demo-pulse');
  }

  async function runJuryAct(act) {
    if (juryDock) {
      juryDock.querySelectorAll('.jury-step-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.act) === act));
    }
    if (juryCue && JURY_CUES[act]) juryCue.textContent = JURY_CUES[act];

    // Asegurar corpus cargado para Actos 1, 2 y 3
    if (act <= 3 && state.schema !== 'corpus') {
      await loadServerDataset('data/quipus_hackathon.csv', 'quipus_hackathon.csv');
    }

    if (act === 1) {
      if (state.quMap.has('QU0507')) els.quipuSelect.value = 'QU0507';
      state.quipuWindowStart = 0;
      state.highlightRowIdx = null;
      if (els.quipuXrayToggle) {
        els.quipuXrayToggle.checked = true;
        khipuEngine.setOptions({ xrayMode: true });
      }
      setCompareMode(true);
      switchTab('quipu');
      setTimeout(() => {
        const audit = $('quipu-huanuco-audit');
        if (audit) { audit.scrollIntoView({ behavior: 'smooth', block: 'center' }); pulseElement(audit); }
      }, 120);
    } else if (act === 2) {
      switchTab('match');
      setTimeout(() => {
        const duel = $('duel-5-6');
        if (duel) { duel.scrollIntoView({ behavior: 'smooth', block: 'center' }); pulseElement(duel); }
      }, 150);
    } else if (act === 3) {
      switchTab('match');
      setTimeout(() => {
        const lab = $('mc-lab');
        const sel = $('mc-qu-select');
        if (sel && [...sel.options].some(o => o.value === 'QU0507') && sel.value !== 'QU0507') {
          sel.value = 'QU0507';
          sel.dispatchEvent(new Event('change'));
        }
        setTimeout(() => {
          const labEl = $('mc-lab');
          if (labEl) { labEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); pulseElement(labEl); }
          const animBtn = $('btn-animate-mc');
          if (animBtn) animBtn.click();
        }, 120);
      }, 120);
    } else if (act === 4) {
      switchTab('vision');
      setTimeout(() => {
        visionView.runMuseumDemo(state);
        const vEl = $('view-vision');
        if (vEl) vEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  }

  if (btnJuryDemo && juryDock) {
    btnJuryDemo.onclick = () => {
      const opening = juryDock.classList.contains('hidden');
      juryDock.classList.toggle('hidden', !opening);
      btnJuryDemo.classList.toggle('active', opening);
    };
  }
  if (btnJuryClose && juryDock) {
    btnJuryClose.onclick = () => {
      juryDock.classList.add('hidden');
      if (btnJuryDemo) btnJuryDemo.classList.remove('active');
    };
  }
  if (juryDock) {
    juryDock.querySelectorAll('.jury-step-btn').forEach(btn => {
      btn.onclick = () => runJuryAct(Number(btn.dataset.act));
    });
  }
})();
