// Vista Escáner Visual de Khipus:
// Lee cualquier formato de imagen (PNG, JPG, WEBP, GIF, BMP, AVIF, SVG...), valida si contiene un Khipu
// con Motor CV v3 (Auto-ROI de museo + Crestas 1D + Textura |Gy|) y permite potenciar opcionalmente con Gemini Vision.
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const esc = App.escHtml;

  function createVisionView(container, callbacks) {
    let lastAnalysis = null;
    let lastImgEl = null;
    let lastFileName = '';
    let geminiApiKey = ''; // Volátil solo en RAM (nunca se guarda en disco/storage)
    let aiState = { loading: false, error: '', result: null };

    function buildResearchNarrative(a) {
      const lines = [];
      const roiNote = a.roi && a.roi.hasBoard
        ? ` (tras aislar automáticamente el tablero/vitrina de museo de ${a.roi.x1 - a.roi.x0 + 1}×${a.roi.y1 - a.roi.y0 + 1}px excluyendo pared y carteles)`
        : '';
      lines.push(
        `El motor <strong>${esc(a.engineVersion || 'CV v3')}</strong> identificó un ejemplar con <strong>${a.nCords} cuerdas colgantes principales</strong> organizadas en <strong>${a.nGroups} ${a.nGroups === 1 ? 'bloque continuo' : 'subgrupos físicos'}</strong>${roiNote}, con <strong>${a.totalKnots} agrupaciones de nudos</strong> y una suma decimal estimada de <strong>${a.totalSum.toLocaleString('es-PE')}</strong>.`
      );
      if (a.totalSum > 0) {
        const bipDist = Math.abs(a.pEst - 51.55);
        const cieDist = Math.abs(a.pCierre - 25.77);
        lines.push(
          `<strong>Arquitectura Numérica (base Huánuco QU10001):</strong> presenta una bipartición interna de <strong>${a.pEst}% / ${(100 - a.pEst).toFixed(1)}%</strong> (${bipDist < 12 ? 'muy cercana al equilibrio dual 51.55% / 48.45% de Huánuco' : 'con asimetría respecto al 51.55% de Huánuco'}) y un tramo de cierre que concentra el <strong>${a.pCierre}%</strong> del total (${cieDist < 8 ? 'coherente con el cierre sumatorio del 25.77% en Huánuco' : 'diferente del peso de cierre de 25.77% en Huánuco'}).`
        );
      } else {
        lines.push(
          `<strong>Arquitectura Numérica:</strong> no se detectaron abultamientos suficientes para derivar sumas decimales; siguiendo nuestra regla de <strong>cero imputación</strong>, los tramos ilegibles no se rellenan artificialmente.`
        );
      }
      lines.push(
        `<strong>Patrón Cromático Ascher:</strong> se clasificaron <strong>${a.uniqColors.length} códigos cromáticos</strong> (${a.uniqColors.slice(0, 8).join(', ')}) con una tasa de alternancia <code>R = ${a.rAlt}</code> (referencia Huánuco: <code>0.593</code>)${a.hasBicolor ? ' y presencia de <strong>cuerdas bicolores torcidas (:)</strong>, marcador estructural típico de encabezados o cierres en el sistema Ascher' : ''}.`
      );
      if (a.roi && a.roi.isDarkBoard) {
        lines.push(
          `<strong>Regla Arqueológica de Remate (Ascher/OKR):</strong> los pequeños nudos terminales de tope en el 20% inferior de cada cuerda (que evitan que la fibra se deshilache) se excluyen automáticamente del conteo decimal de unidades (<code>1s</code>).`
        );
      }
      return lines;
    }

    function findClosestCorpusQuipus(a, state) {
      if (!state || state.schema !== 'corpus' || !state.quList.length) return [];
      const c = state.colIdx;
      const scored = [];
      for (const qu of state.quList) {
        const idxs = state.quMap.get(qu) || [];
        const n = idxs.length;
        if (n < 6 || n > 85) continue;
        let withVal = 0, total = 0;
        const gSet = new Set();
        for (const ri of idxs) {
          const r = state.rows[ri];
          if (r[c.grupo_uid]) gSet.add(r[c.grupo_uid]);
          const v = r[c.valor];
          if (v !== '' && v != null && !isNaN(Number(v))) { withVal++; total += Number(v); }
        }
        if (withVal / n < 0.85 || total <= 0) continue;
        const dN = Math.abs(n - a.nCords) / Math.max(10, a.nCords);
        const dG = Math.abs(gSet.size - a.nGroups) / Math.max(3, a.nGroups);
        const sim = Math.max(0, 100 - dN * 50 - dG * 35);
        const r0 = state.rows[idxs[0]];
        scored.push({
          qu,
          kh: r0[c.codigo_kh] || '',
          alias: r0[c.alias] || '',
          n,
          nGroups: gSet.size,
          sim: +sim.toFixed(1)
        });
      }
      scored.sort((x, y) => y.sim - x.sim);
      return scored.slice(0, 3);
    }

    function encodeImageForAi(imgEl) {
      const maxDim = 1024;
      const natW = imgEl.naturalWidth || imgEl.width;
      const natH = imgEl.naturalHeight || imgEl.height;
      const sc = Math.min(1, maxDim / Math.max(natW, natH));
      const cv = document.createElement('canvas');
      cv.width = Math.max(64, Math.round(natW * sc));
      cv.height = Math.max(64, Math.round(natH * sc));
      cv.getContext('2d').drawImage(imgEl, 0, 0, cv.width, cv.height);
      const dataUrl = cv.toDataURL('image/jpeg', 0.88);
      return dataUrl.split(',')[1];
    }

    async function runGeminiVision(state) {
      if (!lastImgEl) return;
      const key = (geminiApiKey || '').trim();
      if (!key) {
        aiState = { loading: false, error: 'Ingresa tu API Key de Google Gemini para ejecutar la lectura profunda con IA.', result: null };
        render(state);
        return;
      }
      aiState = { loading: true, error: '', result: null };
      render(state);

      try {
        const b64 = encodeImageForAi(lastImgEl);
        const cvHint = lastAnalysis
          ? `Referencia del motor CV local: ${lastAnalysis.nCords} cuerdas trazadas, ${lastAnalysis.nGroups} subgrupos, ${lastAnalysis.totalKnots} nodos, colores ${lastAnalysis.uniqColors.join(', ')}.`
          : '';
        const prompt = [
          'Eres un investigador experto en Quipus Incas (codificación Ascher / Open Khipu Repository) y en la investigación KHIPUMATCH basada en el Quipu de Huánuco (QU10001: 26 cuerdas principales + 2 subsidiarias, 6 subgrupos, bipartición 51.55%/48.45%, cierre 25.77%, alternancia cromática R=0.593).',
          'Analiza con rigor científico esta imagen. PRIMERO valida si realmente contiene un Khipu (real de museo, réplica o ilustración técnica). Si NO contiene un khipu, responde es_khipu=false y no inventes datos.',
          cvHint,
          'Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta (sin markdown):',
          '{"es_khipu":true,"confianza":95,"tipo_soporte":"foto real de museo sobre tablero oscuro","cuerdas_principales":26,"cuerdas_subsidiarias":2,"subgrupos":4,"colores_ascher":["W","AB","MB","BL","GG"],"bandas_nudos":"100s, 10s y 1s visibles","descripcion_general":"...","comparacion_huanuco":"...","grupos":[{"grupo":1,"cuerdas":6,"colores":"W, MB, BL","observacion":"..."}]}'
        ].join('\n');

        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inline_data: { mime_type: 'image/jpeg', data: b64 } }
              ]
            }],
            generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
          })
        });
        if (!resp.ok) {
          const errTxt = await resp.text().catch(() => '');
          throw new Error(`HTTP ${resp.status}${errTxt ? `: ${errTxt.slice(0, 140)}` : ''}`);
        }
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleanJson = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
        const parsed = JSON.parse(cleanJson);
        aiState = { loading: false, error: '', result: parsed };
        if (callbacks.onToast) {
          callbacks.onToast(parsed.es_khipu
            ? `Gemini Vision validó el Khipu (${parsed.confianza || 90}% confianza).`
            : 'Gemini Vision determinó que la imagen no corresponde a un Khipu.');
        }
      } catch (err) {
        aiState = { loading: false, error: `No se pudo completar Gemini Vision: ${err.message}`, result: null };
      }
      render(state);
    }

    function analyzeSource(imgEl, fileName, state) {
      try {
        lastImgEl = imgEl;
        lastFileName = fileName;
        aiState = { loading: false, error: '', result: null };
        lastAnalysis = App.khipuVision.analyzeImageElement(imgEl);
        render(state);
        if (callbacks.onToast) {
          callbacks.onToast(lastAnalysis.isKhipu
            ? `Khipu validado (${lastAnalysis.confidence}% confianza) · ${lastAnalysis.nCords} cuerdas detectadas.`
            : `Validación negativa (${lastAnalysis.confidence}%): la imagen no parece contener un Khipu.`);
        }
      } catch (err) {
        if (callbacks.onToast) callbacks.onToast(`Error al analizar la imagen: ${err.message}`);
      }
    }

    function handleFile(file, state) {
      if (!file) return;
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|avif|svg|ico|tiff?)$/i.test(file.name)) {
        if (callbacks.onToast) callbacks.onToast('Selecciona un archivo de imagen válido (PNG, JPG, WEBP, GIF, BMP, SVG, AVIF).');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => analyzeSource(img, file.name, state);
        img.onerror = () => {
          if (callbacks.onToast) callbacks.onToast('El navegador no pudo decodificar ese formato de imagen.');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }

    function renderAiSection() {
      const r = aiState.result;
      return `
        <details class="vision-ai-box" ${aiState.loading || aiState.error || r ? 'open' : ''}>
          <summary>✨ Potenciar con IA Vision (Gemini 2.5 Flash — opcional para fotos complejas)</summary>
          <div class="vision-ai-body">
            <p style="margin:0 0 8px; font-size:12px; color:var(--muted);">
              Nuestro <strong>Motor CV v3</strong> ya procesa fotos reales de museo localmente sin internet ni claves. Si deseas una segunda opinión etnohistórica profunda (cuerdas subsidiarias, tipos de nudo y lectura semántica), puedes usar opcionalmente tu propia <strong>Gemini API Key</strong> (solo en memoria RAM, nunca se guarda).
            </p>
            <div class="vision-ai-controls">
              <input type="password" id="vision-gemini-key" value="${esc(geminiApiKey)}" placeholder="Pega tu Gemini API Key (AIza...) — opcional" autocomplete="off">
              <button type="button" id="btn-vision-gemini" class="primary" ${aiState.loading ? 'disabled' : ''}>
                ${aiState.loading ? 'Analizando con Gemini…' : 'Analizar con Gemini Vision'}
              </button>
            </div>
            ${aiState.error ? `<div class="vision-ai-err">${esc(aiState.error)}</div>` : ''}
            ${r ? `
              <div class="vision-ai-result">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                  <strong>Dictamen Gemini Vision · ${esc(r.tipo_soporte || 'Imagen analizada')}</strong>
                  <span class="vision-status-badge ${r.es_khipu ? 'ok' : 'err'}">
                    ${r.es_khipu ? `✓ KHIPU IA (${r.confianza || 90}%)` : `✗ NO ES KHIPU (${r.confianza || 0}%)`}
                  </span>
                </div>
                ${r.es_khipu ? `
                  <div class="vision-kpis" style="margin-bottom:8px;">
                    <div class="vkpi"><span>Principales</span><strong>${esc(String(r.cuerdas_principales ?? '—'))}</strong></div>
                    <div class="vkpi"><span>Subsidiarias</span><strong>${esc(String(r.cuerdas_subsidiarias ?? '0'))}</strong></div>
                    <div class="vkpi"><span>Subgrupos</span><strong>${esc(String(r.subgrupos ?? '—'))}</strong></div>
                    <div class="vkpi"><span>Colores</span><strong style="font-size:12px;">${esc((r.colores_ascher || []).join(', ') || '—')}</strong></div>
                  </div>
                  <p style="margin:0 0 6px; font-size:12.5px;"><strong>Lectura estructural:</strong> ${esc(r.descripcion_general || '')}</p>
                  <p style="margin:0 0 8px; font-size:12.5px;"><strong>Contraste Huánuco (QU10001):</strong> ${esc(r.comparacion_huanuco || '')}</p>
                  ${Array.isArray(r.grupos) && r.grupos.length ? `
                    <div class="vision-groups-grid">
                      ${r.grupos.map(g => `
                        <div class="vgroup-card">
                          <strong>Grupo IA #${esc(String(g.grupo))} (${esc(String(g.cuerdas))}c)</strong>
                          <span style="font-size:11px; color:var(--muted);">${esc(g.colores || '')}</span>
                          <span>${esc(g.observacion || '')}</span>
                        </div>`).join('')}
                    </div>` : ''}
                ` : `<p style="margin:0; font-size:12.5px;">${esc(r.descripcion_general || 'La IA no detectó un Khipu en esta imagen.')}</p>`}
              </div>` : ''}
          </div>
        </details>
      `;
    }

    function render(state) {
      const a = lastAnalysis;
      const closest = a && a.isKhipu ? findClosestCorpusQuipus(a, state) : [];
      const narrative = a && a.isKhipu ? buildResearchNarrative(a) : [];

      container.innerHTML = `
        <div class="panel vision-hero">
          <div class="vision-head">
            <div>
              <h2 style="margin:0; font-family:var(--serif); font-size:20px;">Escáner Visual de Khipus · Validación y Descifrado Estructural</h2>
              <p style="margin:4px 0 0; color:var(--muted); font-size:12.5px;">
                Sube una <strong>foto real de museo</strong>, primer plano o ilustración en cualquier formato (<code>PNG, JPG, WEBP, GIF, BMP, SVG, AVIF</code>). Nuestro <strong>Motor CV v4</strong> aísla tableros/marcos y barras oscuras automáticamente (Moda RGB + Auto-ROI), rastrea cuerdas por crestas 1D, detecta nudos por textura <code>|Gy|</code> y calcula estadísticas sobre nuestra base de <strong>Huánuco</strong>.
              </p>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button id="btn-vision-museum" class="primary" title="Analizar en 1 clic la fotografía real de museo del Quipu de Huánuco con Motor CV v3">🏛️ Foto Real Museo (Huánuco)</button>
              <button id="btn-vision-demo" title="Probar el escáner con el emblema de 9 cuerdas de KHIPUMATCH">Emblema (9c)</button>
              <button id="btn-vision-capture" title="Capturar y analizar el Khipu que tienes abierto en el Visor 3D">Capturar Visor</button>
              <button id="btn-vision-pick">Subir imagen…</button>
            </div>
          </div>

          <input type="file" id="vision-file-input" accept="image/*" class="hidden">
          <div id="vision-dropzone" class="vision-dropzone">
            <strong>Arrastra y suelta cualquier imagen aquí</strong>, haz clic para seleccionar o pega con <code>Ctrl+V</code> (PNG, JPG, JPEG, WEBP, GIF, BMP, AVIF, SVG).
            <span style="font-size:11.5px; color:var(--muted);">Motor CV v4 local inmediato (&lt;100 ms) · Compatible con vitrinas oscuras, fondos claros/lino, marcos y primeros planos</span>
          </div>
        </div>

        ${a ? `
          <div class="vision-result-grid">
            <!-- Columna izquierda: Imagen anotada + Veredicto de validación -->
            <div class="panel vision-col">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                <div>
                  <strong style="font-family:var(--mono);">${esc(lastFileName)}</strong>
                  <span style="font-size:11.5px; color:var(--muted); margin-left:6px;">${a.natW}×${a.natH} px</span>
                </div>
                <span class="vision-status-badge ${a.isKhipu ? 'ok' : 'err'}">
                  ${a.isKhipu ? `✓ KHIPU VALIDADO (${a.confidence}%)` : `✗ NO ES UN KHIPU (${a.confidence}%)`}
                </span>
              </div>

              <div class="vision-canvas-box">
                <canvas id="vision-overlay-canvas"></canvas>
              </div>

              <div class="vision-checks">
                <strong style="font-size:12px; display:block; margin-bottom:6px;">Auditoría de validación estructural (${esc(a.engineVersion || 'CV v3')}):</strong>
                ${a.checks.map(ch => `
                  <div class="vcheck-row ${ch.ok ? 'ok' : 'fail'}">
                    <span>${ch.ok ? '✓' : '✕'} ${esc(ch.label)}</span>
                    <code>${esc(ch.val)}</code>
                  </div>`).join('')}
              </div>
            </div>

            <!-- Columna derecha: Descifrado detallado (solo si pasa validación!) -->
            <div class="panel vision-col">
              ${!a.isKhipu ? `
                <div class="vision-reject-box">
                  <h3 style="margin-top:0; color:var(--accent);">Descifrado bloqueado por validación</h3>
                  <p>La imagen cargada <strong>no cumple la morfología mínima de un Khipu</strong> (cuerda principal superior + al menos 3 cuerdas colgantes verticales ancladas arriba con abultamientos de nudos).</p>
                  <p style="color:var(--muted); font-size:12.5px;">
                    Siguiendo el principio de rigor científico de <strong>KHIPUMATCH</strong>, el sistema rechaza imágenes ajenas (retratos, paisajes, documentos u objetos) y nunca inventa valores ni nudos inexistentes. Si tu foto está muy inclinada o con reflejos fuertes, puedes probar la opción <strong>Gemini Vision</strong> abajo.
                  </p>
                  <button id="btn-vision-try-emblem" class="primary">Probar con nuestro Khipu de 9 cuerdas</button>
                </div>
                ${renderAiSection()}
              ` : `
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                  <h3 style="margin:0; font-family:var(--serif); font-size:17px;">Descifrado Detallado (Base Metodología Huánuco)</h3>
                  <button id="btn-vision-load3d" class="primary" title="Convertir este khipu escaneado en un Khipu 3D interactivo con física">Abrir en Visor 3D interactivo →</button>
                </div>

                <div class="vision-kpis">
                  <div class="vkpi"><span>Cuerdas</span><strong>${a.nCords}</strong></div>
                  <div class="vkpi"><span>Subgrupos</span><strong>${a.nGroups}</strong></div>
                  <div class="vkpi"><span>Nudos</span><strong>${a.totalKnots}</strong></div>
                  <div class="vkpi"><span>Suma estimada</span><strong>${a.totalSum.toLocaleString('es-PE')}</strong></div>
                  <div class="vkpi"><span>Bipartición</span><strong>${a.pEst}%</strong></div>
                  <div class="vkpi"><span>Peso cierre</span><strong>${a.pCierre}%</strong></div>
                  <div class="vkpi"><span>Afinidad Huánuco</span><strong style="color:var(--ok);">${a.huanucoScore}%</strong></div>
                </div>

                <div class="vision-narrative">
                  ${narrative.map(p => `<p>${p}</p>`).join('')}
                </div>

                ${renderAiSection()}

                <h4 style="margin:12px 0 6px; font-size:13px;">Resumen por Subgrupos Físicos Detectados</h4>
                <div class="vision-groups-grid">
                  ${a.groupsSummary.map(g => `
                    <div class="vgroup-card">
                      <strong>Grupo G${g.group}</strong>
                      <span>${g.count} cuerdas · Σ <b>${g.sum.toLocaleString('es-PE')}</b> (${g.pct}%)</span>
                      <span style="font-size:11px; color:var(--muted);">Colores: ${esc(g.colors.join(', '))}</span>
                    </div>`).join('')}
                </div>

                ${closest.length ? `
                  <h4 style="margin:12px 0 6px; font-size:13px;">Ejemplares Más Cercanos en el Corpus Arqueológico (OKR)</h4>
                  <div class="vision-closest">
                    ${closest.map(m => `
                      <button type="button" class="vclosest-pill" data-qu="${esc(m.qu)}">
                        <strong>${esc(m.qu)}</strong> (${esc(m.alias || m.kh)}) · ${m.n}c / ${m.nGroups}g · <em>${m.sim}%</em>
                      </button>`).join('')}
                  </div>` : ''}

                <h4 style="margin:12px 0 6px; font-size:13px;">Lectura Cuerda por Cuerda (Sistema Decimal + Ascher)</h4>
                <div class="table-wrap" style="max-height:280px;">
                  <table>
                    <thead>
                      <tr>
                        <th>Cuerda</th>
                        <th>Grupo</th>
                        <th>Color Ascher</th>
                        <th>Nudos por banda</th>
                        <th>Valor est.</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${a.cords.map(c => {
                        const sw = App.colors ? App.colors.colorToCss(c.colorRaw) : c.colorHex;
                        const kDesc = c.knots.length
                          ? c.knots.map(k => `${k.band}:${k.kind}(${k.val})`).join(' + ')
                          : 'sin nudos detectados (0)';
                        return `
                          <tr>
                            <td style="font-weight:700;">#${esc(c.cordId)}</td>
                            <td>G${c.group}</td>
                            <td><span class="swatch" style="background:${sw};"></span>${esc(c.colorRaw)} <span style="color:var(--muted); font-family:var(--sans);">(${esc(c.colorDesc)})</span></td>
                            <td style="font-size:11.5px;">${esc(kDesc)}</td>
                            <td style="font-weight:700; color:var(--accent);">${c.estimatedVal.toLocaleString('es-PE')}</td>
                          </tr>`;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          </div>
        ` : ''}
      `;

      // Dibujar overlay anotado si existe análisis
      if (a && lastImgEl) {
        const ov = container.querySelector('#vision-overlay-canvas');
        if (ov) App.khipuVision.renderAnnotatedOverlay(ov, lastImgEl, a);
      }

      // Eventos de carga de imágenes
      const fileInp = container.querySelector('#vision-file-input');
      const dz = container.querySelector('#vision-dropzone');
      const openPick = () => fileInp && fileInp.click();

      const btnPick = container.querySelector('#btn-vision-pick');
      if (btnPick) btnPick.onclick = openPick;
      if (dz) {
        dz.onclick = openPick;
        dz.ondragover = e => { e.preventDefault(); dz.classList.add('dragover'); };
        dz.ondragleave = () => dz.classList.remove('dragover');
        dz.ondrop = e => {
          e.preventDefault();
          e.stopPropagation();
          dz.classList.remove('dragover');
          const f = e.dataTransfer?.files?.[0];
          if (f) handleFile(f, state);
        };
      }
      if (fileInp) {
        fileInp.onchange = e => {
          if (e.target.files[0]) handleFile(e.target.files[0], state);
          e.target.value = '';
        };
      }

      const loadMuseumDemo = () => {
        const img = new Image();
        img.onload = () => analyzeSource(img, 'quipu-huanuco-museo.jpg', state);
        img.onerror = () => callbacks.onToast && callbacks.onToast('No se pudo cargar la foto de muestra.');
        img.src = 'assets/img/huanuco-museo-demo.jpg';
      };
      const btnMuseum = container.querySelector('#btn-vision-museum');
      if (btnMuseum) btnMuseum.onclick = loadMuseumDemo;

      const loadEmblem = () => {
        const img = new Image();
        img.onload = () => analyzeSource(img, 'khipumatch-emblem.png', state);
        img.src = 'assets/img/khipumatch-emblem.png';
      };
      const btnDemo = container.querySelector('#btn-vision-demo');
      if (btnDemo) btnDemo.onclick = loadEmblem;
      const btnTry = container.querySelector('#btn-vision-try-emblem');
      if (btnTry) btnTry.onclick = loadEmblem;

      const btnCap = container.querySelector('#btn-vision-capture');
      if (btnCap) {
        btnCap.onclick = () => {
          const mainCanvas = document.getElementById('khipu-canvas');
          if (!mainCanvas || !mainCanvas.width) {
            if (callbacks.onToast) callbacks.onToast('Abre primero un Khipu en la pestaña "Khipu Realista a Color".');
            return;
          }
          const img = new Image();
          img.onload = () => analyzeSource(img, `captura_${document.getElementById('quipu-select')?.value || 'khipu'}.png`, state);
          img.src = mainCanvas.toDataURL('image/png');
        };
      }

      const btnLoad3d = container.querySelector('#btn-vision-load3d');
      if (btnLoad3d && a && a.isKhipu && callbacks.onLoadScannedAsCsv) {
        btnLoad3d.onclick = () => {
          const lines = ['cuerda,color_ascher,valor,tramo_comparado'];
          a.cords.forEach((c, idx) => {
            const tramo = idx < Math.max(1, Math.round(a.nCords * 0.25))
              ? 'estatal'
              : (idx >= a.nCords - Math.max(1, Math.min(2, Math.round(a.nCords * 0.12))) ? 'estatal' : 'local');
            lines.push(`${c.cordId},${c.colorRaw},${c.estimatedVal},${tramo}`);
          });
          callbacks.onLoadScannedAsCsv(lines.join('\n'), `escaneado_${lastFileName.replace(/\.[^.]+$/, '')}.csv`);
        };
      }

      // Eventos Gemini Vision opcional
      const keyInp = container.querySelector('#vision-gemini-key');
      if (keyInp) keyInp.oninput = () => { geminiApiKey = keyInp.value; };
      const btnGem = container.querySelector('#btn-vision-gemini');
      if (btnGem) btnGem.onclick = () => runGeminiVision(state);

      container.querySelectorAll('.vclosest-pill').forEach(btn => {
        btn.onclick = () => callbacks.onViewQuipu && callbacks.onViewQuipu(btn.dataset.qu);
      });
    }

    // Permitir pegar imagen directamente con Ctrl+V cuando la pestaña del Escáner está activa
    let lastStateRef = null;
    window.addEventListener('paste', e => {
      if (container.classList.contains('hidden')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of items) {
        if (it.type && it.type.startsWith('image/')) {
          const file = it.getAsFile();
          if (file && lastStateRef) {
            e.preventDefault();
            handleFile(file, lastStateRef);
            return;
          }
        }
      }
    });

    return {
      render(state) {
        lastStateRef = state;
        render(state);
      },
      analyzeFile(file, state) {
        lastStateRef = state;
        handleFile(file, state);
      },
      runMuseumDemo(state) {
        lastStateRef = state;
        const img = new Image();
        img.onload = () => analyzeSource(img, 'quipu-huanuco-museo.jpg', state);
        img.src = 'assets/img/huanuco-museo-demo.jpg';
      }
    };
  }

  App.createVisionView = createVisionView;
})();
