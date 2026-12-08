#!/usr/bin/env node
/**
 * Probe de exposición RLS real con rol `anon` en Supabase (Reglas AURBIT 1–6).
 * Solo lectura: nunca imprime secretos ni PII; únicamente códigos HTTP, conteos y banderas booleanas.
 * Uso: node scripts/probe-anon-rls.mjs [--strict]
 */
import fs from "node:fs";
import path from "node:path";

const STRICT = process.argv.includes("--strict");

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anon) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY");
  process.exit(1);
}

const TABLES = [
  "logs_auditoria",
  "cuentas_por_cobrar",
  "cobros",
  "negocios",
  "planes_pago",
  "facturas",
  "eventos_webhook",
  "seguimientos_programados",
  "conexiones_integraciones",
];

const headers = {
  apikey: anon,
  Authorization: `Bearer ${anon}`,
  Accept: "application/json",
};

const results = [];
let failures = 0;

for (const table of TABLES) {
  const selectRes = await fetch(`${url}/rest/v1/${table}?select=*&limit=25`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  let rowCount = 0;
  let hasPhonePattern = false;
  let hasCredCipher = false;
  let hasSensitiveCols = false;
  if (selectRes.ok) {
    const rows = await selectRes.json().catch(() => []);
    if (Array.isArray(rows)) {
      rowCount = rows.length;
      const sampleKeys = rows[0] ? Object.keys(rows[0]) : [];
      hasSensitiveCols = ["cliente_tel", "cliente_email", "qr_payload"].some((c) => sampleKeys.includes(c));
      const serialized = JSON.stringify(rows);
      hasPhonePattern = /\+?52\d{10}|\b\d{10,12}\b/.test(serialized);
      hasCredCipher = /credencialesCifradas/.test(serialized);
    }
  }

  const patchRes = await fetch(`${url}/rest/v1/${table}?id=eq.00000000-0000-0000-0000-000000000000`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(8000),
  });

  if (table === "logs_auditoria" && selectRes.status === 200) failures++;
  if (hasPhonePattern || hasCredCipher || hasSensitiveCols) failures++;
  if (patchRes.status < 400) failures++;

  results.push({
    table,
    anonSelectStatus: selectRes.status,
    anonRowsReturned: rowCount,
    anonPatchStatus: patchRes.status,
    hasSensitiveCols,
    hasPhonePattern,
    hasCredCipher,
  });
}

console.log(JSON.stringify({ supabaseRef: new URL(url).host.split(".")[0], results, failures }, null, 2));
if (STRICT && failures > 0) process.exitCode = 1;
