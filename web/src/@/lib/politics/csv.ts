/**
 * Pure RFC 4180 CSV serialiser and browser download helper for politician
 * explorer exports. Zero runtime dependencies so client islands keep their
 * bundle lean and pass client-boundary.test.ts.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(
  headerNote: string,
  headers: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  const lines: string[] = [];
  if (headerNote.trim()) {
    lines.push(`# ${headerNote.trim().replace(/[\r\n]+/g, " ")}`);
  }
  lines.push(headers.map((h) => escapeCsvCell(h)).join(","));
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
