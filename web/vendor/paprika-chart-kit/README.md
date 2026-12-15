# @paprika/chart-kit

Portable chart primitives, studio style controls, sparklines, pie arcs, and statistical/financial overlay math extracted from Paprika Insights.

## Entry points

- `@paprika/chart-kit` — sampling, series palettes, density ramps, event lookup, time windows, contrast, and plot geometry (zero runtime deps)
- `@paprika/chart-kit/math` — SMA, EMA, Bollinger bands, z-score, rate of change, drawdown, rolling correlation, percentile rank, rebased index, spread, ratio, and declarative `applyOverlayTransform` / `transformPoints` (zero runtime deps)
- `@paprika/chart-kit/react` — `ChartCursorProvider`, `EventTicks`, `useChartTimeWindow` (React 18/19)
- `@paprika/chart-kit/studio` — `STYLE_LOOKS`, `StylePresets`, `StyleActions`, `StyleSegment`, seeded random styles (React 18/19)
- `@paprika/chart-kit/series` — D3 curve factories and observed-run path helper (`d3-shape`)
- `@paprika/chart-kit/sparkline` — `sparklineLayout` and `SparklineMarks` (React 18/19 + `d3-shape`)
- `@paprika/chart-kit/pie` — `pieLayout`, `PieSlice`, and `PieShadow` (React 18/19 + `d3-shape`)
