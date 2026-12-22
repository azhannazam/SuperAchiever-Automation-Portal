// CSV export helpers. Every field is quoted (so commas, quotes and newlines in
// names can't break columns) and the file starts with a UTF-8 BOM so Excel
// opens non-ASCII names correctly.
import { mytParts } from "./myTime";

/** Quote one CSV field; null/undefined become an empty field. */
// Text starting with = + - @ (or tab/CR) is prefixed with ' so Excel won't run it
// as a formula (CSV injection). Real numbers are left untouched.
export const csvEscape = (value: unknown): string => {
  let text = String(value ?? "");
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

/** Build a full CSV document (with BOM) from a header row and data rows. */
export const toCsv = (headers: string[], rows: unknown[][]): string =>
  "\uFEFF" + [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");

/** yyyy-MM-dd of an instant in Malaysia time, or a fallback for missing dates. */
export function mytIsoDate(date: Date | null, fallback = "N/A"): string {
  if (!date) return fallback;
  const p = mytParts(date);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Trigger a browser download of CSV text. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000); // revoking at once can cancel the download
}
