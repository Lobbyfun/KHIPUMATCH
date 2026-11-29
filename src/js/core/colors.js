// Catálogo cromático Ascher / Open Khipu Repository y decodificador de cuerdas
(() => {
  const App = (window.QuipuApp = window.QuipuApp || {});

  // Paleta rica de tintes naturales andinos (algodón y alpaca teñida bajo luz de museo)
  const PALETTE = {
    W:   { hex: '#f5efe0', name: 'Blanco algodón' },
    AB:  { hex: '#e5d1a8', name: 'Crema / Alabastro' },
    MB:  { hex: '#945b32', name: 'Marrón medio' },
    KB:  { hex: '#9c8646', name: 'Marrón caqui dorado' },
    B:   { hex: '#2e2926', name: 'Negro carbón' },
    YB:  { hex: '#d89b2b', name: 'Ocre dorado' },
    LB:  { hex: '#c2884f', name: 'Marrón claro' },
    GG:  { hex: '#4f8c66', name: 'Verde andino' },
    DB:  { hex: '#59331d', name: 'Marrón oscuro' },
    NB:  { hex: '#6e3b2b', name: 'Marrón caoba' },
    HB:  { hex: '#ba7730', name: 'Marrón miel' },
    G:   { hex: '#93979a', name: 'Gris plata' },
    GY:  { hex: '#93979a', name: 'Gris plata' },
    RB:  { hex: '#b53c28', name: 'Terracota rojizo' },
    CB:  { hex: '#bd652e', name: 'Canela vivo' },
    BB:  { hex: '#472c1c', name: 'Marrón espresso' },
    BG:  { hex: '#1e8a8a', name: 'Turquesa andino' },
    RL:  { hex: '#c92a2e', name: 'Rojo cochinilla' },
    RD:  { hex: '#c92a2e', name: 'Rojo carmín' },
    YG:  { hex: '#9ab038', name: 'Verde oliva vivo' },
    BS:  { hex: '#3d6d99', name: 'Azul pizarra' },
    BY:  { hex: '#c79634', name: 'Pardo dorado' },
    LK:  { hex: '#ccb97c', name: 'Caqui luminoso' },
    BL:  { hex: '#2a5ca8', name: 'Azul índigo' },
    MBW: { hex: '#bd9872', name: 'Marrón avellana' },
    MBT: { hex: '#82522f', name: 'Marrón tostado' },
    LG:  { hex: '#6cb37a', name: 'Verde esmeralda claro' },
    RM:  { hex: '#992232', name: 'Rojo guinda' },
    D:   { hex: '#4d433a', name: 'Oscuro natural' },
    LC:  { hex: '#d49359', name: 'Canela dorado' },
    FB:  { hex: '#b88851', name: 'Marrón leonado' },
    BD:  { hex: '#1f4275', name: 'Azul profundo' },
    SY:  { hex: '#e6c245', name: 'Amarillo oro paja' },
    PK:  { hex: '#db7b83', name: 'Rosa cochinilla' },
    OR:  { hex: '#df6f24', name: 'Naranja terracota' },
    YW:  { hex: '#f0c435', name: 'Amarillo Inti' },
    PB:  { hex: '#7a4563', name: 'Púrpura andino' },
    PR:  { hex: '#8c3f73', name: 'Púrpura real' },
    GN:  { hex: '#2e8b57', name: 'Verde esmeralda' },
    DG:  { hex: '#1c6340', name: 'Verde jade oscuro' },
    WB:  { hex: '#e3d3b6', name: 'Blanco marfil' },
    SB:  { hex: '#785234', name: 'Marrón sombra' },
    TB:  { hex: '#a3774c', name: 'Marrón tabaco' },
    OB:  { hex: '#ad782e', name: 'Marrón ocre' },
    EB:  { hex: '#5e422e', name: 'Marrón ébano' },
    U:   { hex: '#cfc5b4', name: 'Fibra natural' }
  };

  const SORTED_PALETTE_KEYS = Object.keys(PALETTE).sort((a, b) => b.length - a.length);
  const TOKEN_CACHE = new Map();
  const CORD_COLOR_CACHE = new Map();
  const CSS_COLOR_CACHE = new Map();
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function resolveToken(code) {
    const clean = (code || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!clean) return { hex: '#cfc8ba', name: 'Sin color' };
    if (PALETTE[clean]) return PALETTE[clean];
    const cached = TOKEN_CACHE.get(clean);
    if (cached) return cached;
    for (let i = 0; i < SORTED_PALETTE_KEYS.length; i++) {
      const k = SORTED_PALETTE_KEYS[i];
      if (clean.startsWith(k)) {
        const res = { hex: PALETTE[k].hex, name: `${PALETTE[k].name} (${clean})` };
        TOKEN_CACHE.set(clean, res);
        return res;
      }
    }
    let h = 0;
    for (let i = 0; i < clean.length; i++) h = (h * 31 + clean.charCodeAt(i)) % 360;
    const res = { hex: `hsl(${h}, 30%, 54%)`, name: clean };
    TOKEN_CACHE.set(clean, res);
    return res;
  }

  const EMPTY_CORD_COLOR = {
    raw: '',
    mode: 'empty',
    segments: [{ mode: 'empty', colors: ['#d6cfc2'], label: 'Sin registro' }],
    summary: 'Sin registro de color (NULL)'
  };

  /**
   * Analiza un código FULL_COLOR del dataset (ej: "MB", "AB:W", "W-MB", "YB*W", "W|MB:AB")
   * Memoizado por código (955 códigos únicos -> O(1) instantáneo en tabla y visor).
   */
  function parseCordColor(raw) {
    if (!raw || !raw.trim()) return EMPTY_CORD_COLOR;
    const cached = CORD_COLOR_CACHE.get(raw);
    if (cached) return cached;

    // Separar bandas longitudinales (| = múltiples registros, - = cambio de color a lo largo)
    const rawBands = raw.split(/\s*[|-]\s*/).filter(Boolean);
    const segments = rawBands.map(band => {
      if (band.includes(':')) {
        const parts = band.split(':').filter(Boolean);
        const c1 = resolveToken(parts[0]);
        const c2 = resolveToken(parts[1] || parts[0]);
        return { mode: 'barber', colors: [c1.hex, c2.hex], names: [c1.name, c2.name], label: band };
      }
      if (band.includes('*') || band.includes('%')) {
        const parts = band.split(/[*%]/).filter(Boolean);
        const c1 = resolveToken(parts[0]);
        const c2 = resolveToken(parts[1] || parts[0]);
        return { mode: 'mottled', colors: [c1.hex, c2.hex], names: [c1.name, c2.name], label: band };
      }
      const c = resolveToken(band);
      return { mode: 'solid', colors: [c.hex], names: [c.name], label: band };
    });

    let mode = segments[0].mode;
    if (segments.length > 1) mode = 'banded';

    const descParts = segments.map(s => {
      if (s.mode === 'barber') return `Trenzado bicolor (${s.names[0]} + ${s.names[1]})`;
      if (s.mode === 'mottled') return `Jaspeado (${s.names[0]} / ${s.names[1]})`;
      return s.names[0];
    });
    const summary = segments.length > 1
      ? `Por tramos (${segments.length}): ${descParts.join(' → ')}`
      : descParts[0];

    const res = { raw, mode, segments, summary };
    CORD_COLOR_CACHE.set(raw, res);
    return res;
  }

  function colorToCss(raw) {
    const key = raw || '';
    const cached = CSS_COLOR_CACHE.get(key);
    if (cached) return cached;
    const parsed = parseCordColor(key);
    let css;
    if (parsed.mode === 'empty') {
      css = 'repeating-linear-gradient(-45deg, #e7e2d7 0 3px, #f7f5ef 3px 6px)';
    } else if (parsed.segments.length > 1) {
      const n = parsed.segments.length;
      const stops = parsed.segments.map((s, i) => {
        const a = Math.round((i / n) * 100);
        const b = Math.round(((i + 1) / n) * 100);
        return `${s.colors[0]} ${a}%, ${s.colors[0]} ${b}%`;
      });
      css = `linear-gradient(180deg, ${stops.join(', ')})`;
    } else {
      const seg = parsed.segments[0];
      if (seg.mode === 'barber') {
        css = `repeating-linear-gradient(45deg, ${seg.colors[0]} 0 4px, ${seg.colors[1]} 4px 8px)`;
      } else if (seg.mode === 'mottled') {
        css = `radial-gradient(circle at 30% 35%, ${seg.colors[1]} 2px, transparent 2.5px), radial-gradient(circle at 72% 70%, ${seg.colors[1]} 2px, transparent 2.5px), ${seg.colors[0]}`;
      } else {
        css = seg.colors[0];
      }
    }
    CSS_COLOR_CACHE.set(key, css);
    return css;
  }

  function describeCordType(conexionEstado) {
    switch (conexionEstado) {
      case 'primary':
        return { short: 'Primaria', label: 'Colgante primaria directa', style: 'solid' };
      case 'primary_inferred_zero_sentinel':
        return { short: 'Primaria (inf.)', label: 'Primaria inferida (centinela 0)', style: 'dashed' };
      case 'unresolved':
        return { short: 'Sin resolver', label: 'Conexión sin resolver', style: 'dotted' };
      default:
        return { short: conexionEstado || '—', label: conexionEstado || 'Desconocido', style: 'solid' };
    }
  }

  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, m => ESC_MAP[m]);
  }

  App.colors = { PALETTE, resolveToken, parseCordColor, colorToCss, describeCordType };
  App.escHtml = escHtml;
})();
