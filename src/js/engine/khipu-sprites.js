// Atlas de Sprites GPU y Caché de Colores para KHIPUMATCH
// Pre-renderiza nudos 3D (S, E, L2-L9, NULL) con sombreado cilíndrico de museo UNA sola vez,
// y cachea cada cuerda en reposo en un bitmap offscreen para dibujar a 120 FPS (< 0.02 ms/cuerda).
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  const shadeCache = new Map();
  function shadeHex(hex, amount) {
    if (!hex || hex.charCodeAt(0) !== 35 || hex.length !== 7) return hex;
    const key = hex + amount;
    const hit = shadeCache.get(key);
    if (hit) return hit;
    const n = parseInt(hex.slice(1), 16);
    const r = clamp(((n >> 16) & 255) + amount, 0, 255);
    const g = clamp(((n >> 8) & 255) + amount, 0, 255);
    const b = clamp((n & 255) + amount, 0, 255);
    const out = `rgb(${r},${g},${b})`;
    if (shadeCache.size < 1024) shadeCache.set(key, out);
    return out;
  }

  const warmCache = new Map();
  function mixWarmHighlight(hex, factor) {
    if (!hex || hex.charCodeAt(0) !== 35 || hex.length !== 7) return '#fff2cf';
    const key = hex + factor;
    const hit = warmCache.get(key);
    if (hit) return hit;
    const n = parseInt(hex.slice(1), 16);
    const r = clamp(Math.round(lerp((n >> 16) & 255, 255, factor)), 0, 255);
    const g = clamp(Math.round(lerp((n >> 8) & 255, 244, factor)), 0, 255);
    const b = clamp(Math.round(lerp(n & 255, 206, factor)), 0, 255);
    const out = `rgb(${r},${g},${b})`;
    if (warmCache.size < 1024) warmCache.set(key, out);
    return out;
  }

  const desatCache = new Map();
  function desaturateSepia(hex) {
    if (!hex || hex.charCodeAt(0) !== 35 || hex.length !== 7) return '#9c9282';
    const hit = desatCache.get(hex);
    if (hit) return hit;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const lum = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
    const rr = clamp(Math.round(lerp(r, lum * 1.06 + 12, 0.72)), 0, 255);
    const gg = clamp(Math.round(lerp(g, lum * 0.99 + 8, 0.72)), 0, 255);
    const bb = clamp(Math.round(lerp(b, lum * 0.86, 0.72)), 0, 255);
    const out = `rgb(${rr},${gg},${bb})`;
    if (desatCache.size < 512) desatCache.set(hex, out);
    return out;
  }

  function createWeavePattern(isMuseumDark) {
    const p = document.createElement('canvas');
    p.width = 16;
    p.height = 16;
    const g = p.getContext('2d');
    g.fillStyle = isMuseumDark ? 'rgba(255, 232, 190, 0.022)' : 'rgba(92, 68, 42, 0.028)';
    for (let y = 0; y < 16; y += 4) g.fillRect(0, y, 16, 1);
    g.fillStyle = isMuseumDark ? 'rgba(0, 0, 0, 0.10)' : 'rgba(92, 68, 42, 0.022)';
    for (let x = 0; x < 16; x += 4) g.fillRect(x, 0, 1, 16);
    return p;
  }

  // Dibuja un giro de nudo con calidad máxima de museo (solo corre 1 vez por sprite en el atlas!)
  function drawHQCoil(ctx, cx, cy, rx, ry, rot, col, ink, dashed) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    const g = ctx.createLinearGradient(-rx * 0.25, -ry, rx * 0.25, ry);
    g.addColorStop(0.0, shadeHex(col, -36));
    g.addColorStop(0.24, mixWarmHighlight(col, 0.56));
    g.addColorStop(0.55, col);
    g.addColorStop(0.84, shadeHex(col, -52));
    g.addColorStop(1.0, shadeHex(col, -78));

    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    // Micro-estrías y reflejo especular dentro del giro
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(18, 10, 6, 0.36)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let x = -rx + 3; x <= rx - 2; x += 4.2) {
      ctx.moveTo(x - 1.4, -ry);
      ctx.quadraticCurveTo(x + 1.2, 0, x - 0.8, ry);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 248, 224, 0.48)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(-rx * 0.12, -ry * 0.34, rx * 0.62, ry * 0.22, -0.06, Math.PI * 1.05, Math.PI * 1.92);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.05;
    if (dashed) ctx.setLineDash([3, 2.2]);
    ctx.stroke();
    ctx.restore();
  }

  const knotAtlas = new Map();
  const INK = '#140e0a';

  /**
   * Devuelve un bitmap offscreen pre-renderizado en alta calidad para cualquier nudo.
   * Costo en runtime: 1 solo ctx.drawImage (~0.01 ms).
   */
  function getKnotSprite(kind, turns, colA, colB, mode, dpr) {
    const t = kind === 'long' ? clamp(turns, 2, 9) : 1;
    const key = `${kind}|${t}|${colA}|${mode === 'barber' ? colB : ''}|${dpr}`;
    const hit = knotAtlas.get(key);
    if (hit) return hit;

    const gap = t <= 5 ? 6.6 : 5.2;
    const w = 44;
    const h = kind === 'long' ? Math.ceil((t - 1) * gap + 30) : 34;
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.translate(w * 0.5, h * 0.5);

    if (kind === 'unvalued') {
      ctx.beginPath(); ctx.ellipse(2.5, 3.6, 10.6, 6.8, -0.16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
      drawHQCoil(ctx, 0, 0, 10.6, 6.8, -0.16, desaturateSepia(colA), '#e9b44c', true);
      ctx.fillStyle = '#f5c542';
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('?', 0, 3);
    } else if (kind === 'single') {
      ctx.beginPath(); ctx.ellipse(2.4, 5.0, 10.4, 5.8, -0.18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.34)'; ctx.fill();
      drawHQCoil(ctx, -0.4, 2.4, 10.4, 5.5, -0.18, shadeHex(colA, -8), INK, false);
      drawHQCoil(ctx, 0.5, -2.6, 9.4, 4.9, -0.22, colA, INK, false);
      ctx.beginPath();
      ctx.moveTo(-4.5, -3.5);
      ctx.quadraticCurveTo(0.5, 0.5, 5.2, 3.8);
      ctx.strokeStyle = 'rgba(20, 12, 6, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (kind === 'eight') {
      ctx.beginPath(); ctx.ellipse(3.0, 5.2, 9.8, 8.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.34)'; ctx.fill();
      drawHQCoil(ctx, 2.6, 3.9, 8.8, 5.4, -0.44, mode === 'barber' ? colB : shadeHex(colA, -10), INK, false);
      drawHQCoil(ctx, -2.6, -3.9, 8.8, 5.4, 0.44, colA, INK, false);
      ctx.beginPath();
      ctx.moveTo(-4.5, 2.5);
      ctx.lineTo(4.5, -2.5);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.1;
      ctx.stroke();
    } else if (kind === 'long') {
      const total = (t - 1) * gap;
      ctx.beginPath();
      ctx.ellipse(2.8, 4.0, 12.6, total * 0.5 + 5.8, -0.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fill();

      for (let j = t - 1; j >= 0; j--) {
        const y = -total * 0.5 + j * gap;
        const bulge = 1 - Math.abs(j / (t - 1) - 0.5) * 0.16;
        const coilCol = mode === 'barber'
          ? (j % 2 === 0 ? colA : colB)
          : (j % 2 === 0 ? colA : shadeHex(colA, -10));
        drawHQCoil(ctx, 0, y, 13.0 * bulge, 5.3, -0.24, coilCol, INK, false);
      }

      // Hilo diagonal de traba característico del nudo largo inca
      ctx.beginPath();
      ctx.moveTo(-4.8, -total * 0.5 - 3.2);
      ctx.quadraticCurveTo(3.2, 0, -2.5, total * 0.5 + 3.2);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.strokeStyle = mixWarmHighlight(colA, 0.25);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    const entry = { cv, w, h };
    if (knotAtlas.size > 600) knotAtlas.clear();
    knotAtlas.set(key, entry);
    return entry;
  }

  App.khipuSprites = {
    shadeHex,
    mixWarmHighlight,
    desaturateSepia,
    createWeavePattern,
    getKnotSprite,
    INK
  };
})();
