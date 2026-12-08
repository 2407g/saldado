/**
 * Conector de cartera desde Google Sheet / CSV público.
 *
 * Normaliza ligas de Google Sheets (`/edit` → `/export?format=csv`), bloquea
 * hosts internos para evitar SSRF y parsea CSV con soporte RFC-4180 a centavos enteros.
 */

export interface ParsedCuentaRow {
  clienteNombre: string;
  concepto: string;
  montoCentavos: number;
  clienteTel: string | null;
  venceEl: string | null;
}

export const DEMO_SHEET_CSV = [
  "cliente,concepto,monto_mxn,telefono,vence_el",
  '"Ana Torres","Revisión técnica",4.00,+525500000014,2026-10-25',
  '"Carlos Ruiz","Mantenimiento preventivo",6.00,+525500000013,2026-10-30',
  '"Juan Pérez","Diagnóstico rápido",12.00,+525500000012,2026-10-22',
  '"María López","Servicio express",10.00,+525500000011,2026-10-18',
].join("\n");

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i;

/** Valida URL pública HTTPS y convierte ligas de Google Sheets a export CSV. */
export function normalizeGoogleSheetUrl(rawUrl: string): string {
  const url = new URL(rawUrl.trim());
  if (url.protocol !== "https:") {
    throw new Error("Solo se permiten URLs HTTPS públicas.");
  }
  if (PRIVATE_HOST_RE.test(url.hostname) || url.hostname.endsWith(".local")) {
    throw new Error("Host no permitido.");
  }

  if (url.hostname === "docs.google.com" && url.pathname.includes("/spreadsheets/d/")) {
    const match = url.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!match) throw new Error("URL de Google Sheets inválida.");
    const gidMatch = url.hash.match(/gid=(\d+)/) ?? url.search.match(/gid=(\d+)/);
    const gid = gidMatch ? `&gid=${gidMatch[1]}` : "";
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv${gid}`;
  }

  return url.toString();
}

function splitCsvLines(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const clean = csv.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function normHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]/g, "_");
}

function findColumn(headers: string[], candidates: string[]): number {
  return headers.findIndex((h) => candidates.includes(h));
}

function parseMontoCentavos(raw: string): number {
  const clean = raw.replace(/[$,\sMXNmxn]/g, "");
  const num = Number(clean);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

/** Parsea hasta 20 registros válidos desde un texto CSV de cartera vencida. */
export function parseCarteraCsv(csv: string): ParsedCuentaRow[] {
  const table = splitCsvLines(csv);
  if (table.length < 2) return [];

  const headers = table[0].map(normHeader);
  const idxCliente = findColumn(headers, ["cliente", "cliente_nombre", "nombre", "razon_social"]);
  const idxConcepto = findColumn(headers, ["concepto", "servicio", "descripcion", "detalle"]);
  const idxMonto = findColumn(headers, ["monto", "monto_mxn", "importe", "saldo", "total"]);
  const idxTel = findColumn(headers, ["telefono", "tel", "cliente_tel", "whatsapp", "celular"]);
  const idxVence = findColumn(headers, ["vence", "vence_el", "fecha", "vencimiento"]);

  if (idxCliente === -1 || idxConcepto === -1 || idxMonto === -1) {
    throw new Error("El CSV debe incluir columnas: cliente, concepto y monto.");
  }

  const parsed: ParsedCuentaRow[] = [];
  for (let i = 1; i < table.length && parsed.length < 20; i++) {
    const r = table[i];
    const clienteNombre = (r[idxCliente] ?? "").trim();
    const concepto = (r[idxConcepto] ?? "").trim();
    const montoCentavos = parseMontoCentavos(r[idxMonto] ?? "");
    if (!clienteNombre || !concepto || montoCentavos <= 0) continue;

    const rawTel = idxTel >= 0 ? (r[idxTel] ?? "").trim() : "";
    const rawVence = idxVence >= 0 ? (r[idxVence] ?? "").trim() : "";
    const venceEl = /^\d{4}-\d{2}-\d{2}$/.test(rawVence) ? rawVence : null;

    parsed.push({
      clienteNombre: clienteNombre.slice(0, 120),
      concepto: concepto.slice(0, 120),
      montoCentavos,
      clienteTel: rawTel ? rawTel.slice(0, 20) : null,
      venceEl,
    });
  }

  return parsed;
}
