#!/usr/bin/env node
/**
 * Probe de salud estática del código para Saldado (Reglas AURBIT 27–31).
 * Solo lectura: inspecciona tamaño de archivos, docblocks, tipos inseguros,
 * bloques catch vacíos, fechas UTC, fetches sin timeout y componentes huérfanos.
 * Uso: node scripts/probe-code-health.mjs [--strict]
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const STRICT = process.argv.includes("--strict");
const IGNORE_DIRS = new Set(["node_modules", ".next", ".git", "dist", "build", ".vercel", "coverage"]);
const CODE_EXTS = new Set([".ts", ".tsx", ".css"]);
const UNTOUCHABLES = new Set([
  "lib/pey/adapter.ts",
  "lib/pey/webhook.ts",
  "app/api/webhooks/pey/[negocioId]/route.ts",
  "lib/cfdi/facturapi.ts",
]);

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (CODE_EXTS.has(path.extname(entry.name))) acc.push(full);
  }
  return acc;
}

const files = walk(ROOT).filter((f) => {
  const rel = path.relative(ROOT, f).replace(/\\/g, "/");
  return rel.startsWith("app/") || rel.startsWith("lib/") || rel.startsWith("components/");
});

const allTextByFile = new Map();
for (const f of files) {
  allTextByFile.set(path.relative(ROOT, f).replace(/\\/g, "/"), fs.readFileSync(f, "utf8"));
}

const oversized = [];
const missingDocblock = [];
const unsafeTypes = [];
const emptyCatches = [];
const utcDateSlices = [];
const unguardedFetches = [];
const dangerousHtml = [];

for (const [rel, text] of allTextByFile.entries()) {
  const lines = text.split(/\r?\n/);
  if (lines.length >= 400) oversized.push({ rel, lines: lines.length });

  const isTs = rel.endsWith(".ts") || rel.endsWith(".tsx");
  if (isTs && !UNTOUCHABLES.has(rel)) {
    const trimmed = text.replace(/^(["']use (client|server)["'];?\s*\r?\n)+/m, "").trimStart();
    if (!trimmed.startsWith("/**")) missingDocblock.push(rel);
  }

  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (!UNTOUCHABLES.has(rel) && /:\s*any\b|\bas\s+any\b|@ts-ignore|@ts-expect-error|\bas\s+unknown\s+as\b/.test(line)) {
      unsafeTypes.push(`${rel}:${ln}`);
    }
    if (/dangerouslySetInnerHTML/.test(line)) dangerousHtml.push(`${rel}:${ln}`);
    if (!UNTOUCHABLES.has(rel) && /\.toISOString\(\)\.slice\(0,\s*10\)/.test(line)) utcDateSlices.push(`${rel}:${ln}`);
  });

  const catchMatches = text.match(/catch\s*(\([^)]*\))?\s*\{\s*\}/g);
  if (catchMatches) emptyCatches.push({ rel, count: catchMatches.length });

  if ((rel.startsWith("app/api/") || rel.startsWith("lib/")) && isTs && !UNTOUCHABLES.has(rel)) {
    const fetchRe = /\bfetch\s*\(/g;
    let m;
    while ((m = fetchRe.exec(text)) !== null) {
      const windowSlice = text.slice(m.index, m.index + 900);
      if (!/AbortSignal\.timeout|signal\s*:/.test(windowSlice)) {
        const lineNo = text.slice(0, m.index).split(/\r?\n/).length;
        unguardedFetches.push(`${rel}:${lineNo}`);
      }
    }
  }
}

// Detectar componentes potencialmente huérfanos en app/demo/_components
const orphans = [];
const demoCompPrefix = "app/demo/_components/";
const corpus = [...allTextByFile.entries()]
  .filter(([rel]) => !rel.startsWith(demoCompPrefix))
  .map(([, txt]) => txt)
  .join("\n");
for (const [rel] of allTextByFile.entries()) {
  if (!rel.startsWith(demoCompPrefix) || !rel.endsWith(".tsx")) continue;
  const base = path.basename(rel, ".tsx");
  const selfRefs = new RegExp(`_components/${base}\\b|from\\s+["']\\./${base}["']`).test(
    [...allTextByFile.entries()]
      .filter(([r]) => r !== rel)
      .map(([, t]) => t)
      .join("\n")
  );
  if (!selfRefs && !new RegExp(`\\b${base}\\b`).test(corpus)) orphans.push(rel);
}

const report = {
  totalFilesScanned: files.length,
  oversizedCount: oversized.length,
  oversized,
  missingDocblockCount: missingDocblock.length,
  missingDocblock,
  unsafeTypes,
  emptyCatches,
  utcDateSlices,
  unguardedFetches,
  dangerousHtml,
  orphans,
};

console.log(JSON.stringify(report, null, 2));

const hasIssues =
  oversized.length > 0 ||
  missingDocblock.length > 0 ||
  unsafeTypes.length > 0 ||
  emptyCatches.length > 0 ||
  utcDateSlices.length > 0 ||
  unguardedFetches.length > 0 ||
  dangerousHtml.length > 0 ||
  orphans.length > 0;

if (STRICT && hasIssues) {
  process.exitCode = 1;
}
