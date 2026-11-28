// Vista de KPIs y gráficos estadísticos (soporta Corpus completo y Modelo Huánuco)
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  function renderKpis(container, state) {
    const total = state.rows.length;
    const vis = state.filtered.length;
    const pct = total ? ((vis / total) * 100).toFixed(1) : '0.0';
    const c = state.colIdx;

    if (state.schema === 'huanuco') {
      let sumTotal = 0, sumEstatal = 0, cntEstatal = 0, sumLocal = 0, cntLocal = 0, sumFuera = 0, cntFuera = 0;
      let subs = 0, totalKnots = 0;

      for (const idx of state.filtered) {
        const r = state.rows[idx];
        const v = Number(r[c.valor]) || 0;
        const tramo = c.tramo_comparado != null ? r[c.tramo_comparado] : '';
        sumTotal += v;
        if ((r[c.cuerda] || '').includes('.')) subs++;
        totalKnots += App.describeKnotsBreakdown(r[c.valor]).knotCount;
        if (tramo === 'estatal') { sumEstatal += v; cntEstatal++; }
        else if (tramo === 'local') { sumLocal += v; cntLocal++; }
        else { sumFuera += v; cntFuera++; }
      }

      container.innerHTML = `
        <div class="kpi">
          <div class="kpi-label">Cuerdas (prim. / sub.)</div>
          <div class="kpi-val">${vis} <span style="font-size:13px; color:var(--muted);">(${vis - subs} + ${subs} sub)</span></div>
          <div class="kpi-sub">${totalKnots} nudos decimales totales</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Suma total (valor)</div>
          <div class="kpi-val">${sumTotal.toLocaleString('es-PE')}</div>
          <div class="kpi-sub">Suma de todos los nudos visibles</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Tramo estatal</div>
          <div class="kpi-val" style="color:#8c3b2b;">${sumEstatal.toLocaleString('es-PE')}</div>
          <div class="kpi-sub">${cntEstatal} cuerdas estatales</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Tramo local</div>
          <div class="kpi-val" style="color:var(--ok);">${sumLocal.toLocaleString('es-PE')}</div>
          <div class="kpi-sub">${cntLocal} cuerdas locales</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Fuera del resumen</div>
          <div class="kpi-val">${sumFuera.toLocaleString('es-PE')}</div>
          <div class="kpi-sub">${cntFuera} cuerdas (incl. subsidiarias)</div>
        </div>
      `;
      return;
    }

    if (state.schema !== 'corpus') {
      container.innerHTML = `
        <div class="kpi"><div class="kpi-label">Filas visibles</div><div class="kpi-val">${vis.toLocaleString('es-PE')}</div><div class="kpi-sub">${pct}% de ${total.toLocaleString('es-PE')}</div></div>
        <div class="kpi"><div class="kpi-label">Columnas</div><div class="kpi-val">${state.headers.length}</div><div class="kpi-sub">${state.visibleCols.size} visibles</div></div>
      `;
      return;
    }

    const quSet = new Set(), khSet = new Set(), colSet = new Set();
    let withVal = 0, sumVal = 0, maxVal = -Infinity, complete = 0, totalKnots = 0;

    for (const idx of state.filtered) {
      const r = state.rows[idx];
      quSet.add(r[c.codigo_qu]);
      khSet.add(r[c.codigo_kh]);
      if (r[c.color]) colSet.add(r[c.color]);
      totalKnots += Number(r[c.n_nudos]) || 0;
      const vStr = r[c.valor];
      if (vStr !== '' && vStr != null) {
        const v = Number(vStr);
        withVal++; sumVal += v;
        if (v > maxVal) maxVal = v;
      }
      const okC = r[c.estado_color] === 'un_codigo' || r[c.estado_color] === 'varios_codigos';
      const okV = r[c.estado_valor] === 'suma_de_valores_registrados' && vStr !== '';
      if (okC && okV && Number(r[c.posicion]) > 0) complete++;
    }

    const avgVal = withVal ? (sumVal / withVal).toFixed(1) : '—';
    container.innerHTML = `
      <div class="kpi">
        <div class="kpi-label">Cuerdas filtradas</div>
        <div class="kpi-val">${vis.toLocaleString('es-PE')}</div>
        <div class="kpi-sub">${pct}% de ${total.toLocaleString('es-PE')} totales</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Unidades QU / KH</div>
        <div class="kpi-val">${quSet.size} <span style="font-size:13px; color:var(--muted);">/ ${khSet.size}</span></div>
        <div class="kpi-sub">Quipus únicos en selección</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Nudos registrados</div>
        <div class="kpi-val">${totalKnots.toLocaleString('es-PE')}</div>
        <div class="kpi-sub">${complete.toLocaleString('es-PE')} cuerdas completas del reto</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Valor numérico</div>
        <div class="kpi-val">${withVal.toLocaleString('es-PE')}</div>
        <div class="kpi-sub">Prom: ${avgVal} · Máx: ${withVal ? maxVal.toLocaleString('es-PE') : '—'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Códigos de color</div>
        <div class="kpi-val">${colSet.size.toLocaleString('es-PE')}</div>
        <div class="kpi-sub">Combinaciones distintas</div>
      </div>
    `;
  }

  function renderStats(container, state) {
    const esc = App.escHtml;
    const rows = state.rows;
    const idxs = state.filtered;
    const total = idxs.length || 1;

    function countBy(colName, limit = 15, emptyLabel = '(NULL)') {
      const ci = state.colIdx[colName];
      if (ci == null) return [];
      const map = new Map();
      for (const i of idxs) {
        const v = rows[i][ci] || emptyLabel;
        map.set(v, (map.get(v) || 0) + 1);
      }
      return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
    }

    function sumBy(colName, valColName, limit = 15) {
      const ci = state.colIdx[colName], vi = state.colIdx[valColName];
      if (ci == null || vi == null) return [];
      const map = new Map();
      for (const i of idxs) {
        const k = rows[i][ci] || '(NULL)';
        const v = Number(rows[i][vi]) || 0;
        map.set(k, (map.get(k) || 0) + v);
      }
      return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
    }

    function cardBars(title, items, withSwatch = false, denom = total) {
      const max = items[0] ? items[0][1] : 1;
      const body = items.map(([k, v]) => {
        const w = Math.max(1, (v / max) * 100).toFixed(1);
        const pct = denom ? ((v / denom) * 100).toFixed(1) : '0.0';
        const sw = withSwatch && k !== '(NULL)'
          ? `<span class="swatch" style="background:${App.colors.colorToCss(k)};"></span>`
          : '';
        return `
          <div class="bar-row">
            <div class="bar-label" title="${esc(k)}">${sw}<span>${esc(k)}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
            <div class="bar-num">${v.toLocaleString('es-PE')} (${pct}%)</div>
          </div>`;
      }).join('');
      return `<div class="chart-card"><h3>${esc(title)}</h3>${body || '<p style="color:var(--muted);">Sin datos</p>'}</div>`;
    }

    if (state.schema === 'huanuco') {
      const sumTotal = idxs.reduce((acc, i) => acc + (Number(rows[i][state.colIdx.valor]) || 0), 0) || 1;
      container.innerHTML = [
        cardBars('Suma de valor por tramo_comparado', sumBy('tramo_comparado', 'valor', 10), false, sumTotal),
        cardBars('Cantidad de cuerdas por tramo_comparado', countBy('tramo_comparado', 10), false, total),
        cardBars('Suma de valor por color_ascher', sumBy('color_ascher', 'valor', 15), true, sumTotal),
        cardBars('Cantidad de cuerdas por color_ascher', countBy('color_ascher', 15), true, total)
      ].join('');
      return;
    }

    if (state.schema !== 'corpus') {
      const firstCol = state.headers[0];
      container.innerHTML = cardBars(`Top valores en "${firstCol}"`, countBy(firstCol, 15));
      return;
    }

    const cVal = state.colIdx.valor;
    const buckets = [
      ['NULL (vacío)', 0], ['1 – 9', 0], ['10 – 99', 0],
      ['100 – 999', 0], ['1,000 – 9,999', 0], ['10,000+', 0]
    ];
    for (const i of idxs) {
      const s = rows[i][cVal];
      if (s === '' || s == null) { buckets[0][1]++; continue; }
      const v = Number(s);
      if (v < 10) buckets[1][1]++;
      else if (v < 100) buckets[2][1]++;
      else if (v < 1000) buckets[3][1]++;
      else if (v < 10000) buckets[4][1]++;
      else buckets[5][1]++;
    }

    container.innerHTML = [
      cardBars('Top 15 códigos de color (selección actual)', countBy('color', 15), true),
      cardBars('Distribución de valor (magnitud decimal)', buckets),
      cardBars('Calidad: estado_color', countBy('estado_color', 10)),
      cardBars('Calidad: estado_valor', countBy('estado_valor', 10)),
      cardBars('Tipo de cuerda (conexion_estado)', countBy('conexion_estado', 10)),
      cardBars('Top 15 unidades codigo_qu (nº de cuerdas)', countBy('codigo_qu', 15))
    ].join('');
  }

  App.statsView = { renderKpis, renderStats };
})();
