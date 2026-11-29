(() => {
const App = (window.QuipuApp = window.QuipuApp || {});
const EXPECTED_SHA256 = 'fcede2b5dc19453a9cfbac59a40edcc92fd40177184ae2296326527d74e56a1f';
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
})();