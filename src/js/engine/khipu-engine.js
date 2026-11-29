// Coordinador modular de KhipuEngine (delega física a khipu-physics.js, sprites a khipu-sprites.js
// y renderizado 120 FPS por lotes a khipu-renderer.js; tooltip sin reflow ni thrashing de innerHTML).
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function makeRng(seed) {
    let s = (seed % 2147483647) || 1;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  }

  function describeKnotsBreakdown(valorStr) {
    if (valorStr === '' || valorStr == null || isNaN(Number(valorStr))) {
      return { text: 'Sin valor derivado (NULL)', knotCount: 0, parts: [] };
    }
    const val = Math.round(Number(valorStr));
    if (val <= 0) return { text: '0 (sin nudos)', knotCount: 0, parts: [] };

    const digits = String(val).split('').map(Number);
    const len = digits.length;
    const parts = [];
    let knotCount = 0;

    digits.forEach((d, idx) => {
      if (d === 0) return;
      const pow = Math.pow(10, len - 1 - idx);
      if (pow === 1) {
        knotCount += 1;
        parts.push(d === 1 ? '1×1 (nudo en ocho E)' : `${d}×1 (espiral L${d})`);
      } else {
        knotCount += d;
        parts.push(`${d}×${pow} (${d} simples S)`);
      }
    });

    return { text: `${val.toLocaleString('es-PE')} = ${parts.join(' + ')}`, knotCount, parts };
  }

  function buildKnotsSpec(valorStr, nNudosNum, estadoValor, maxOrderDigits) {
    const knots = [];
    const hasVal = valorStr !== '' && valorStr != null && !isNaN(Number(valorStr)) && Number(valorStr) > 0;
    const isDerived = !estadoValor || estadoValor === 'suma_de_valores_registrados';

    if (hasVal && isDerived) {
      const val = Math.round(Number(valorStr));
      const str = String(val);
      const orders = Math.max(3, maxOrderDigits || 3);
      const anchors = orders >= 4 ? [0.15, 0.36, 0.58, 0.80] : [0.22, 0.52, 0.80];

      for (let posFromRight = 0; posFromRight < str.length; posFromRight++) {
        const d = Number(str[str.length - 1 - posFromRight]);
        if (d === 0) continue;
        const anchorIdx = Math.max(0, anchors.length - 1 - posFromRight);
        const orderT = anchors[anchorIdx];

        if (posFromRight === 0) {
          knots.push({ kind: d === 1 ? 'eight' : 'long', turns: d, u: orderT, digit: d, power: 1, derived: true });
        } else {
          const count = Math.min(d, 9);
          const span = Math.min(0.16, (count - 1) * 0.025);
          for (let k = 0; k < count; k++) {
            const off = count === 1 ? 0 : lerp(-span * 0.5, span * 0.5, k / (count - 1));
            knots.push({
              kind: 'single', turns: 1, u: clamp(orderT + off, 0.09, 0.88),
              digit: d, power: Math.pow(10, posFromRight), derived: true
            });
          }
        }
      }
      return knots;
    }

    const rawCount = Math.min(Number(nNudosNum) || 0, 10);
    for (let k = 0; k < rawCount; k++) {
      const u = rawCount === 1 ? 0.45 : lerp(0.18, 0.78, k / (rawCount - 1));
      knots.push({ kind: 'unvalued', turns: 1, u, digit: null, power: null, derived: false });
    }
    return knots;
  }

  class KhipuEngine {
    constructor(canvas, tooltipEl, onSelectRow, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.tooltipEl = tooltipEl;
      this.onSelectRow = onSelectRow;
      this.staticPreview = !!opts.staticPreview;

      this.W = 960;
      this.H = 580;
      this.dpr = 1;
      this.barY = 70;
      this.barNodes = [];
      this.barMarks = [];
      this.cords = [];
      this.groups = [];
      this.zoneSpans = [];
      this.maxOrderDigits = 3;
      this.hasLenCm = false;
      this.minCm = 15;
      this.maxCm = 50;

      this.physicsEnabled = !this.staticPreview;
      this.showLabels = true;
      this.showBands = true;
      this.xrayMode = false;
      this.museumDarkStage = true;
      this._weaveDark = null;
      this._weaveLight = null;
      this._bgCache = null;
      this._bgCacheKey = '';
      this._barCache = null;
      this._barCacheKey = '';
      this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.mouse = { x: -1e4, y: -1e4, inside: false };
      this.grab = { cord: null, i: -1, downX: 0, downY: 0, moved: false };
      this.hoveredCord = null;
      this.selectedRowIdx = null;
      this._lastTipCord = null;
      this._cachedRect = null;
      this._cachedWrapW = 960;

      this.dirty = true;
      this.visible = true;
      this.rafId = 0;
      this.lastTime = performance.now();
      this._onWinInvalidate = null;
      this._visObserver = null;
      this._destroyed = false;

      if (!this.staticPreview) {
        this._bindEvents();
        this._observeVisibility();
      }
    }

    setOptions({ physicsEnabled, showLabels, showBands, museumDarkStage, xrayMode }) {
      if (typeof physicsEnabled === 'boolean') {
        this.physicsEnabled = physicsEnabled;
        if (!physicsEnabled) this.resetPose();
      }
      if (typeof showLabels === 'boolean') { this.showLabels = showLabels; this._bgCacheKey = ''; }
      if (typeof showBands === 'boolean') { this.showBands = showBands; this._bgCacheKey = ''; }
      if (typeof museumDarkStage === 'boolean') { this.museumDarkStage = museumDarkStage; this._bgCacheKey = ''; }
      if (typeof xrayMode === 'boolean') { this.xrayMode = xrayMode; this._bgCacheKey = ''; }
      this._wake();
    }

    setSelectedRow(rowIdx) {
      this.selectedRowIdx = rowIdx == null ? null : rowIdx;
      this._wake();
    }

    scrollToRow(rowIdx) {
      const c = this.cords.find(k => k.rowIdx === rowIdx);
      const wrap = this.canvas.parentElement;
      if (!c || !wrap) return;
      wrap.scrollLeft = Math.max(0, c.nodes[0].x - wrap.clientWidth / 2);
    }

    resetPose() {
      for (const c of this.cords) {
        for (const n of c.nodes) { n.x = n.ox = n.rx; n.y = n.oy = n.ry; }
        c.tasselLag = 0;
        c.atRest = true;
      }
      this._wake();
    }

    _wake() {
      if (this._destroyed || this.staticPreview) return;
      this.dirty = true;
      this._startLoop();
    }

    loadNormalizedCords(items) {
      const PHYS = App.khipuPhysics.PHYS;
      const rng = makeRng(items.length * 97 + 23);

      const primaries = [];
      const subsByParent = new Map();
      for (const it of items) {
        if (it.parentId) {
          if (!subsByParent.has(it.parentId)) subsByParent.set(it.parentId, []);
          subsByParent.get(it.parentId).push(it);
        } else {
          primaries.push(it);
        }
      }

      let maxVal = 0;
      for (const it of items) {
        const v = Number(it.valorStr);
        if (v > maxVal) maxVal = v;
      }
      this.maxOrderDigits = maxVal >= 1000 ? 4 : 3;

      const count = primaries.length;
      const spacing = count <= 14 ? 58 : count <= 26 ? 50 : 44;
      const padX = 86;

      let cursorX = padX;
      let prevGroup = null;
      const xs = [];
      const groupSpans = [];
      let curSpan = null;

      primaries.forEach(it => {
        const grp = it.tramo || it.grupo || '';
        if (prevGroup !== null && grp !== prevGroup) cursorX += 24;
        xs.push(cursorX);

        const subs = subsByParent.get(it.cordId) || [];
        const extraSubSpace = subs.length * 24;

        if (!curSpan || curSpan.label !== grp) {
          curSpan = { label: grp, xStart: cursorX, xEnd: cursorX + extraSubSpace, sumVal: 0 };
          groupSpans.push(curSpan);
        } else {
          curSpan.xEnd = cursorX + extraSubSpace;
        }
        const v = Number(it.valorStr);
        if (it.valorStr !== '' && !isNaN(v)) curSpan.sumVal += v;

        prevGroup = grp;
        cursorX += spacing + extraSubSpace;
      });

      this.groups = groupSpans;
      this.W = Math.max(820, (xs[xs.length - 1] || padX) + padX + 30);
      this.H = 580;

      // Cap a 1.75 DPR (1.25 en miniaturas estáticas) para nitidez Retina con mínima VRAM
      this.dpr = Math.min(window.devicePixelRatio || 1, this.staticPreview ? 1.25 : 1.75);
      this.canvas.style.width = `${this.W}px`;
      this.canvas.style.height = `${this.H}px`;
      this.canvas.width = Math.round(this.W * this.dpr);
      this.canvas.height = Math.round(this.H * this.dpr);
      this._bgCacheKey = '';
      this._barCacheKey = '';

      const x0 = 32, x1 = this.W - 32;
      const barCount = Math.max(28, Math.round((x1 - x0) / 22));
      this.barNodes = [];
      for (let i = 0; i < barCount; i++) {
        const t = i / (barCount - 1);
        const x = lerp(x0, x1, t);
        const sag = Math.sin(t * Math.PI) * 14;
        const y = this.barY + sag + (rng() - 0.5) * 1.4;
        this.barNodes.push({ x, y, j: (rng() - 0.5) * 1.2 });
      }
      this.barMarks = Array.from({ length: Math.round((x1 - x0) / 18) }, () => ({
        t: 0.06 + rng() * 0.88,
        len: 0.015 + rng() * 0.03,
        off: -5 + rng() * 10,
        tilt: (rng() - 0.5) * 3.5
      }));

      const validLens = primaries.map(it => it.lenCm).filter(v => v > 0 && isFinite(v));
      this.hasLenCm = validLens.length >= 2;
      const minCm = validLens.length ? Math.min(...validLens) : 15;
      const maxCm = validLens.length ? Math.max(...validLens) : 50;
      this.minCm = minCm;
      this.maxCm = maxCm;
      const spanCm = Math.max(10, maxCm - minCm);

      const totalSliceVal = primaries.reduce((s, it) => {
        const v = Number(it.valorStr);
        return s + (it.valorStr !== '' && !isNaN(v) ? v : 0);
      }, 0);
      const zMap = new Map();
      primaries.forEach((it, idx) => {
        const z = it.zone || '';
        if (!z) return;
        const cx = xs[idx];
        const v = (it.valorStr !== '' && !isNaN(Number(it.valorStr))) ? Number(it.valorStr) : 0;
        if (!zMap.has(z)) zMap.set(z, { zone: z, xStart: cx, xEnd: cx, sumVal: 0 });
        const cur = zMap.get(z);
        cur.xEnd = Math.max(cur.xEnd, cx);
        cur.sumVal += v;
      });
      const zLabels = { open: 'APERTURA', mid: 'CUERPO', close: 'CIERRE' };
      this.zoneSpans = [...zMap.values()].map(z => ({
        ...z,
        label: zLabels[z.zone] || z.zone.toUpperCase(),
        pct: totalSliceVal > 0 ? ((z.sumVal / totalSliceVal) * 100).toFixed(1) : '0.0'
      }));

      const allCords = [];
      primaries.forEach((it, idx) => {
        const cx = xs[idx];
        const barT = clamp((cx - x0) / (x1 - x0), 0.03, 0.97);
        const bp = this._barSample(barT);

        let pxLen = 335;
        if (it.lenCm > 0 && isFinite(it.lenCm)) {
          pxLen = Math.round(lerp(220, 365, clamp((it.lenCm - minCm) / spanCm, 0, 1)));
        }

        const n = Math.max(10, Math.round(pxLen / PHYS.segLen) + 1);
        const nodes = [];
        const lean = (rng() - 0.5) * 4;
        for (let i = 0; i < n; i++) {
          const u = i / (n - 1);
          const organic = Math.sin(u * Math.PI * 3 + idx * 1.3) * 1.5 * Math.sin(u * Math.PI);
          const x = bp.x + lean * u + organic;
          const y = bp.y + 11 + pxLen * u;
          nodes.push({ x, y, ox: x, oy: y, rx: x, ry: y, j: (rng() - 0.5) * 1.0 });
        }

        const cord = this._makeCordObject(it, nodes, barT, null, -1, rng, allCords.length);
        allCords.push(cord);

        const subs = subsByParent.get(it.cordId) || [];
        subs.forEach((subIt, sIdx) => {
          const attachNodeIdx = Math.min(cord.n - 3, 2 + sIdx);
          const anchor = cord.nodes[attachNodeIdx];
          const subLen = Math.round(pxLen * 0.68);
          const sn = Math.max(8, Math.round(subLen / PHYS.segLen) + 1);
          const sNodes = [];
          const dxSpread = 22 + sIdx * 18;
          for (let i = 0; i < sn; i++) {
            const u = i / (sn - 1);
            const x = anchor.x + dxSpread * Math.min(1, u * 2.4) + Math.sin(u * Math.PI * 2) * 1.2;
            const y = anchor.y + subLen * u;
            sNodes.push({ x, y, ox: x, oy: y, rx: x, ry: y, j: (rng() - 0.5) * 0.9 });
          }
          allCords.push(this._makeCordObject(subIt, sNodes, barT, cord, attachNodeIdx, rng, allCords.length));
        });
      });

      this.cords = allCords;
      this.hoveredCord = null;
      this.grab.cord = null;
      this._hideTooltip();
      this._wake();
    }

    _makeCordObject(it, nodes, barT, parentCord, parentNodeIdx, rng, idx) {
      let total = 0;
      for (let i = 0; i < nodes.length - 1; i++) {
        total += Math.hypot(nodes[i + 1].x - nodes[i].x, nodes[i + 1].y - nodes[i].y);
      }
      const colorSpec = App.colors.parseCordColor(it.colorRaw);
      const cordType = parentCord
        ? { short: 'Subsidiaria', label: `Subsidiaria de cuerda #${parentCord.cordId}`, style: 'solid' }
        : App.colors.describeCordType(it.conexionEstado);

      const breakdown = describeKnotsBreakdown(it.valorStr);
      const nNudos = it.nNudos != null ? it.nNudos : breakdown.knotCount;
      const knots = buildKnotsSpec(it.valorStr, nNudos, it.estadoValor, this.maxOrderDigits);

      const strandCount = parentCord ? 8 : 11;
      const strands = Array.from({ length: strandCount }, (_, s) => ({
        r: s / (strandCount - 1) - 0.5 + (rng() - 0.5) * 0.07,
        len: (parentCord ? 22 : 30) + rng() * 14,
        bend: (rng() - 0.5) * 7,
        lw: (parentCord ? 1.4 : 1.75) + rng() * 0.7,
        layer: s % 3
      }));

      const hasVal = it.valorStr !== '' && it.valorStr != null && !isNaN(Number(it.valorStr));
      const cordStatus = hasVal
        ? 'valued'
        : (it.estadoValor === 'sin_nudos_registrados' ? 'knotless_intact' : 'damaged_null');
      const colorMissing = !it.colorRaw ||
        it.estadoColor === 'sin_registro_color' ||
        it.estadoColor === 'sin_codigo_completo';

      return {
        _idx: idx,
        atRest: true,
        _restSprite: null,
        _restKey: '',
        _pinShiftX: 0,
        _pinShiftY: 0,
        rowIdx: it.rowIdx,
        row: it.row,
        colIdx: it.colIdx,
        cordId: it.cordId,
        title: it.title,
        isSub: !!parentCord,
        parentCord,
        parentNodeIdx,
        barT,
        n: nodes.length,
        rest: total / (nodes.length - 1),
        nodes,
        colorRaw: it.colorRaw,
        colorSpec,
        cordType,
        valorStr: it.valorStr,
        estadoValor: it.estadoValor || '',
        estadoColor: it.estadoColor || '',
        cordStatus,
        colorMissing,
        hasIncidencia: !!it.hasIncidencia,
        zone: it.zone || '',
        twistDir: rng() > 0.5 ? 1 : -1,
        nNudos,
        breakdown,
        posicion: it.posicion,
        grupo: it.grupo,
        tramo: it.tramo,
        lenCm: it.lenCm,
        knots,
        strands,
        tasselLag: 0
      };
    }

    _barSample(t) {
      const f = clamp(t, 0, 1) * (this.barNodes.length - 1);
      const i = clamp(Math.floor(f), 0, this.barNodes.length - 2);
      const u = f - i;
      const a = this.barNodes[i], b = this.barNodes[i + 1];
      return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    }

    _sampleCord(c, u) {
      const f = clamp(u, 0, 1) * (c.n - 1);
      const i = clamp(Math.floor(f), 0, c.n - 2);
      const t = f - i;
      const a = c.nodes[i], b = c.nodes[i + 1];
      const i0 = i > 0 ? i - 1 : 0;
      const i1 = i + 2 < c.n ? i + 2 : c.n - 1;
      const A = c.nodes[i0], B = c.nodes[i1];
      return {
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        angle: Math.atan2(B.y - A.y, B.x - A.x),
        stretch: Math.hypot(B.x - A.x, B.y - A.y) / ((i1 - i0) * c.rest)
      };
    }

    _segmentAt(c, u) {
      const segs = c.colorSpec.segments;
      return segs[clamp(Math.floor(u * segs.length), 0, segs.length - 1)];
    }

    // ================== EVENTOS DE PUNTERO SIN REFLOW ==================
    _toLocal(e) {
      if (!this._cachedRect) {
        this._cachedRect = this.canvas.getBoundingClientRect();
        this._cachedWrapW = this.canvas.parentElement ? this.canvas.parentElement.clientWidth : this.W;
      }
      const r = this._cachedRect;
      const sx = r.width > 0 ? this.W / r.width : 1;
      const sy = r.height > 0 ? this.H / r.height : 1;
      return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
    }

    _nearestNode(x, y, maxD) {
      const maxD2 = maxD * maxD;
      let bestCord = null, bestI = -1, bd2 = maxD2;
      const cords = this.cords;
      for (let ci = 0; ci < cords.length; ci++) {
        const c = cords[ci];
        // Filtro rápido X antes de recorrer nodos (~5× menos comparaciones)
        const rx0 = c.nodes[0].x;
        if (c.atRest && Math.abs(rx0 - x) > maxD + 16) continue;
        const nodes = c.nodes;
        for (let i = 1; i < c.n; i++) {
          const dx = nodes[i].x - x;
          const dy = nodes[i].y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bd2) { bd2 = d2; bestCord = c; bestI = i; }
        }
      }
      return bestCord ? { cord: bestCord, i: bestI } : null;
    }

    _bindEvents() {
      const cv = this.canvas;
      const PHYS = App.khipuPhysics.PHYS;
      const invalidateRect = () => { this._cachedRect = null; };
      this._onWinInvalidate = invalidateRect;
      window.addEventListener('resize', invalidateRect, { passive: true });
      window.addEventListener('scroll', invalidateRect, { passive: true });
      if (cv.parentElement) cv.parentElement.addEventListener('scroll', invalidateRect, { passive: true });

      cv.addEventListener('pointerenter', () => { this._cachedRect = null; }, { passive: true });

      cv.addEventListener('pointermove', e => {
        const p = this._toLocal(e);
        this.mouse.x = p.x;
        this.mouse.y = p.y;
        this.mouse.inside = true;

        if (this.grab.cord) {
          if (Math.hypot(p.x - this.grab.downX, p.y - this.grab.downY) > 6) this.grab.moved = true;
          this._positionTooltip(this.grab.cord, p.x, p.y);
          this._wake();
          return;
        }

        const hit = this._nearestNode(p.x, p.y, PHYS.grabRadius);
        const nextHov = hit ? hit.cord : null;
        if (nextHov !== this.hoveredCord) {
          this.hoveredCord = nextHov;
          cv.style.cursor = nextHov ? (this.physicsEnabled ? 'grab' : 'pointer') : 'default';
        }
        if (nextHov) this._positionTooltip(nextHov, p.x, p.y);
        else this._hideTooltip();
        this._wake();
      });

      cv.addEventListener('pointerdown', e => {
        this._cachedRect = null;
        const p = this._toLocal(e);
        this.mouse.x = p.x; this.mouse.y = p.y; this.mouse.inside = true;
        const hit = this._nearestNode(p.x, p.y, PHYS.grabRadius);
        if (!hit) return;
        this.grab.cord = hit.cord;
        this.grab.i = hit.i;
        this.grab.downX = p.x;
        this.grab.downY = p.y;
        this.grab.moved = false;
        hit.cord.atRest = false;
        this._wake();
        if (this.physicsEnabled) {
          e.preventDefault();
          cv.setPointerCapture(e.pointerId);
          cv.style.cursor = 'grabbing';
          cv.style.touchAction = 'none';
        }
      });

      const release = () => {
        if (!this.grab.cord) return;
        const clicked = !this.grab.moved ? this.grab.cord : null;
        this.grab.cord = null;
        this.grab.i = -1;
        this._wake();
        cv.style.touchAction = 'pan-y';
        const hit = this._nearestNode(this.mouse.x, this.mouse.y, PHYS.grabRadius);
        cv.style.cursor = hit ? (this.physicsEnabled ? 'grab' : 'pointer') : 'default';
        if (clicked && this.onSelectRow) this.onSelectRow(clicked.rowIdx);
      };

      cv.addEventListener('pointerup', release);
      cv.addEventListener('pointercancel', release);
      cv.addEventListener('pointerleave', () => {
        if (!this.grab.cord) {
          this.mouse.inside = false;
          this.hoveredCord = null;
          cv.style.cursor = 'default';
          this._hideTooltip();
          this._wake();
        }
      });
    }

    // Actualiza el HTML del tooltip SOLO cuando cambia la cuerda y mueve por GPU translate3d!
    _positionTooltip(c, localX, localY) {
      if (!this.tooltipEl) return;
      if (this._lastTipCord !== c) {
        this._lastTipCord = c;
        const esc = App.escHtml;
        const sw = App.colors.colorToCss(c.colorRaw);
        const valText = c.valorStr === ''
          ? (c.cordStatus === 'knotless_intact' ? 'Sin nudos (íntegra)' : 'NULL · deterioro / no derivable')
          : Number(c.valorStr).toLocaleString('es-PE');

        const statusBadge = c.cordStatus === 'valued'
          ? '<span class="badge ok">Íntegra</span>'
          : (c.cordStatus === 'knotless_intact'
            ? '<span class="badge">Sin nudos</span>'
            : '<span class="badge warn">⚠ NULL</span>');
        const zoneLabels = { open: 'Apertura (Bloque A)', mid: 'Cuerpo (Bloque B)', close: 'Cierre (Resumen)' };

        this.tooltipEl.innerHTML = `
          <div class="cord-tooltip-head">
            <span>${esc(c.title)} · Cuerda #${esc(c.cordId)}</span>
            <span>${statusBadge}</span>
          </div>
          <div class="cord-tooltip-grid">
            <span class="k">Color</span>
            <span class="v"><span class="swatch" style="background:${sw};"></span>${esc(c.colorRaw || 'NULL')}${c.colorMissing ? ' ⚠' : ''}</span>
            <span class="k">Detalle</span>
            <span class="v" style="font-weight:400; font-family:var(--sans);">${esc(c.colorSpec.summary)}</span>
            <span class="k">Valor (suma)</span>
            <span class="v">${esc(valText)}</span>
            <span class="k">Desglose</span>
            <span class="v" style="font-weight:400; font-family:var(--sans);">${esc(c.breakdown.text)}</span>
            <span class="k">Nudos</span>
            <span class="v">${c.nNudos} nudo(s) · Torsión ${c.twistDir > 0 ? 'S' : 'Z'}</span>
            ${c.zone ? `<span class="k">Zona Khipu</span><span class="v">${esc(zoneLabels[c.zone] || c.zone)}</span>` : ''}
            ${c.tramo ? `<span class="k">Tramo</span><span class="v">${esc(c.tramo)}</span>` : `<span class="k">Grupo / Long</span><span class="v">G${esc(c.grupo || '—')} · ${c.lenCm ? `${c.lenCm} cm` : 'NULL'}</span>`}
          </div>
        `;
        this.tooltipEl.classList.remove('hidden');
      }

      const wrap = this.canvas.parentElement;
      const scrollL = wrap ? wrap.scrollLeft : 0;
      const viewW = this._cachedWrapW || this.W;
      const r = this._cachedRect;
      const cssX = r && this.W > 0 ? localX * (r.width / this.W) : localX;
      const cssY = r && this.H > 0 ? localY * (r.height / this.H) : localY;
      const cssH = r && r.height > 0 ? r.height : this.H;
      const tipW = 310, tipH = 220;
      let left = cssX + 18;
      if (left + tipW > scrollL + viewW - 10) left = Math.max(scrollL + 10, cssX - tipW - 18);
      const top = clamp(cssY - 24, 10, Math.max(10, cssH - tipH - 10));
      this.tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    }

    _hideTooltip() {
      if (this._lastTipCord !== null && this.tooltipEl) {
        this._lastTipCord = null;
        this.tooltipEl.classList.add('hidden');
      }
    }

    render() {
      App.khipuRenderer.renderFrame(this);
    }

    _startLoop() {
      if (this.rafId || !this.visible) return;
      this.lastTime = performance.now();
      const tick = now => {
        this.rafId = 0;
        if (!this.visible) return;
        const dt = Math.min((now - this.lastTime) / 1000, 0.04);
        this.lastTime = now;
        const moving = App.khipuPhysics.stepPhysics(this, dt);
        if (moving || this.dirty) {
          this.render();
          this.dirty = false;
        }
        if (moving || this.dirty) {
          this.rafId = requestAnimationFrame(tick);
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    _observeVisibility() {
      const obs = new IntersectionObserver(entries => {
        this.visible = entries[0].isIntersecting;
        if (this.visible) this._wake();
      }, { rootMargin: '100px' });
      obs.observe(this.canvas);
      this._visObserver = obs;
    }

    // Libera timers, listeners, observers y cachés offscreen para evitar fugas de memoria
    destroy() {
      this._destroyed = true;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      if (this._visObserver) {
        this._visObserver.disconnect();
        this._visObserver = null;
      }
      if (this._onWinInvalidate) {
        window.removeEventListener('resize', this._onWinInvalidate);
        window.removeEventListener('scroll', this._onWinInvalidate);
        if (this.canvas && this.canvas.parentElement) {
          this.canvas.parentElement.removeEventListener('scroll', this._onWinInvalidate);
        }
        this._onWinInvalidate = null;
      }
      if (this._bgCache) { this._bgCache.width = 0; this._bgCache.height = 0; this._bgCache = null; }
      if (this._barCache) { this._barCache.width = 0; this._barCache.height = 0; this._barCache = null; }
      for (let i = 0; i < this.cords.length; i++) {
        const sp = this.cords[i]._restSprite;
        if (sp) { sp.width = 0; sp.height = 0; this.cords[i]._restSprite = null; }
      }
      this.cords = [];
    }
  }

  App.KhipuEngine = KhipuEngine;
  App.describeKnotsBreakdown = describeKnotsBreakdown;
})();
