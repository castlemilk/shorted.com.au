export { downsamplePoints, observedRuns, type Point } from "./sampling.js";
export { defaultAreaOpacity, gridDashArray, horizontalPlotBounds, signedAreaGradient, temporalPosition, visibleBaseline } from "./geometry.js";
export { bucketEventStarts, eventsAt, eventsInRange, type RecordedEvent } from "./events.js";
export { assignSeriesColors, type SeriesColorInput, type SeriesColorSubject } from "./identity.js";
export { seriesHex, seriesSlot, SERIES_PALETTE_NAMES, type SeriesPaletteName } from "../series-palette.js";
export { sampleDensityHex, densityRampGradient, type ColorRampName } from "../density-palette.js";
export { formatWindowDuration, normalizeTimeWindow, sameTimeWindow, timeWindowFromPixels, timeWindowStep, type ChartTimeWindow, type ObservationWindow, } from "./windows.js";
export { chartMarkColor, contrastRatio } from "./contrast.js";
