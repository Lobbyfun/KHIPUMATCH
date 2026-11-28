// Motor de Física Verlet ultrarrápido con sueño por cuerda (per-cord sleep)
// Solo simula las cuerdas activas cerca del cursor o arrastradas (0% CPU en reposo).
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  const PHYS = {
    damping: 3.6,
    restore: 4.8,
    restoreDrag: 1.35,
    dragGravity: 540,
    iterations: 9,
    iterationsDrag: 14,
    segLen: 24,
    hoverRadius: 52,
    hoverNeighborExtra: 12,
    hoverNeighbors: 2,
    hoverForce: 8.2,
    hoverForceNeighbor: 2.4,
    hoverVertical: 0.20,
    grabRadius: 34,
    minGrabBelowPin: 10,
    restEpsilon: 0.30
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function solveChain(nodes, n, rest, grabIdx, reverse) {
    const last = n - 2;
    for (let s = 0; s <= last; s++) {
      const i = reverse ? last - s : s;
      const a = nodes[i], b = nodes[i + 1];
      const fa = i === 0 || i === grabIdx;
      const fb = (i + 1) === grabIdx;
      if (fa && fb) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const diff = (d - rest) / d;
      if (fa) {
        b.x -= dx * diff;
        b.y -= dy * diff;
      } else if (fb) {
        a.x += dx * diff;
        a.y += dy * diff;
      } else {
        const h = diff * 0.5;
        a.x += dx * h; a.y += dy * h;
        b.x -= dx * h; b.y -= dy * h;
      }
    }
  }

  function stepPhysics(engine, dt) {
    if (!engine.physicsEnabled || engine.reduceMotion || !engine.cords.length) return false;

    const cords = engine.cords;
    const len = cords.length;
    const grabCord = engine.grab.cord;
    const dragging = !!grabCord;
    const damp = Math.exp(-PHYS.damping * dt);
    const restoreF = 1 - Math.exp(-(dragging ? PHYS.restoreDrag : PHYS.restore) * dt);
    const g = (dragging ? PHYS.dragGravity : 0) * dt * dt;
    const iters = dragging ? PHYS.iterationsDrag : PHYS.iterations;

    let hoverIdx = -1;
    if (dragging) hoverIdx = grabCord._idx;
    else if (engine.mouse.inside && engine.hoveredCord) hoverIdx = engine.hoveredCord._idx;

    const mx = engine.mouse.x;
    const my = engine.mouse.y;
    let anyMoving = dragging;

    for (let ci = 0; ci < len; ci++) {
      const c = cords[ci];
      const off = hoverIdx >= 0 ? Math.abs(ci - hoverIdx) : 999;
      const affected = off <= PHYS.hoverNeighbors;
      const isGrabbed = grabCord === c;

      // Si es subsidiaria, despertar si su cuerda madre está despierta
      const parentAwake = c.isSub && c.parentCord && !c.parentCord.atRest;

      // Despertar cuerda si el cursor la afecta o se arrastra
      if (affected || isGrabbed || parentAwake) {
        c.atRest = false;
      }

      // Dormida -> saltar por completo (0 CPU)
      if (c.atRest) continue;

      const nodes = c.nodes;
      const n = c.n;
      const top = nodes[0];

      if (c.isSub && c.parentCord) {
        const pNode = c.parentCord.nodes[c.parentNodeIdx];
        c._pinShiftX = pNode.x - top.rx;
        c._pinShiftY = pNode.y - top.ry;
        top.x = top.ox = pNode.x;
        top.y = top.oy = pNode.y;
      } else {
        c._pinShiftX = 0;
        c._pinShiftY = 0;
      }

      const R = PHYS.hoverRadius + off * PHYS.hoverNeighborExtra;
      const R2 = R * R;
      const kForce = off === 0 ? PHYS.hoverForce : PHYS.hoverForceNeighbor;
      const psx = c._pinShiftX;
      const psy = c._pinShiftY;

      for (let i = 1; i < n; i++) {
        const nd = nodes[i];
        const vx = (nd.x - nd.ox) * damp;
        const vy = (nd.y - nd.oy) * damp;
        nd.ox = nd.x;
        nd.oy = nd.y;
        nd.x += vx + (nd.rx + psx - nd.x) * restoreF;
        nd.y += vy + g + (nd.ry + psy - nd.y) * restoreF;

        if (affected) {
          const dx = nd.x - mx;
          const dy = nd.y - my;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 1e-6) {
            const r = Math.sqrt(d2);
            const t = 1 - r / R;
            const f = t * t * kForce;
            nd.x += (dx / r) * f;
            nd.y += (dy / r) * f * PHYS.hoverVertical;
          }
        }
      }

      const grabIdx = isGrabbed ? engine.grab.i : -1;
      const gx = mx;
      const gy = my < top.y + PHYS.minGrabBelowPin ? top.y + PHYS.minGrabBelowPin : my;

      for (let it = 0; it < iters; it++) {
        if (grabIdx >= 0) { nodes[grabIdx].x = gx; nodes[grabIdx].y = gy; }
        solveChain(nodes, n, c.rest, grabIdx, (it & 1) === 1);
      }
      if (grabIdx >= 0) { nodes[grabIdx].x = gx; nodes[grabIdx].y = gy; }

      const e = nodes[n - 1];
      c.tasselLag += (clamp(-(e.x - e.ox) * 0.06, -0.55, 0.55) - c.tasselLag) * 0.18;

      let maxErr = 0;
      for (let i = 1; i < n; i++) {
        const nd = nodes[i];
        const ex = nd.x - (nd.rx + psx), ey = nd.y - (nd.ry + psy);
        const vx = nd.x - nd.ox, vy = nd.y - nd.oy;
        const err = Math.abs(ex) + Math.abs(ey) + Math.abs(vx) + Math.abs(vy);
        if (err > maxErr) maxErr = err;
      }

      if (maxErr > PHYS.restEpsilon || isGrabbed || affected || parentAwake) {
        anyMoving = true;
      } else {
        // Anclar con exactitud y volver a estado de reposo (usa caché GPU de 0.02 ms)
        for (let i = 1; i < n; i++) {
          const nd = nodes[i];
          nd.x = nd.ox = nd.rx;
          nd.y = nd.oy = nd.ry;
        }
        c.tasselLag = 0;
        c.atRest = true;
      }
    }

    return anyMoving;
  }

  App.khipuPhysics = { PHYS, stepPhysics };
})();
