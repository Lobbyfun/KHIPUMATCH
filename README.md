# KHIPUMATCH — Inteligencia Estructural del Quipu

Plataforma interactiva de análisis arqueológico, validación estadística y visualización textil de museo desarrollada para la **Hackatón Global del Quipu 2026** (`hackatonquipu.com`).

## Metodología Científica Auditable

1. **Cero imputación de nulos:** Nunca se convierte un `NULL` en `0` (en un quipu, el cero es ausencia de nudos y un `NULL` es deterioro físico o registro incompleto). Se exige **≥ 85% de integridad numérica real** sobre el corpus del Open Khipu Repository (`600` inventario → `582` quipus con cuerdas nivel 1 → escaneo progresivo `0–50` hasta `1,650` cuerdas y filtro comparable `10–85` de **174 quipus auditables**).
2. **Normalización proporcional (45% / 45% / 10%):** Consenso Dual entre Fórmula Lineal (`51.55%` bipartición estatal, `25.77%` cierre, `G=6`, perfil acumulado `M=100`, tasa de alternancia `R`) y Fórmula Exponencial + ANOVA $\eta^2$ + similitud coseno.
3. **Validación estadística contra el azar:** **1,000 permutaciones Monte Carlo** (Fisher–Yates con semilla determinista por quipu) barajando el orden de las cuerdas para rechazar la hipótesis nula ($p < 0.05$).

## Top 5 KhipuMatch (Consenso Dual · Invariante en todas las bandas `0–50` a `1,650` cuerdas)

| # | Código QU | Ficha / Alias | Cuerdas | Integridad | Puntaje | $z$-score | $p$-value |
| :-: | :--- | :--- | :-: | :-: | :-: | :-: | :-: |
| **1** | **QU0507** | `KH0522` · `UR284` | 22 | 95.5% | **84.54** | +2.93σ | **0.0050** |
| **2** | **QU0064** | `KH0065` · `AS054` | 21 | 90.5% | **73.91** | +1.84σ | **0.0380** |
| **3** | **QU0269** | `KH0277` · `UR047` | 43 | 100.0% | **73.39** | +3.49σ | **0.0010** |
| **4** | **QU0300** | `KH0313` · `UR076` | 24 | 100.0% | **71.11** | +2.51σ | **0.0080** |
| **5** | **QU0479** | `KH0494` · `UR258` | 41 | 100.0% | **69.62** | +2.62σ | **0.0260** |

## Ejecución local

Sin dependencias externas (Node.js nativo con compresión Brotli/Gzip):

```bash
node server/abrir_visor.js
```

Abrir en el navegador: `http://127.0.0.1:8080/`
