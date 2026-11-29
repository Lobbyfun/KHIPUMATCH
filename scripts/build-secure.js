#!/usr/bin/env node
// Empaquetador criptográfico seguro KHIPUMATCH (cero dependencias externas, Node.js nativo):
// 1. Elimina el 100% de comentarios JS mediante escáner léxico seguro (preserva strings, URLs, regex y templates).
// 2. Valida sintaxis V8 del bundle completo con vm.Script.
// 3. Cifra el bundle con AES-256-GCM + PBKDF2-HMAC-SHA256 (200,000 iteraciones) -> dist/app.enc.
// 4. Genera dist/loader.js limpio sin comentarios (solo puerta SHA-256 + descifrador Web Crypto AES-256-GCM).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
fs.mkdirSync(DIST_DIR, { recursive: true });

// Orden exacto de carga de la aplicación (idéntico al original, sin auth-gate que vive en dist/loader.js)
const APP_MODULES = [
  'src/js/engine/intro-splash.js',
  'src/js/core/colors.js',
  'src/js/core/csv-parser.js',
  'src/js/engine/khipu-physics.js',
  'src/js/engine/khipu-sprites.js',
  'src/js/engine/khipu-renderer.js',
  'src/js/engine/khipu-engine.js',
  'src/js/core/khipu-matcher.js',
  'src/js/core/khipu-vision.js',
  'src/js/views/drawer.js',
  'src/js/views/match-view.js',
  'src/js/views/vision-view.js',
  'src/js/views/table-view.js',
  'src/js/views/stats-view.js',
  'src/js/views/query-view.js',
  'src/js/main.js'
];

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'of', 'new', 'else', 'do', 'yield', 'await'
]);
const REGEX_PRECEDING_PUNCT = new Set([
  '', '(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>'
]);

/**
 * Escáner léxico determinista que elimina comentarios // y /* ... *\/ sin tocar jamás
 * literales de cadena ('...', "..."), template strings (`...${...}...`), URLs ni expresiones regulares /.../.
 */
function stripJsCommentsSafe(src) {
  const n = src.length;
  let out = '';
  let i = 0;
  let lastTok = '';
  let lastWord = '';
  const tplBraceStack = [];

  const updateLast = (ch) => {
    lastTok = ch;
    lastWord = '';
  };

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';

    // 1. Comentario de línea // ...
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // 2. Comentario de bloque /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      let hasNl = false;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') hasNl = true;
        i++;
      }
      i += 2;
      out += hasNl ? '\n' : ' ';
      continue;
    }

    // 3. Cadenas entrecomilladas '...' o "..."
    if (ch === "'" || ch === '"') {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < n) {
          out += src[i];
          i++;
        } else if (c === q) {
          break;
        }
      }
      updateLast('STR');
      continue;
    }

    // 4. Template literal `...` (soporta expresiones anidadas ${ ... })
    if (ch === '`') {
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        if (c === '\\' && i + 1 < n) {
          out += c + src[i + 1];
          i += 2;
        } else if (c === '$' && src[i + 1] === '{') {
          out += '${';
          i += 2;
          tplBraceStack.push(0);
          updateLast('{');
          break;
        } else if (c === '`') {
          out += c;
          i++;
          updateLast('STR');
          break;
        } else {
          out += c;
          i++;
        }
      }
      continue;
    }

    // 5. Cierre de llave dentro de template literal `${ ... }`
    if (ch === '{' && tplBraceStack.length) {
      tplBraceStack[tplBraceStack.length - 1]++;
      out += ch;
      i++;
      updateLast('{');
      continue;
    }
    if (ch === '}' && tplBraceStack.length) {
      if (tplBraceStack[tplBraceStack.length - 1] === 0) {
        tplBraceStack.pop();
        out += '}';
        i++;
        // Continuar leyendo el resto del template literal
        while (i < n) {
          const c = src[i];
          if (c === '\\' && i + 1 < n) {
            out += c + src[i + 1];
            i += 2;
          } else if (c === '$' && src[i + 1] === '{') {
            out += '${';
            i += 2;
            tplBraceStack.push(0);
            updateLast('{');
            break;
          } else if (c === '`') {
            out += c;
            i++;
            updateLast('STR');
            break;
          } else {
            out += c;
            i++;
          }
        }
        continue;
      } else {
        tplBraceStack[tplBraceStack.length - 1]--;
        out += ch;
        i++;
        updateLast('}');
        continue;
      }
    }

    // 6. Expresión regular literal /.../flags
    if (ch === '/' && (REGEX_PRECEDING_PUNCT.has(lastTok) || REGEX_PRECEDING_KEYWORDS.has(lastWord))) {
      out += ch;
      i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < n) {
          out += src[i];
          i++;
        } else if (c === '[') {
          inClass = true;
        } else if (c === ']') {
          inClass = false;
        } else if (c === '/' && !inClass) {
          while (i < n && /[a-z]/i.test(src[i])) {
            out += src[i];
            i++;
          }
          break;
        }
      }
      updateLast('REGEX');
      continue;
    }

    // 7. Identificadores y palabras clave
    if (/[A-Za-z_$]/.test(ch)) {
      let start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);
      out += word;
      lastTok = 'ID';
      lastWord = word;
      continue;
    }

    // 8. Números
    if (/[0-9]/.test(ch)) {
      let start = i;
      while (i < n && /[0-9a-fA-FxXoObB._eE]/.test(src[i])) i++;
      out += src.slice(start, i);
      updateLast('NUM');
      continue;
    }

    // 9. Espacios en blanco (no alteran lastTok)
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      out += ch;
      i++;
      continue;
    }

    // 10. Operadores / puntuación
    out += ch;
    i++;
    updateLast(ch);
  }

  // Compactar líneas vacías e indentación redundante conservando saltos de línea seguros para ASI
  return out
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .join('\n');
}

function buildLoaderSource(expectedHashHex) {
  // Cargador mínimo limpio (sin comentarios) con puerta SHA-256 y descifrador AES-256-GCM en RAM
  const rawLoader = `(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});
  const EXPECTED_SHA256 = '${expectedHashHex}';
  const LEGACY_KEY = 'khipumatch_auth_sha256';
  const BUNDLE_URL = 'dist/app.enc';
  const MAX_ATTEMPTS = 5;
  const LOCKOUT_MS = 15000;

  async function sha256Hex(text) {
    const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function decryptBundle(password) {
    const res = await fetch(BUNDLE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = new Uint8Array(await res.arrayBuffer());
    const isKme2 = raw.length >= 52 && raw[0] === 75 && raw[1] === 77 && raw[2] === 69 && raw[3] === 50;
    const isKme1 = raw.length >= 52 && raw[0] === 75 && raw[1] === 77 && raw[2] === 69 && raw[3] === 49;
    if (!isKme2 && !isKme1) throw new Error('Formato cifrado invalido');
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const iters = dv.getUint32(4, false);
    const salt = raw.slice(8, 24);
    const iv = raw.slice(24, 36);
    const payload = raw.slice(36);
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const aesKey = await window.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: iters, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, payload);
    if (isKme2) {
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([plainBuf]).stream().pipeThrough(ds);
      return await new Response(stream).text();
    }
    return new TextDecoder().decode(plainBuf);
  }

  let unlocked = false;
  let bundleExecuted = false;
  let pendingUnlockCb = null;

  const gate = document.getElementById('km-auth-gate');
  const form = document.getElementById('km-auth-form');
  const input = document.getElementById('km-auth-pass');
  const errEl = document.getElementById('km-auth-err');
  const toggleBtn = document.getElementById('km-auth-toggle');
  const submitBtn = form ? form.querySelector('button[type="submit"]') : null;
  const card = gate ? gate.querySelector('.km-auth-card') : null;

  let failedAttempts = 0;
  let lockedUntil = 0;
  let countdownTimer = 0;

  try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
  try { localStorage.removeItem(LEGACY_KEY); } catch {}

  function clearField() {
    if (!input) return;
    input.value = '';
    input.type = 'password';
    if (toggleBtn) toggleBtn.textContent = 'Mostrar';
  }

  function lock(reason) {
    unlocked = false;
    clearField();
    if (errEl) errEl.textContent = reason || '';
    if (gate) gate.classList.remove('hidden', 'km-auth-exit');
    document.body.classList.add('km-locked');
    try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
    setTimeout(() => input && input.focus(), 60);
  }

  function revealGate() {
    unlocked = true;
    failedAttempts = 0;
    clearField();
    if (errEl) errEl.textContent = '';
    if (gate) gate.classList.add('km-auth-exit');
    document.body.classList.remove('km-locked');
    setTimeout(() => gate && gate.classList.add('hidden'), 420);
    if (pendingUnlockCb) pendingUnlockCb();
  }

  function startLockoutCountdown() {
    clearInterval(countdownTimer);
    if (submitBtn) submitBtn.disabled = true;
    const tick = () => {
      const rem = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (rem <= 0) {
        clearInterval(countdownTimer);
        lockedUntil = 0;
        failedAttempts = 0;
        if (submitBtn) submitBtn.disabled = false;
        if (errEl) errEl.textContent = '';
        if (input) input.focus();
        return;
      }
      if (errEl) errEl.textContent = 'Demasiados intentos fallidos. Espera ' + rem + ' s para reintentar.';
    };
    tick();
    countdownTimer = setInterval(tick, 500);
  }

  window.addEventListener('pagehide', () => lock());
  window.addEventListener('beforeunload', () => {
    unlocked = false;
    clearField();
    try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted || !unlocked) lock();
  });

  if (toggleBtn && input) {
    toggleBtn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggleBtn.textContent = show ? 'Ocultar' : 'Mostrar';
      input.focus();
    });
  }

  if (form) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (lockedUntil > Date.now()) return;
      const pwd = input ? input.value : '';
      if (!pwd || !pwd.trim()) {
        if (errEl) errEl.textContent = 'Ingresa la contrasena de acceso.';
        if (input) input.focus();
        return;
      }
      if (!window.crypto || !window.crypto.subtle) {
        if (errEl) errEl.textContent = 'Requiere HTTPS (GitHub Pages) o localhost para descifrado AES-256.';
        return;
      }
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Descifrando AES-256...'; }
      try {
        const digest = await sha256Hex(pwd);
        if (digest !== EXPECTED_SHA256) {
          failedAttempts++;
          if (failedAttempts >= MAX_ATTEMPTS) {
            lockedUntil = Date.now() + LOCKOUT_MS;
            clearField();
            startLockoutCountdown();
          } else {
            const left = MAX_ATTEMPTS - failedAttempts;
            if (errEl) errEl.textContent = 'Contrasena incorrecta (' + left + (left === 1 ? ' intento restante).' : ' intentos restantes).');
            if (input) input.select();
          }
          if (card) {
            card.classList.remove('km-shake');
            void card.offsetWidth;
            card.classList.add('km-shake');
          }
          return;
        }
        if (!bundleExecuted) {
          const code = await decryptBundle(pwd);
          bundleExecuted = true;
          revealGate();
          (new Function(code))();
        } else {
          revealGate();
        }
      } catch (err) {
        if (errEl) errEl.textContent = 'Error al descifrar modulo seguro (' + (err && err.message ? err.message : 'AES-GCM') + ').';
      } finally {
        if (submitBtn && lockedUntil <= Date.now()) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Ingresar a KHIPUMATCH';
        }
      }
    });
  }

  App.createAuthGate = function (onUnlocked) {
    pendingUnlockCb = onUnlocked || null;
    if (unlocked && pendingUnlockCb) pendingUnlockCb();
    return { lock, sha256Hex };
  };
  App.sha256Hex = sha256Hex;

  lock();
})();`;

  return stripJsCommentsSafe(rawLoader);
}

function main() {
  const password = process.env.KHIPU_PASS || 'KHIPUMATCH2026';
  const expectedHash = crypto.createHash('sha256').update(password, 'utf8').digest('hex');

  // 1. Leer, limpiar comentarios y concatenar en orden exacto
  let rawBytes = 0;
  const parts = [];
  for (const rel of APP_MODULES) {
    const full = path.join(ROOT, rel);
    const src = fs.readFileSync(full, 'utf8');
    rawBytes += Buffer.byteLength(src, 'utf8');
    const clean = stripJsCommentsSafe(src);
    // Validar cada módulo individualmente antes de unir
    new vm.Script(clean, { filename: rel });
    parts.push(clean);
  }
  const bundle = parts.join('\n;\n');
  new vm.Script(bundle, { filename: 'khipumatch-bundle.js' });

  // 2. Comprimir con Deflate-Raw nivel 9 ANTES de cifrar (~75% menos tamaño de descarga!)
  const plainBuf = Buffer.from(bundle, 'utf8');
  const compressedBuf = zlib.deflateRawSync(plainBuf, { level: 9 });

  // 3. Cifrar bundle comprimido con PBKDF2-HMAC-SHA256 (200,000 iters) + AES-256-GCM (formato KME2)
  const ITERATIONS = 200000;
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, ITERATIONS, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(compressedBuf), cipher.final()]);
  const tag = cipher.getAuthTag();

  const header = Buffer.alloc(4 + 4 + 16 + 12);
  header.write('KME2', 0, 'ascii');
  header.writeUInt32BE(ITERATIONS, 4);
  salt.copy(header, 8);
  iv.copy(header, 24);

  const encPacket = Buffer.concat([header, enc, tag]);
  const encOut = path.join(DIST_DIR, 'app.enc');
  fs.writeFileSync(encOut, encPacket);

  // 4. Minificar CSS de producción sin comentarios -> dist/styles.min.css
  const cssRaw = fs.readFileSync(path.join(ROOT, 'src/css/styles.css'), 'utf8');
  const cssMin = cssRaw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\r?\n\s*/g, '')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const cssOut = path.join(DIST_DIR, 'styles.min.css');
  fs.writeFileSync(cssOut, cssMin, 'utf8');

  // 5. Escribir dist/loader.js sin comentarios y validar su sintaxis
  const loaderCode = buildLoaderSource(expectedHash);
  new vm.Script(loaderCode, { filename: 'dist/loader.js' });
  const loaderOut = path.join(DIST_DIR, 'loader.js');
  fs.writeFileSync(loaderOut, loaderCode, 'utf8');

  const bundleBytes = plainBuf.length;
  const cssRawBytes = Buffer.byteLength(cssRaw, 'utf8');
  const cssMinBytes = Buffer.byteLength(cssMin, 'utf8');
  console.log('=== KHIPUMATCH SECURE BUILD (DEFLATE + AES-256-GCM) ===');
  console.log(`Modulos procesados: ${APP_MODULES.length} (sintaxis V8 verificada)`);
  console.log(`JS original:        ${(rawBytes / 1024).toFixed(1)} KB`);
  console.log(`JS sin comentarios: ${(bundleBytes / 1024).toFixed(1)} KB`);
  console.log(`dist/app.enc:       ${(encPacket.length / 1024).toFixed(1)} KB (-${Math.round((1 - encPacket.length / rawBytes) * 100)}% vs original! KME2 Deflate+AES-256-GCM)`);
  console.log(`dist/styles.min.css:${(cssMinBytes / 1024).toFixed(1)} KB (de ${(cssRawBytes / 1024).toFixed(1)} KB, -${Math.round((1 - cssMinBytes / cssRawBytes) * 100)}%)`);
  console.log(`dist/loader.js:     ${(Buffer.byteLength(loaderCode, 'utf8') / 1024).toFixed(1)} KB (sin comentarios)`);
}

main();
