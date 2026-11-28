// Vista de consulta rápida tipo RBQL con presets para Corpus y Modelo Huánuco
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  function createQueryView({ exprEl, presetsEl, statusEl, runBtn, clearBtn }, state, callbacks) {
    const esc = App.escHtml;

    function buildPresets() {
      let presets = [{ label: 'Primeras 100 filas', expr: 'index < 100' }];
      if (state.schema === 'corpus') {
        presets = [
          { label: 'Valores >= 1000', expr: "r.valor !== '' && Number(r.valor) >= 1000" },
          { label: 'Trenzado bicolor (:)', expr: "r.color.includes(':')" },
          { label: 'Color por tramos (| o -)', expr: "r.color.includes('|') || r.color.includes('-')" },
          { label: 'Más de 5 nudos', expr: "Number(r.n_nudos) > 5" },
          { label: 'Con incidencias', expr: "r.incidencias_json !== '[]' && r.incidencias_json !== ''" },
          { label: 'Conexión inferida / sin resolver', expr: "r.conexion_estado !== 'primary'" },
          { label: 'Cuerdas largas (> 50 cm)', expr: "r.longitud_cm !== '' && Number(r.longitud_cm) > 50" }
        ];
      } else if (state.schema === 'huanuco') {
        presets = [
          { label: 'Tramo estatal', expr: "r.tramo_comparado === 'estatal'" },
          { label: 'Tramo local', expr: "r.tramo_comparado === 'local'" },
          { label: 'Fuera del resumen', expr: "r.tramo_comparado === 'fuera_del_resumen'" },
          { label: 'Solo subsidiarias (3.1, 4.1)', expr: "r.cuerda.includes('.')" },
          { label: 'Valores >= 200', expr: "Number(r.valor) >= 200" },
          { label: 'Trenzado W:KB', expr: "r.color_ascher === 'W:KB'" }
        ];
      }
      presetsEl.innerHTML = presets.map(p =>
        `<button type="button" data-q="${esc(p.expr)}">${esc(p.label)}</button>`
      ).join('');
    }

    function run() {
      const code = exprEl.value.trim();
      if (!code) {
        state.customQueryFn = null;
        statusEl.textContent = 'Consulta vacía: mostrando todas las filas según filtros.';
        statusEl.className = 'query-status';
        callbacks.onApplied(false);
        return;
      }
      try {
        const fn = new Function('r', 'index', `return Boolean(${code});`);
        if (state.rows.length) {
          const sample = {};
          state.headers.forEach((h, i) => sample[h] = state.rows[0][i]);
          fn(sample, 0);
        }
        state.customQueryFn = fn;
        callbacks.onApplied(true);
        statusEl.textContent = `Consulta aplicada: ${state.filtered.length.toLocaleString('es-PE')} filas coinciden.`;
        statusEl.className = 'query-status';
      } catch (err) {
        statusEl.textContent = `Error en la expresión: ${err.message}`;
        statusEl.className = 'query-status err';
      }
    }

    presetsEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-q]');
      if (!btn) return;
      exprEl.value = btn.dataset.q;
      run();
    });

    runBtn.onclick = run;
    clearBtn.onclick = () => {
      exprEl.value = '';
      state.customQueryFn = null;
      statusEl.textContent = 'Consulta limpiada.';
      statusEl.className = 'query-status';
      callbacks.onApplied(false);
    };

    return { buildPresets, run };
  }

  App.createQueryView = createQueryView;
})();
