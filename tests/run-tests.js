#!/usr/bin/env node
// Suite automatizada de pruebas KHIPUMATCH (cero dependencias externas, Node.js nativo):
// Verifica sintaxis, integridad CSV sin imputación, invariancia del Top 5 y #5 vs #6,
// colores Ascher/XSS, API de Visión CV v3 y validez del notebook de validación.
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const syntaxOnly = process.argv.includes('--syntax-only');

let passed = 0;
function test(name, fn) {
  const t0 = performance.now();
  fn();
  const ms = (performance.now() - t0).toFixed(1);
  passed++;
  console.log(`  [PASS] ${name} (${ms} ms)`);
}

function collectJsFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJsFiles(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

console.log('=== KHIPUMATCH · Suite de Verificación Técnica ===\n');

// 1. Sintaxis de todos los módulos JS
test('Sintaxis válida en todos los módulos JS (src/ y server/)', () => {
  const files = [...collectJsFiles(path.join(ROOT, 'src')), ...collectJsFiles(path.join(ROOT, 'server'))];
  assert.ok(files.length >= 16, `Se esperaban >=16 módulos JS, encontrados ${files.length}`);
  for (const f of files) {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  }
});

// 2. Validez estructural del Notebook Jupyter (.ipynb) y presencia de .nojekyll
test('Notebook de validación (.ipynb) y configuración GitHub Pages (.nojekyll)', () => {
  const nbPath = path.join(ROOT, 'notebooks', 'validacion_khipumatch.ipynb');
  const nb = JSON.parse(fs.readFileSync(nbPath, 'utf8'));
  assert.strictEqual(nb.nbformat, 4, 'nbformat debe ser 4');
  assert.ok(Array.isArray(nb.cells) && nb.cells.length >= 8, 'El notebook debe contener celdas ejecutables y markdown');
  assert.ok(fs.existsSync(path.join(ROOT, '.nojekyll')), 'Debe existir .nojekyll para GitHub Pages');
});

if (syntaxOnly) {
  console.log(`\n✓ Verificación rápida completada (${passed} pruebas).`);
  process.exit(0);
}

// Cargar módulos core en entorno aislado (sin DOM)
global.window = { QuipuApp: {} };
const loadCore = rel => eval(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
loadCore('src/js/core/colors.js');
loadCore('src/js/core/csv-parser.js');
loadCore('src/js/core/khipu-matcher.js');
loadCore('src/js/core/khipu-vision.js');

const App = global.window.QuipuApp;

// 3. Colores Ascher, memoización y escape XSS
test('Catálogo cromático Ascher, memoización O(1) y sanitización XSS', () => {
  assert.strictEqual(App.escHtml('<script>"a&b\'</script>'), '&lt;script&gt;&quot;a&amp;b&#39;&lt;/script&gt;');
  const p1 = App.colors.parseCordColor('W:KB');
  const p2 = App.colors.parseCordColor('W:KB');
  assert.strictEqual(p1, p2, 'parseCordColor debe devolver la misma referencia memoizada');
  assert.strictEqual(p1.mode, 'barber');
  assert.strictEqual(App.colors.parseCordColor('').mode, 'empty');
});

// 4. Parser CSV RFC-4180 sobre ambos datasets oficiales
let corpusState = null;
test('Parser CSV RFC-4180 sobre corpus (37,526 filas · 582 quipus) y Huánuco (28 filas)', () => {
  const hTxt = fs.readFileSync(path.join(ROOT, 'data', 'huanuco-QU10001.csv'), 'utf8');
  const hParsed = App.csv.parseCSV(hTxt);
  assert.strictEqual(hParsed.rows.length, 28, 'Huánuco debe tener 28 cuerdas (26 principales + 2 subsidiarias)');

  const cTxt = fs.readFileSync(path.join(ROOT, 'data', 'quipus_hackathon.csv'), 'utf8');
  const { headers, rows } = App.csv.parseCSV(cTxt);
  assert.strictEqual(rows.length, 37526, 'El corpus oficial debe contener exactamente 37,526 filas');
  assert.strictEqual(headers.length, 25, 'El corpus oficial debe tener 25 columnas');

  const colIdx = {};
  headers.forEach((h, i) => { colIdx[h] = i; });
  const quMap = new Map();
  for (let i = 0; i < rows.length; i++) {
    const qu = rows[i][colIdx.codigo_qu];
    if (!qu) continue;
    if (!quMap.has(qu)) quMap.set(qu, []);
    quMap.get(qu).push(i);
  }
  assert.strictEqual(quMap.size, 582, 'El corpus debe contener exactamente 582 quipus únicos');
  corpusState = { schema: 'corpus', headers, rows, colIdx, quMap, quList: [...quMap.keys()].sort() };
});

// 5. Invariancia estricta del motor KhipuMatch (Consenso Dual + 1,000 Monte Carlo + Duelo #5 vs #6)
test('Invariancia del Top 5 KhipuMatch (Consenso Dual · 174 fichas × 1,000 Monte Carlo)', () => {
  const r = App.khipuMatcher.runKhipuMatch(corpusState, {
    permutations: 1000,
    seed: 20261127,
    mode: 'consensus',
    minCords: 10,
    maxCords: 85
  });
  assert.strictEqual(r.auditableCount, 174, 'Banda oficial 10-85 debe arrojar 174 fichas auditables');
  assert.strictEqual(r.significantCount, 15, 'Consenso Dual debe validar 15 quipus (p < 0.05)');

  const expectedTop6 = [
    ['QU0507', 84.54, 0.005],
    ['QU0064', 73.91, 0.038],
    ['QU0269', 73.39, 0.001],
    ['QU0300', 71.11, 0.008],
    ['QU0479', 69.62, 0.026],
    ['QU0467', 69.09, 0.018]
  ];
  expectedTop6.forEach(([qu, score, pVal], idx) => {
    const got = r.validated[idx];
    assert.strictEqual(got.qu, qu, `Puesto #${idx + 1} debe ser ${qu}, obtenido ${got.qu}`);
    assert.strictEqual(got.score, score, `Score #${idx + 1} (${qu}) debe ser ${score}, obtenido ${got.score}`);
    assert.strictEqual(got.pValue, pVal, `p-value #${idx + 1} (${qu}) debe ser ${pVal}, obtenido ${got.pValue}`);
  });

  // Confirmar evidencia del duelo #5 vs #6
  const r5 = r.validated[4], r6 = r.validated[5];
  assert.ok(r5.phys > r6.phys && r5.nGroups === 6 && r6.nGroups === 8, 'Estructura Física (6 vs 8 subgrupos) debe desempatar #5 vs #6');
});

// 6. Motor de Visión CV v4 (cromaticidad Ascher y contratos de API)
test('API Motor de Visión CV v4 y clasificación cromática Ascher invariante a luz', () => {
  assert.strictEqual(typeof App.khipuVision.analyzeImageElement, 'function');
  assert.strictEqual(typeof App.khipuVision.renderAnnotatedOverlay, 'function');
  const white = App.khipuVision.matchAscherColor(242, 236, 222);
  const blue = App.khipuVision.matchAscherColor(52, 95, 165);
  const green = App.khipuVision.matchAscherColor(78, 138, 102);
  assert.ok(['W', 'WB', 'AB'].includes(white.code), `Blanco detectado como ${white.code}`);
  assert.ok(['BL', 'BS', 'BD'].includes(blue.code), `Azul detectado como ${blue.code}`);
  assert.ok(['GG', 'GN', 'LG'].includes(green.code), `Verde detectado como ${green.code}`);
});

// 7. Cifrado real Deflate + AES-256-GCM (dist/app.enc), CSS minificado y aislamiento de index.html
test('Cifrado Deflate+AES-256-GCM (dist/app.enc), CSS minificado y cero exposición de src/ en index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('src="src/js/'), 'index.html no debe exponer scripts directos de src/js/');
  assert.ok(!html.includes('href="src/css/'), 'index.html debe cargar dist/styles.min.css');
  assert.ok(html.includes('src="dist/loader.js"'), 'index.html debe cargar dist/loader.js');
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'styles.min.css')), 'Debe existir dist/styles.min.css');

  const raw = fs.readFileSync(path.join(ROOT, 'dist', 'app.enc'));
  const magic = raw.subarray(0, 4).toString('ascii');
  assert.ok(magic === 'KME2' || magic === 'KME1', 'Encabezado KME2/KME1 requerido');
  const iters = raw.readUInt32BE(4);
  assert.ok(iters >= 100000, 'PBKDF2 debe usar >= 100,000 iteraciones');
  const salt = raw.subarray(8, 24);
  const iv = raw.subarray(24, 36);
  const ciphertext = raw.subarray(36, raw.length - 16);
  const tag = raw.subarray(raw.length - 16);

  // Contraseña incorrecta debe fallar autenticación GCM
  const badKey = crypto.pbkdf2Sync(Buffer.from('CLAVE_INCORRECTA'), salt, iters, 32, 'sha256');
  assert.throws(() => {
    const dc = crypto.createDecipheriv('aes-256-gcm', badKey, iv);
    dc.setAuthTag(tag);
    Buffer.concat([dc.update(ciphertext), dc.final()]);
  }, 'Una clave incorrecta debe ser rechazada por AES-256-GCM');

  // Contraseña correcta descifra y descomprime código limpio y válido en V8
  const goodKey = crypto.pbkdf2Sync(Buffer.from(process.env.KHIPU_PASS || 'KHIPUMATCH2026'), salt, iters, 32, 'sha256');
  const dc = crypto.createDecipheriv('aes-256-gcm', goodKey, iv);
  dc.setAuthTag(tag);
  const decrypted = Buffer.concat([dc.update(ciphertext), dc.final()]);
  const plain = (magic === 'KME2' ? zlib.inflateRawSync(decrypted) : decrypted).toString('utf8');
  assert.ok(plain.length > 150000, 'El bundle descifrado debe contener la aplicación completa');
  assert.ok(!plain.includes('Motor KhipuMatch multi-modelo'), 'Los comentarios internos deben estar eliminados');
  new vm.Script(plain, { filename: 'decrypted-app.js' });
});

console.log(`\n✓ TODAS LAS PRUEBAS SUPERADAS (${passed}/${passed}) — 0 regresiones.`);
