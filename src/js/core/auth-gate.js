// Puerta de acceso protegida con verificación SHA-256 (Web Crypto + respaldo puro JS)
// Seguridad estricta en memoria RAM:
// - Nunca guarda la contraseña ni el token en localStorage ni sessionStorage.
// - Al cerrar la pestaña, cerrar el navegador, restaurar pestaña (Ctrl+Shift+T), volver desde bfcache
//   o recargar la página, siempre exige ingresar nuevamente la contraseña.
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  // Hash SHA-256 de la contraseña de acceso (nunca se guarda en texto plano)
  const EXPECTED_SHA256 = 'fcede2b5dc19453a9cfbac59a40edcc92fd40177184ae2296326527d74e56a1f';
  const LEGACY_KEY = 'khipumatch_auth_sha256';
  const MAX_ATTEMPTS = 5;
  const LOCKOUT_MS = 15000;

  // Respaldo puro de SHA-256 cuando crypto.subtle no está disponible (p. ej. HTTP LAN o file://)
  function sha256Fallback(str) {
    const bytes = new TextEncoder().encode(str);
    const k = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    const bitLen = bytes.length * 8;
    const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const msg = new Uint8Array(totalLen);
    msg.set(bytes);
    msg[bytes.length] = 0x80;
    const view = new DataView(msg.buffer);
    view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(totalLen - 4, bitLen >>> 0, false);

    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let off = 0; off < totalLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + k[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map(v => v.toString(16).padStart(8, '0'))
      .join('');
  }

  async function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
      } catch {
        // Fallback si el contexto no es seguro
      }
    }
    return sha256Fallback(text);
  }

  function createAuthGate(onUnlocked) {
    const gate = document.getElementById('km-auth-gate');
    if (!gate) {
      if (onUnlocked) onUnlocked();
      return { lock() {} };
    }

    // Limpiar cualquier rastro previo en almacenamiento para forzar re-autenticación al abrir
    try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
    try { localStorage.removeItem(LEGACY_KEY); } catch {}

    const form = document.getElementById('km-auth-form');
    const input = document.getElementById('km-auth-pass');
    const errEl = document.getElementById('km-auth-err');
    const toggleBtn = document.getElementById('km-auth-toggle');
    const submitBtn = form ? form.querySelector('button[type="submit"]') : null;
    const card = gate.querySelector('.km-auth-card');

    // Estado estrictamente volátil en memoria RAM (muere al cerrar o recargar la página)
    let unlocked = false;
    let failedAttempts = 0;
    let lockedUntil = 0;
    let countdownTimer = 0;

    function clearField() {
      if (!input) return;
      input.value = '';
      input.type = 'password';
      if (toggleBtn) toggleBtn.textContent = 'Mostrar';
    }

    function revealApp() {
      if (unlocked) return;
      unlocked = true;
      failedAttempts = 0;
      clearField();
      errEl.textContent = '';
      gate.classList.add('km-auth-exit');
      document.body.classList.remove('km-locked');
      setTimeout(() => gate.classList.add('hidden'), 420);
      if (onUnlocked) onUnlocked();
    }

    function lock(reason) {
      unlocked = false;
      clearField();
      errEl.textContent = reason || '';
      gate.classList.remove('hidden', 'km-auth-exit');
      document.body.classList.add('km-locked');
      try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
      setTimeout(() => input && input.focus(), 60);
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
          errEl.textContent = '';
          if (input) input.focus();
          return;
        }
        errEl.textContent = `Demasiados intentos fallidos. Espera ${rem} s para reintentar.`;
      };
      tick();
      countdownTimer = setInterval(tick, 500);
    }

    // Bloquear automáticamente al cerrar/salir de la página o si el navegador restaura desde caché (bfcache)
    window.addEventListener('pagehide', () => lock());
    window.addEventListener('beforeunload', () => {
      unlocked = false;
      clearField();
      try { sessionStorage.removeItem(LEGACY_KEY); } catch {}
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted || !unlocked) lock();
    });

    // Arrancar siempre bloqueado
    lock();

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

        const pwd = input.value;
        if (!pwd || !pwd.trim()) {
          errEl.textContent = 'Ingresa la contraseña de acceso.';
          input.focus();
          return;
        }

        const digest = await sha256Hex(pwd);
        if (digest === EXPECTED_SHA256) {
          revealApp();
        } else {
          failedAttempts++;
          if (failedAttempts >= MAX_ATTEMPTS) {
            lockedUntil = Date.now() + LOCKOUT_MS;
            clearField();
            startLockoutCountdown();
          } else {
            const left = MAX_ATTEMPTS - failedAttempts;
            errEl.textContent = `Contraseña incorrecta (${left} ${left === 1 ? 'intento restante' : 'intentos restantes'}).`;
            input.select();
          }
          if (card) {
            card.classList.remove('km-shake');
            void card.offsetWidth;
            card.classList.add('km-shake');
          }
        }
      });
    }

    return { lock, sha256Hex };
  }

  App.createAuthGate = createAuthGate;
  App.sha256Hex = sha256Hex;
})();
