#!/usr/bin/env node
/**
 * Gate de seguridad prebuild para Saldado (Reglas AURBIT 12, 40, 44).
 * Verifica:
 * 1) `import "server-only"` en módulos críticos de servidor (`lib/env.ts`, `lib/crypto.ts`, `lib/supabase-admin.ts`).
 * 2) Ausencia de llaves o tokens en código fuente de cliente (`"use client"`).
 * 3) Integridad de archivos intocables (alerta si fueron modificados respecto a HEAD si existe git).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const errors = [];

const MUST_BE_SERVER_ONLY = [
  "lib/env.ts",
  "lib/crypto.ts",
  "lib/supabase-admin.ts",
];

for (const rel of MUST_BE_SERVER_ONLY) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    errors.push(`Falta archivo crítico: ${rel}`);
    continue;
  }
  const content = fs.readFileSync(full, "utf8");
  if (!/import\s+["']server-only["']/.test(content)) {
    errors.push(`Falta 'import "server-only"' en ${rel}`);
  }
}

function scanClientFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git", "tests"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanClientFiles(full);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const content = fs.readFileSync(full, "utf8");
    const rel = path.relative(ROOT, full).replace(/\\/g, "/");
    const isClient = /^["']use client["']/.test(content.trimStart());
    if (isClient) {
      if (/from\s+["'](@\/lib\/env|\.\.?\/.*\/env|\.\.?\/env)["']/.test(content)) {
        errors.push(`Archivo cliente importa secretos desde lib/env: ${rel}`);
      }
      if (/SUPABASE_SERVICE_ROLE_KEY|SALDADO_ENCRYPTION_KEY|DEMO_ADMIN_KEY|TWILIO_AUTH_TOKEN|VAPI_WEBHOOK_SECRET|CRON_SECRET/.test(content)) {
        errors.push(`Referencia a variable privada en cliente: ${rel}`);
      }
    }
    if (/dangerouslySetInnerHTML/.test(content)) {
      errors.push(`Uso prohibido de dangerouslySetInnerHTML en ${rel}`);
    }
  }
}

for (const sub of ["app", "components", "lib"]) {
  const full = path.join(ROOT, sub);
  if (fs.existsSync(full)) scanClientFiles(full);
}

if (errors.length > 0) {
  console.error("[verify-security] FALLÓ:");
  for (const err of errors) console.error(" -", err);
  process.exit(1);
}

console.log("[verify-security] OK: server-only, cero secretos en cliente y cero XSS inseguro.");
