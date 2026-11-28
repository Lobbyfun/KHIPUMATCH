// Vista de Tabla Rainbow CSV (paginada, ordenable y compatible con Corpus y Modelo Huánuco)
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  const KEY_KHIPU_COLS = [
    'codigo_qu', 'codigo_kh', 'alias', 'posicion', 'posicion_cm',
    'color', 'valor', 'estado_color', 'estado_valor',
    'n_nudos', 'grupo_ordinal', 'longitud_cm', 'conexion_estado', 'incidencias_json'
  ];

  function createTableView(els, state, callbacks) {
    const esc = App.escHtml;

    function buildColBar() {
      const presets = state.schema === 'corpus' ? `
        <strong>Vistas:</strong>
        <button type="button" data-col-preset="key" style="padding:2px 8px; font-size:11.5px;">Clave reto (14)</button>
        <button type="button" data-col-preset="all" style="padding:2px 8px; font-size:11.5px;">Todas (${state.headers.length})</button>
        <span style="margin:0 4px; color:var(--border);">|</span>
      ` : '';
      const chips = state.headers.map((h, i) => {
        const on = state.visibleCols.has(h);
        return `<span class="col-chip ${on ? '' : 'off'} rc-${i % 10}" data-col-name="${esc(h)}">${esc(h)}</span>`;
      }).join('');
      els.colBar.innerHTML = presets + chips;
    }

    function render() {
      const cols = state.headers
        .map((h, i) => ({ h, i }))
        .filter(c => state.visibleCols.has(c.h));

      els.thead.innerHTML = `<tr><th style="width:52px; color:var(--muted); cursor:default;">#</th>` +
        cols.map(({ h, i }) => {
          const ind = state.sortCol === i ? (state.sortDir === 1 ? '▲' : '▼') : '';
          return `<th class="rc-${i % 10}" data-col="${i}" title="Columna ${i + 1}: ${esc(h)} (clic para ordenar)">${esc(h)}<span class="sort-ind">${ind}</span></th>`;
        }).join('') + `</tr>`;

      const total = state.filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
      state.page = Math.min(state.page, totalPages);
      const start = (state.page - 1) * state.pageSize;
      const end = Math.min(start + state.pageSize, total);

      const colorColIdx = state.schema === 'corpus'
        ? state.colIdx.color
        : (state.schema === 'huanuco' ? state.colIdx.color_ascher : -1);
      const cuerdaColIdx = state.schema === 'huanuco' ? state.colIdx.cuerda : -1;
      const frag = [];

      for (let k = start; k < end; k++) {
        const rowIdx = state.filtered[k];
        const r = state.rows[rowIdx];
        let tds = `<td style="color:var(--muted);">${rowIdx + 1}</td>`;
        for (const { i } of cols) {
          const val = r[i] ?? '';
          if (val === '') {
            tds += `<td class="null-cell" title="${esc(state.headers[i])}: NULL">NULL</td>`;
          } else if (i === colorColIdx) {
            const bg = App.colors.colorToCss(val);
            tds += `<td class="rc-${i % 10}" title="${esc(state.headers[i])}: ${esc(val)}"><span class="swatch" style="background:${bg};"></span>${esc(val)}</td>`;
          } else if (i === cuerdaColIdx && val.includes('.')) {
            tds += `<td class="rc-${i % 10}" title="Cuerda subsidiaria de #${esc(val.split('.')[0])}">↳ ${esc(val)} <span class="badge" style="font-size:10px; padding:0 5px;">sub</span></td>`;
          } else {
            tds += `<td class="rc-${i % 10}" title="${esc(state.headers[i])}: ${esc(val)}">${esc(val)}</td>`;
          }
        }
        frag.push(`<tr data-row="${rowIdx}">${tds}</tr>`);
      }

      els.tbody.innerHTML = frag.length
        ? frag.join('')
        : `<tr><td colspan="${cols.length + 1}" style="text-align:center; padding:26px; color:var(--muted);">No hay filas que coincidan con los filtros actuales.</td></tr>`;

      els.pagerInfo.textContent = total
        ? `Mostrando ${(start + 1).toLocaleString('es-PE')}–${end.toLocaleString('es-PE')} de ${total.toLocaleString('es-PE')} filas`
        : '0 filas';
      els.pgNum.textContent = `Pág. ${state.page} / ${totalPages}`;
      els.pgFirst.disabled = els.pgPrev.disabled = state.page <= 1;
      els.pgNext.disabled = els.pgLast.disabled = state.page >= totalPages;
    }

    els.colBar.addEventListener('click', e => {
      const presetBtn = e.target.closest('[data-col-preset]');
      if (presetBtn) {
        const p = presetBtn.dataset.colPreset;
        state.visibleCols = new Set(p === 'all' ? state.headers : state.headers.filter(h => KEY_KHIPU_COLS.includes(h)));
        buildColBar();
        render();
        return;
      }
      const chip = e.target.closest('.col-chip');
      if (chip) {
        const name = chip.dataset.colName;
        if (state.visibleCols.has(name)) {
          if (state.visibleCols.size > 1) state.visibleCols.delete(name);
        } else {
          state.visibleCols.add(name);
        }
        buildColBar();
        render();
      }
    });

    els.thead.addEventListener('click', e => {
      const th = e.target.closest('th[data-col]');
      if (th) callbacks.onSort(Number(th.dataset.col));
    });

    els.tbody.addEventListener('click', e => {
      const tr = e.target.closest('tr[data-row]');
      if (tr) callbacks.onSelectRow(Number(tr.dataset.row));
    });

    els.pageSize.onchange = () => { state.pageSize = Number(els.pageSize.value); state.page = 1; render(); };
    els.pgFirst.onclick = () => { state.page = 1; render(); };
    els.pgPrev.onclick = () => { if (state.page > 1) { state.page--; render(); } };
    els.pgNext.onclick = () => { state.page++; render(); };
    els.pgLast.onclick = () => { state.page = Math.max(1, Math.ceil(state.filtered.length / state.pageSize)); render(); };

    return { buildColBar, render, KEY_KHIPU_COLS };
  }

  App.createTableView = createTableView;
})();
