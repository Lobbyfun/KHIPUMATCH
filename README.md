# KHIPUMATCH — Inteligencia Estructural del Quipu

Plataforma web científica de análisis arqueológico, validación estadística por permutaciones, visualización textil 3D a 120 FPS y visión computacional desarrollada para la **Hackatón Global del Quipu 2026** (`hackatonquipu.com`).

- **Aplicación en vivo (GitHub Pages):** https://lobbyfun.github.io/KHIPUMATCH/
- **Notebook de validación reproducible:** [notebooks/validacion_khipumatch.ipynb](notebooks/validacion_khipumatch.ipynb)
- **Seguridad de acceso:** Puerta de verificación criptográfica **SHA-256** con sesión estrictamente volátil en memoria RAM (sin `localStorage`/`sessionStorage`).

---

## Cobertura de los 3 Pilares del Reto

1. **Buscador visual interactivo (`Khipu Realista a Color`)**
   - Dibuja las cuerdas de los **582 quipus** en su orden exacto registrado con colores Ascher/OKR, torsiones bicolores (`:`), nudos decimales (`S`, `L`, `E`) y modo **Rayos X Matemático** (resaltando Apertura, Cuerpo y Cierre del modelo de Huánuco).
   - Barra de diagnóstico automático del ejemplar abierto: muestra qué reglas de Huánuco coinciden y enumera explícitamente **qué datos faltan (`NULL ≠ 0`)**, dibujando las cuerdas dañadas con punta roja deshilachada.
2. **Ranking de 5 quipus (`Top 5 KhipuMatch`) + Duelo `#5 vs #6`**
   - Evalúa proporciones numéricas (**45%**), estructura física/posicional (**45%**) y patrón cromático Ascher (**10%**) en Consenso Dual (`50%` Lineal + `50%` Exponencial/ANOVA $\eta^2$), **sin imputar jamás valores vacíos como ceros** (integridad real $\ge 85\%$).
   - Incluye **Muro Comparativo 6 en 1** (Huánuco + Top 5 a escala reducida) y sección **Comparativa de Desempate `#5 vs #6`** demostrando la evidencia exacta que definió la frontera del Top 5 (`+6.38 pts` en Estructura Física: `6` subgrupos exactos en `QU0479` frente a `8` en `QU0467`).
3. **Validación estadística contra el azar + Notebook `.ipynb`**
   - Mezcla las cuerdas *dentro de cada ficha* **1,000 veces** (Fisher–Yates con semilla determinista por quipu) aplicando la exacta misma regla al orden original y a cada mezcla.
   - Grafica tanto el **histograma individual animado** como las **coincidencias globales del corpus: Orden Original vs. Cuerdas Mezcladas**, replicado íntegramente en [notebooks/validacion_khipumatch.ipynb](notebooks/validacion_khipumatch.ipynb).
4. **Bonus — Escáner Visual de Imágenes (`Motor CV v3 + Gemini Vision opcional`)**
   - Valida fotos reales de museo en `< 100 ms` (Auto-ROI contiguo para aislar vitrinas oscuras, rastreo de cuerdas en abanico por crestas 1D, detector híbrido de nudos por anchura + `|Gy|` y rechazo estricto de imágenes ajenas).

---

## Top 5 KhipuMatch (Consenso Dual · Invariante en todas las bandas `0–50` a `1,650`)

| # | Código QU | Ficha / Alias | Cuerdas | Integridad | Num. (45%) | Fís. (45%) | Color (10%) | Puntaje | $z$-score | $p$-value |
| :-: | :--- | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **1** | **QU0507** | `KH0522` · `UR284` | 22 | 95.5% | 41.37 | 36.80 | 6.37 | **84.54** | +2.93σ | **0.0050** |
| **2** | **QU0064** | `KH0065` · `AS054` | 21 | 90.5% | 31.04 | 34.05 | 8.82 | **73.91** | +1.84σ | **0.0380** |
| **3** | **QU0269** | `KH0277` · `UR047` | 43 | 100.0% | 31.28 | 34.22 | 7.88 | **73.39** | +3.49σ | **0.0010** |
| **4** | **QU0300** | `KH0313` · `UR076` | 24 | 100.0% | 32.78 | 35.54 | 2.79 | **71.11** | +2.51σ | **0.0080** |
| **5** | **QU0479** | `KH0494` · `UR258` | 41 | 100.0% | 27.63 | **40.18** | 1.81 | **69.62** | +2.62σ | **0.0260** |
| *6* | *QU0467* | *`KH0480` · `UR246`* | *34* | *100.0%* | *30.10* | *33.80* | *5.18* | *69.09* | *+2.36σ* | *0.0180* |

---

## Arquitectura Modular

```text
KHIPUMATCH/
├── index.html                           # Punto de entrada SPA (carga cifrada vía dist/loader.js)
├── package.json                         # Scripts: npm start, npm test, npm run check, build:secure
├── .nojekyll                            # Despliegue estático directo en GitHub Pages
├── .github/workflows/ci.yml             # Integración continua automática (GitHub Actions)
├── dist/
│   ├── loader.js                        # Puerta SHA-256 + descifrador AES-256-GCM en RAM
│   └── app.enc                          # Bundle de producción cifrado (PBKDF2 200k + AES-256-GCM)
├── scripts/
│   └── build-secure.js                  # Empaquetador criptográfico y eliminador léxico de comentarios
├── src/
│   ├── css/styles.css                   # Sistema de diseño claro/oscuro y vitrina museo
│   └── js/
│       ├── main.js                      # Orquestador de estado, filtros y pestañas
│       ├── core/                        # Capa de dominio pura (cero acoplamiento al DOM)
│       │   ├── auth-gate.js             # Puerta criptográfica SHA-256 + sesión RAM volátil
│       │   ├── colors.js                # Catálogo Ascher/OKR memoizado O(1) + escape XSS
│       │   ├── csv-parser.js            # Parser RFC-4180 acelerado por bloques (~70 ms / 37k filas)
│       │   ├── khipu-matcher.js         # Motor dual 45/45/10 + 1,000 Monte Carlo cero-asignaciones
│       │   └── khipu-vision.js          # Motor CV v3 (Auto-ROI museo + crestas 1D + textura |Gy|)
│       ├── engine/                      # Motor gráfico 3D volumétrico 120 FPS
│       │   ├── intro-splash.js          # Animación inicial Qhapaq Ñan
│       │   ├── khipu-engine.js          # Coordinador con ciclo de vida destroy() y modo estático
│       │   ├── khipu-physics.js         # Integración Verlet de cuerdas (0.017 ms/frame)
│       │   ├── khipu-renderer.js        # Renderizado por lotes y caché de sprites en reposo
│       │   └── khipu-sprites.js         # Atlas GPU de nudos decimales S / L / E
│       └── views/                       # Capa de presentación por vistas desacopladas
│           ├── drawer.js                # Panel lateral de inspección arqueológica por cuerda
│           ├── match-view.js            # Top 5, muro 6-en-1, duelo #5 vs #6 y laboratorio MC
│           ├── query-view.js            # Consultas rápidas estilo RBQL
│           ├── stats-view.js            # KPIs y distribuciones agregadas
│           ├── table-view.js            # Tabla Rainbow CSV paginada
│           └── vision-view.js           # Escáner visual de imágenes + Gemini Vision opcional
├── notebooks/
│   └── validacion_khipumatch.ipynb      # Notebook Python reproducible (Jupyter / Google Colab)
├── tests/
│   └── run-tests.js                     # Suite automatizada de sintaxis, CSV e invariancia Top 5
├── server/
│   └── abrir_visor.js                   # Servidor local Node.js nativo con Brotli/Gzip y ETag
├── data/
│   ├── huanuco-QU10001.csv              # Modelo etnohistórico de referencia (28 cuerdas)
│   └── quipus_hackathon.csv             # Corpus oficial OKR (37,526 filas · 582 quipus)
├── assets/img/                          # Emblema oficial e ilustración Quipukamayoc
└── docs/                                # Documentación y licencia OKR
```

---

## Ejecución y Pruebas Locales

Sin dependencias externas (`0` paquetes `npm` requeridos, solo Node.js nativo):

```bash
# 1. Ejecutar la suite completa de pruebas e invariancia estadística
npm test

# 2. Recompilar el bundle cifrado de producción (dist/app.enc) tras cambios en src/
npm run build:secure

# 3. Levantar el servidor local con compresión Brotli/Gzip
npm start
# Abrir en el navegador: http://127.0.0.1:8080/
```

---

## Declaración de Uso de Inteligencia Artificial

En cumplimiento con los principios de transparencia científica de la **Hackatón Global del Quipu 2026**, declaramos explícitamente cómo se utilizó la Inteligencia Artificial en el desarrollo de **KHIPUMATCH**:

1. **Desarrollo asistido por IA (ingeniería de software y documentación):**
   - Se empleó un asistente de IA generativa (**Google Antigravity / Gemini**) como copiloto de programación para acelerar la implementación modular de la interfaz web, optimización de rendimiento (`Float64Array`/`Int32Array`), motor de renderizado Canvas 2D, pruebas automatizadas (`tests/run-tests.js`), empaquetado cifrado (`AES-256-GCM`), redacción de documentación y generación de recursos gráficos de identidad visual (emblema de 9 cuerdas e ilustración del Quipukamayoc).
2. **Integración opcional en el Escáner Visual (`Gemini 2.5 Flash Vision`):**
   - El análisis de imágenes funciona **100% de forma determinista y local** en el navegador mediante nuestro **Motor CV v3** (Auto-ROI, imagen integral y rastreo de crestas 1D, sin llamar a ningún modelo de IA).
   - De manera estrictamente **opcional** y bajo activación manual del usuario (con su propia API Key en memoria RAM), la pestaña *Escáner Visual* permite solicitar una segunda opinión etnohistórica a **Gemini 2.5 Flash**.
3. **Cero intervención de IA en los cálculos arqueológicos ni en el ranking (100% determinista y auditable):**
   - Todos los puntajes del **Top 5**, el desempate **`#5 vs #6`**, el tratamiento estricto de valores faltantes (`NULL ≠ 0`, cero imputación) y las **1,000 permutaciones Monte Carlo** se calculan exclusivamente mediante fórmulas matemáticas explícitas y semillas reproducibles (`20261127`), verificables de forma independiente en [src/js/core/khipu-matcher.js](src/js/core/khipu-matcher.js), [tests/run-tests.js](tests/run-tests.js) y [notebooks/validacion_khipumatch.ipynb](notebooks/validacion_khipumatch.ipynb).
   - Ningún dato del corpus del **Open Khipu Repository (`quipus_hackathon.csv`)** ni del modelo de **Huánuco (`huanuco-QU10001.csv`)** fue generado, alterado o imputado por modelos de IA.

