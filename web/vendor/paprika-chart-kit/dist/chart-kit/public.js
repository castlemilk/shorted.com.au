// No DOM, query client, validation runtime or chart framework required.
export { downsamplePoints, observedRuns } from "./sampling.js";
export { defaultAreaOpacity, gridDashArray, horizontalPlotBounds, signedAreaGradient, temporalPosition, visibleBaseline } from "./geometry.js";
export { bucketEventStarts, eventsAt, eventsInRange } from "./events.js";
export { assignSeriesColors } from "./identity.js";
export { seriesHex, seriesSlot, SERIES_PALETTE_NAMES } from "../series-palette.js";
export { sampleDensityHex, densityRampGradient } from "../density-palette.js";
export { formatWindowDuration, normalizeTimeWindow, sameTimeWindow, timeWindowFromPixels, timeWindowStep, } from "./windows.js";
export { chartMarkColor, contrastRatio } from "./contrast.js";
