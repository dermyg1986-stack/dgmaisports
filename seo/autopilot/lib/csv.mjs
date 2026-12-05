// Tiny RFC-4180 CSV helpers shared by the autopilot and the link checker.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f !== ""));
}

export const toCsv = (rows) =>
  rows.map((r) => r.map((f) => {
    const s = String(f ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\n") + "\n";

/** Load a CSV with a header row as { header, rows: object[] }. */
export function csvToObjects(text) {
  const [header, ...data] = parseCsv(text);
  return { header, rows: data.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))) };
}

export const objectsToCsv = (header, rows) => toCsv([header, ...rows.map((o) => header.map((h) => o[h] ?? ""))]);
