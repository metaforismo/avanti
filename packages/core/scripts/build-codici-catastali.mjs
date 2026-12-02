// Builds src/codici-catastali.data.ts from the ANPR open data (Ministero dell'Interno, CC BY 4.0).
// Usage: node scripts/build-codici-catastali.mjs [comuni.csv stati.xlsx]
// Without arguments it downloads both files from the URLs below. Source, date and licence are
// recorded in docs/research/codice-fiscale.md: update that page when you regenerate.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

export const SOURCES = {
  comuni: "https://www.anagrafenazionale.interno.it/wp-content/uploads/ANPR_archivio_comuni.csv",
  stati: "https://www.anagrafenazionale.interno.it/wp-content/uploads/tabella_2_statiesteri.xlsx",
};

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  const [header, ...body] = rows;
  return body.map((values) => Object.fromEntries(header.map((key, i) => [key, values[i] ?? ""])));
}

/** The few entries of a ZIP (an .xlsx) we need, without a dependency. */
function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("ZIP non valido");
  const entries = new Map();
  let offset = buffer.readUInt32LE(end + 16);
  for (let n = buffer.readUInt16LE(end + 10); n > 0; n--) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("ZIP non valido");
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + size);
    entries.set(name, () => (method === 8 ? inflateRawSync(data) : data).toString("utf8"));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const xmlText = (xml) =>
  xml
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");

/** First sheet of an .xlsx as objects keyed by the header row. */
export function parseXlsx(buffer) {
  const zip = unzip(buffer);
  const strings = [
    ...(zip.get("xl/sharedStrings.xml")?.() ?? "").matchAll(/<si>(.*?)<\/si>/gs),
  ].map((match) => xmlText(match[1]));
  const sheet = zip.get("xl/worksheets/sheet1.xml")?.();
  if (!sheet) throw new Error("Foglio non trovato");
  const rows = [...sheet.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map((row) => {
    const cells = {};
    for (const cell of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      const value = /<v>(.*?)<\/v>/s.exec(cell[3] ?? "")?.[1];
      const inline = /<is>(.*?)<\/is>/s.exec(cell[3] ?? "")?.[1];
      cells[cell[1]] = / t="s"/.test(cell[2])
        ? (strings[Number(value)] ?? "")
        : inline !== undefined
          ? xmlText(inline)
          : value !== undefined
            ? xmlText(value)
            : "";
    }
    return cells;
  });
  const [header, ...body] = rows;
  return body.map((cells) =>
    Object.fromEntries(Object.entries(header).map(([column, key]) => [key, cells[column] ?? ""])),
  );
}

const compactDate = (iso) => iso.replaceAll("-", "");
const clean = (value) => value.replace(/\s+/g, " ").trim();

/**
 * One line per cadastral code: `CODE;name,province;start,name,province;…` in date order, with consecutive
 * identical name/province periods merged, and `;-end` when the comune no longer exists.
 * Names change over time (Biscari became Acate): the right one depends on the birth date.
 */
export function encodeComuni(rows) {
  const byCode = new Map();
  for (const row of rows) {
    const code = clean(row.CODCATASTALE).toUpperCase();
    if (!/^[A-Z]\d{3}$/.test(code)) continue;
    const list = byCode.get(code) ?? [];
    list.push({
      start: row.DATAISTITUZIONE,
      end: row.DATACESSAZIONE,
      name: clean(row.DENOMINAZIONE_IT),
      province: clean(row.SIGLAPROVINCIA),
    });
    byCode.set(code, list);
  }
  return [...byCode.keys()]
    .sort()
    .map((code) => {
      const periods = byCode
        .get(code)
        .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
      const merged = [];
      for (const period of periods) {
        const last = merged.at(-1);
        if (last && last.name === period.name && last.province === period.province) {
          if (period.end > last.end) last.end = period.end;
        } else merged.push({ ...period });
      }
      const end = merged.reduce(
        (latest, period) => (period.end > latest ? period.end : latest),
        "",
      );
      return [
        code,
        // The first period has no start: it applies to any earlier date too.
        ...merged.map((p, i) => `${i ? `${compactDate(p.start)},` : ""}${p.name},${p.province}`),
        ...(end.startsWith("9999") ? [] : [`-${compactDate(end)}`]),
      ].join(";");
    })
    .join("\n");
}

/** `CODE,name` for every foreign state or territory with a cadastral (AT) code. */
export function encodeStati(rows) {
  const byCode = new Map();
  for (const row of rows) {
    const code = clean(row.CODAT ?? "").toUpperCase();
    if (!/^Z\d{3}$/.test(code)) continue;
    byCode.set(code, clean(row.DENOMINAZIONE));
  }
  return [...byCode.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, name]) => `${code},${name}`)
    .join("\n");
}

async function load(pathOrUrl) {
  if (!/^https:\/\//.test(pathOrUrl)) return readFile(pathOrUrl);
  const response = await fetch(pathOrUrl);
  if (!response.ok) throw new Error(`Download non riuscito: ${response.status} ${pathOrUrl}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function build(comuniPath = SOURCES.comuni, statiPath = SOURCES.stati) {
  const comuni = encodeComuni(parseCsv((await load(comuniPath)).toString("utf8")));
  const stati = encodeStati(parseXlsx(await load(statiPath)));
  if (comuni.split("\n").length < 9000 || stati.split("\n").length < 200)
    throw new Error("Tabella incompleta: controlla i file di origine.");
  return [
    "// Generato da scripts/build-codici-catastali.mjs: non modificare a mano.",
    "// Fonte: ANPR, Ministero dell'Interno (CC BY 4.0). Vedi docs/research/codice-fiscale.md.",
    `export const comuni = ${JSON.stringify(comuni)};`,
    `export const stati = ${JSON.stringify(stati)};`,
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [comuniPath, statiPath] = process.argv.slice(2);
  const output = fileURLToPath(new URL("../src/codici-catastali.data.ts", import.meta.url));
  await writeFile(output, await build(comuniPath, statiPath));
  console.log(`Scritto ${output}`);
}
