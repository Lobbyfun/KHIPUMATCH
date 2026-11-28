// Panel lateral (drawer) con detalle completo de la cuerda y desglose decimal de nudos
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  function createDrawer({ backdrop, titleEl, summaryEl, actionsEl, bodyEl, closeBtn }, callbacks) {
    function close() { backdrop.classList.add('hidden'); }
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    function open(state, rowIdx) {
      const r = state.rows[rowIdx];
      const c = state.colIdx;
      const esc = App.escHtml;

      if (state.schema === 'corpus') {
        const colSpec = App.colors.parseCordColor(r[c.color]);
        const cordType = App.colors.describeCordType(r[c.conexion_estado]);
        const bd = App.describeKnotsBreakdown(r[c.valor]);
        const val = r[c.valor] === '' ? 'NULL (sin valor derivado)' : Number(r[c.valor]).toLocaleString('es-PE');

        titleEl.textContent = `${r[c.codigo_qu]} · ${r[c.codigo_kh]} (pos. #${r[c.posicion] || '—'})`;
        summaryEl.classList.remove('hidden');
        summaryEl.innerHTML = `
          <div><strong>Color:</strong> <span class="swatch" style="background:${App.colors.colorToCss(r[c.color])};"></span><code>${esc(r[c.color] || 'NULL')}</code> — ${esc(colSpec.summary)}</div>
          <div><strong>Suma de nudos (valor):</strong> <code>${esc(val)}</code> · ${esc(r[c.n_nudos] || '0')} nudo(s) registrado(s)</div>
          <div><strong>Desglose decimal:</strong> ${esc(bd.text)}</div>
          <div><strong>Tipo de cuerda:</strong> ${esc(cordType.label)} · Grupo: <code>${esc(r[c.grupo_ordinal] || '—')}</code> · Longitud: <code>${r[c.longitud_cm] ? `${esc(r[c.longitud_cm])} cm` : 'NULL'}</code></div>
        `;
        actionsEl.innerHTML = `
          <button id="drw-view-quipu" class="primary">Ver Khipu ${esc(r[c.codigo_qu])}</button>
          <button id="drw-filter-qu">Filtrar tabla por ${esc(r[c.codigo_qu])}</button>
        `;
        const qu = r[c.codigo_qu];
        document.getElementById('drw-view-quipu').onclick = () => { close(); callbacks.onViewQuipu(qu); };
        document.getElementById('drw-filter-qu').onclick = () => { close(); callbacks.onFilterQuipu(qu); };
      } else if (state.schema === 'huanuco') {
        const cordId = r[c.cuerda] || '';
        const isSub = cordId.includes('.');
        const parentId = isSub ? cordId.split('.')[0] : null;
        const colRaw = r[c.color_ascher] || '';
        const colSpec = App.colors.parseCordColor(colRaw);
        const bd = App.describeKnotsBreakdown(r[c.valor]);
        const tramo = c.tramo_comparado != null ? r[c.tramo_comparado] : '—';

        titleEl.textContent = `Cuerda #${cordId} (${isSub ? `Subsidiaria de #${parentId}` : 'Primaria'})`;
        summaryEl.classList.remove('hidden');
        summaryEl.innerHTML = `
          <div><strong>Color Ascher:</strong> <span class="swatch" style="background:${App.colors.colorToCss(colRaw)};"></span><code>${esc(colRaw || 'NULL')}</code> — ${esc(colSpec.summary)}</div>
          <div><strong>Suma de nudos (valor):</strong> <code>${esc(r[c.valor] || 'NULL')}</code> (${bd.knotCount} nudo(s) decimales)</div>
          <div><strong>Desglose posicional:</strong> ${esc(bd.text)}</div>
          <div><strong>Tipo de cuerda:</strong> ${isSub ? `Subsidiaria atada a cuerda #${esc(parentId)}` : 'Colgante primaria'} · Tramo: <code>${esc(tramo)}</code></div>
        `;
        actionsEl.innerHTML = '';
      } else {
        titleEl.textContent = `Fila #${rowIdx + 1}`;
        summaryEl.classList.add('hidden');
        actionsEl.innerHTML = '';
      }

      const colorField = state.schema === 'huanuco' ? 'color_ascher' : 'color';
      bodyEl.innerHTML = state.headers.map((h, i) => {
        const v = r[i] ?? '';
        let valHtml = v === '' ? `<span class="null-cell">NULL (vacío)</span>` : esc(v);
        if (state.isKhipu && h === colorField && v) {
          valHtml = `<span class="swatch" style="background:${App.colors.colorToCss(v)};"></span>${valHtml}`;
        }
        return `<div class="kv-k rc-${i % 10}">${esc(h)}</div><div class="kv-v">${valHtml}</div>`;
      }).join('');

      backdrop.classList.remove('hidden');
    }

    return { open, close };
  }

  App.createDrawer = createDrawer;
})();
