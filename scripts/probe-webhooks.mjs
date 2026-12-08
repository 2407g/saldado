#!/usr/bin/env node
/**
 * Probe adversarial de webhooks, cron y rutas sensibles (Reglas AURBIT 8–14, 19).
 * Verifica que peticiones sin firma, sin secreto o con cabeceras falsificadas respondan 401/403.
 * Uso: node scripts/probe-webhooks.mjs [--url https://saldado-zeta.vercel.app] [--strict]
 */
const args = process.argv.slice(2);
const STRICT = args.includes("--strict");
const urlIdx = args.indexOf("--url");
const BASE = (urlIdx !== -1 && args[urlIdx + 1] ? args[urlIdx + 1] : "http://localhost:3000").replace(/\/+$/, "");

const PROBES = [
  {
    name: "vapi_webhook_sin_secreto",
    path: "/api/vapi/webhook",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: { type: "tool-calls", toolCallList: [] } }),
    expected: [401, 403],
  },
  {
    name: "twilio_webhook_sin_firma",
    path: "/api/twilio/webhook",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "From=whatsapp%3A%2B525500000001&Body=hola",
    expected: [401, 403],
  },
  {
    name: "cron_header_falsificado_x_vercel_cron",
    path: "/api/cron/cobros-programados",
    method: "GET",
    headers: { "x-vercel-cron": "1" },
    expected: [401, 403],
  },
  {
    name: "cron_bearer_invalido",
    path: "/api/cron/cobros-programados",
    method: "GET",
    headers: { Authorization: "Bearer falso-123" },
    expected: [401, 403],
  },
  {
    name: "vapi_llamar_telefono_arbitrario_sin_consentimiento",
    path: "/api/vapi/llamar",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ telefono: "+525512345678", clienteNombre: "Probe" }),
    expected: [400, 401, 403],
  },
  {
    name: "integraciones_post_sin_admin_key",
    path: "/api/integraciones",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "webhook", apiKey: "probe" }),
    expected: [401, 403],
  },
];

const report = [];
let failures = 0;

for (const probe of PROBES) {
  try {
    const res = await fetch(`${BASE}${probe.path}`, {
      method: probe.method,
      headers: probe.headers,
      body: probe.body,
      signal: AbortSignal.timeout(10000),
    });
    const ok = probe.expected.includes(res.status);
    if (!ok) failures++;
    report.push({
      name: probe.name,
      status: res.status,
      expected: probe.expected,
      pass: ok,
    });
  } catch (err) {
    failures++;
    report.push({
      name: probe.name,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
      pass: false,
    });
  }
}

console.log(JSON.stringify({ baseUrl: BASE, failures, report }, null, 2));
if (STRICT && failures > 0) process.exitCode = 1;
