// Pantalla de carga cinematográfica KHIPUMATCH:
// Quipukamayoc corriendo con su khipu a color sobre el Qhapaq Ñan + partículas doradas y montañas en paralaje
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  const STAGES = [
    { at: 0,  text: 'Despertando al Quipukamayoc en el Qhapaq Ñan…' },
    { at: 26, text: 'Cargando corpus arqueológico (37,526 cuerdas · 582 quipus)…' },
    { at: 54, text: 'Aplicando cero imputación de nulos (174 quipus auditables)…' },
    { at: 80, text: 'Calibrando fórmula 45% / 45% / 10% y 1,000 Monte Carlo…' },
    { at: 98, text: '¡KHIPUMATCH listo para explorar!' }
  ];

  function createIntroSplash() {
    const overlay = document.getElementById('km-intro');
    if (!overlay) return { setDataReady() {}, replay() {} };

    const canvas = document.getElementById('km-intro-canvas');
    const ctx = canvas.getContext('2d');
    const runnerWrap = document.getElementById('km-runner-wrap');
    const progressFill = document.getElementById('km-progress-fill');
    const pctEl = document.getElementById('km-progress-pct');
    const statusEl = document.getElementById('km-progress-status');
    const skipBtn = document.getElementById('km-skip-intro');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const MIN_DURATION_MS = reduceMotion ? 700 : 2400;

    let rafId = 0;
    let active = false;
    let dataReady = false;
    let startTime = 0;
    let progress = 0;
    let scrollX = 0;
    let particles = [];
    let W = 960, H = 540, dpr = 1;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = overlay.clientWidth || window.innerWidth;
      H = overlay.clientHeight || window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }

    function spawnDust(rx, ry, count) {
      const palette = ['#f5c542', '#e07a5f', '#e9c46a', '#2ec4b6', '#f4a261'];
      for (let i = 0; i < count; i++) {
        particles.push({
          x: rx + (Math.random() - 0.5) * 26,
          y: ry + (Math.random() - 0.5) * 14,
          vx: -(110 + Math.random() * 190),
          vy: -(20 + Math.random() * 65),
          size: 2 + Math.random() * 4.5,
          life: 1,
          decay: 0.9 + Math.random() * 1.1,
          color: palette[Math.floor(Math.random() * palette.length)]
        });
      }
    }

    function drawMountains(yBase, amp, freq, phase, color, speedMul) {
      ctx.beginPath();
      ctx.moveTo(0, H);
      const step = 28;
      for (let x = 0; x <= W + step; x += step) {
        const sx = (x + scrollX * speedMul) * freq;
        const ridge =
          Math.sin(sx + phase) * amp * 0.55 +
          Math.sin(sx * 2.13 + phase * 1.7) * amp * 0.3 +
          Math.cos(sx * 0.47 + phase * 0.5) * amp * 0.25;
        ctx.lineTo(x, yBase - Math.abs(ridge));
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }

    function drawScene(dt, tSec) {
      ctx.save();
      ctx.scale(dpr, dpr);

      // Cielo andino amanecer dorado-terracota
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#120d0a');
      sky.addColorStop(0.45, '#261611');
      sky.addColorStop(0.76, '#4d2316');
      sky.addColorStop(1, '#1a110c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Sol Inti radiante en el horizonte
      const sunX = W * 0.5;
      const sunY = H * 0.68;
      const sunR = Math.min(W, H) * 0.36;
      const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, sunR);
      glow.addColorStop(0, 'rgba(255, 212, 96, 0.36)');
      glow.addColorStop(0.42, 'rgba(224, 122, 95, 0.16)');
      glow.addColorStop(1, 'rgba(224, 122, 95, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // Rayos solares sutiles girando
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(tSec * 0.05);
      for (let i = 0; i < 12; i++) {
        ctx.rotate((Math.PI * 2) / 12);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-16, -sunR * 1.25);
        ctx.lineTo(16, -sunR * 1.25);
        ctx.closePath();
        ctx.fillStyle = 'rgba(245, 197, 66, 0.032)';
        ctx.fill();
      }
      ctx.restore();

      // Estrellas sutiles arriba
      ctx.fillStyle = 'rgba(255, 240, 210, 0.35)';
      for (let i = 0; i < 28; i++) {
        const sx = ((i * 197.3) % W);
        const sy = ((i * 73.1) % (H * 0.38));
        const tw = 0.4 + 0.6 * Math.sin(tSec * 2.3 + i);
        ctx.globalAlpha = 0.18 + tw * 0.35;
        ctx.fillRect(sx, sy, 2, 2);
      }
      ctx.globalAlpha = 1;

      // Cordilleras en paralaje (3 capas)
      const roadY = H * 0.80;
      drawMountains(roadY - 12, H * 0.22, 0.0042, 0.8, '#2b1812', 0.14);
      drawMountains(roadY - 4, H * 0.14, 0.0068, 2.4, '#21130e', 0.34);
      drawMountains(roadY + 4, H * 0.075, 0.011, 4.1, '#180e0a', 0.68);

      // Qhapaq Ñan (camino empedrado inca desplazándose)
      ctx.fillStyle = '#150d09';
      ctx.fillRect(0, roadY, W, H - roadY);

      // Línea dorada del borde del camino
      const roadGlow = ctx.createLinearGradient(0, roadY, W, roadY);
      roadGlow.addColorStop(0, 'rgba(245, 197, 66, 0.08)');
      roadGlow.addColorStop(0.5, 'rgba(245, 197, 66, 0.45)');
      roadGlow.addColorStop(1, 'rgba(245, 197, 66, 0.08)');
      ctx.strokeStyle = roadGlow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, roadY);
      ctx.lineTo(W, roadY);
      ctx.stroke();

      // Lajas de piedra inca corriendo bajo sus pies
      const stoneSpacing = 74;
      const offset = (scrollX * 1.75) % stoneSpacing;
      ctx.strokeStyle = 'rgba(233, 196, 106, 0.14)';
      ctx.lineWidth = 1.5;
      for (let x = -stoneSpacing; x < W + stoneSpacing; x += stoneSpacing) {
        const px = x - offset;
        ctx.beginPath();
        ctx.moveTo(px, roadY + 2);
        ctx.lineTo(px - 22, roadY + 24);
        ctx.stroke();
      }

      // Líneas de velocidad suaves alrededor del corredor
      const runnerRect = runnerWrap.getBoundingClientRect();
      const rx = runnerRect.left + runnerRect.width * 0.35;
      const ry = runnerRect.bottom - 20;

      if (!reduceMotion && Math.random() < 0.72) {
        spawnDust(rx, ry, 2);
      }

      // Dibujar y actualizar partículas de polvo dorado y hebras luminosas
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 60 * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, p.life * 0.8);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    function updateStatusText(pct) {
      let msg = STAGES[0].text;
      for (const st of STAGES) {
        if (pct >= st.at) msg = st.text;
      }
      statusEl.textContent = msg;
    }

    let lastNow = 0;
    function frame(now) {
      if (!active) return;
      const dt = Math.min(0.05, (now - lastNow) / 1000 || 0.016);
      lastNow = now;
      const elapsed = now - startTime;
      const tSec = elapsed / 1000;

      // Avance suave: llega hasta 92% mientras cargan datos, y cierra a 100% cuando dataReady + tiempo mínimo
      const timeFrac = Math.min(1, elapsed / MIN_DURATION_MS);
      const easedTime = 1 - Math.pow(1 - timeFrac, 2.2);
      const target = dataReady ? Math.min(100, easedTime * 100) : Math.min(91, easedTime * 91);
      progress += (target - progress) * Math.min(1, dt * 7);
      if (dataReady && elapsed >= MIN_DURATION_MS && progress > 99.1) progress = 100;

      scrollX += (reduceMotion ? 60 : 280) * dt;

      // Posicionar al Quipukamayoc a lo largo de la pista (de 6% a 88%)
      const pct = Math.min(100, Math.max(0, progress));
      const trackPos = 6 + (pct / 100) * 82;
      runnerWrap.style.left = `${trackPos}%`;
      progressFill.style.width = `${pct.toFixed(1)}%`;
      pctEl.textContent = `${Math.round(pct)}%`;
      updateStatusText(pct);

      drawScene(dt, tSec);

      if (pct >= 100) {
        active = false;
        setTimeout(() => dismiss(), 320);
        return;
      }
      rafId = requestAnimationFrame(frame);
    }

    function start() {
      cancelAnimationFrame(rafId);
      particles = [];
      progress = 0;
      scrollX = 0;
      startTime = performance.now();
      lastNow = startTime;
      active = true;
      overlay.classList.remove('hidden', 'km-intro-exit');
      document.body.classList.add('km-intro-lock');
      resize();
      rafId = requestAnimationFrame(frame);
    }

    function dismiss() {
      active = false;
      cancelAnimationFrame(rafId);
      overlay.classList.add('km-intro-exit');
      document.body.classList.remove('km-intro-lock');
      setTimeout(() => overlay.classList.add('hidden'), 560);
    }

    window.addEventListener('resize', () => { if (active) resize(); });
    if (skipBtn) skipBtn.addEventListener('click', dismiss);
    window.addEventListener('keydown', e => {
      if (!active) return;
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        dismiss();
      }
    });

    // Arrancar automáticamente al abrir KHIPUMATCH
    start();

    return {
      setDataReady() { dataReady = true; },
      replay() {
        dataReady = true;
        start();
      },
      dismiss
    };
  }

  App.createIntroSplash = createIntroSplash;
})();
