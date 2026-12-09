# Auditoría Aurbit — Saldado (2026-12-09)

Auditoría **solo-lectura** de las 45 reglas del estándar Aurbit contra `HEAD 03eb482`
(trabajo v1+v2 de Muse ya integrado). No se modificó código. Entrega: veredicto,
hallazgos priorizados y plan de remediación.

> **Regla de Oro:** nunca declarar cerrado sin verificación forense real. Este
> reporte se apoya en probes ejecutados (`probe-code-health`, `probe-anon-rls`,
> `probe-webhooks`), `tsc`, `vitest`, `git diff` y consultas directas a la BD.

---

## 1. Veredicto

**Saldado APRUEBA la auditoría con grado alto.** Las 6 causas raíz de los fallos
en vivo quedaron resueltas de raíz (no parchadas), el núcleo intocable (`lib/pey`,
`lib/cfdi`) se respetó, y la postura de seguridad (RLS, webhooks, cripto,
consentimiento) es sólida. Quedan **2 acciones de despliegue/BD** fuera del código
que bloquean que los arreglos surtan efecto en producción.

### Evidencia objetiva

| Chequeo | Resultado |
|---|---|
| `probe-code-health` (134 archivos) | 0 oversized · 0 sin docblock · 0 `any` · 0 `catch{}` · 0 fecha-UTC · 0 fetch sin guard · 0 HTML peligroso · 0 huérfanos |
| `tsc --noEmit` | **0 errores** |
| `vitest run` | **31/31 en 8 suites** |
| `probe-anon-rls` | **0 fallas** — toda tabla rechaza `anon` (401), sin PII |
| `probe-webhooks` (prod) | cron 401 ✅ · integraciones sin admin 403 ✅ · vapi 422 (ver H3) |
| R44 intocables | `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cfdi/facturapi.ts` **INTACTOS** |

---

## 2. Trabajo de Muse evaluado (36 archivos, +1357/-156)

| # | Fallo en vivo | Causa raíz | Arreglo | Regla | Estado |
|---|---|---|---|---|---|
| 2.1 | KPI "Recuperado" incoherente + reconciliar roto | insert con columnas inexistentes (`pey_event_id`/`tipo`) → fallaba en silencio | insert con esquema real (`transaction_id`/`tipo_evento`/`payload`/`recibido_el`) + KPI desde `recuperadoSnapshot` del servidor | R22, R30 | ✅ Código |
| 2.2 | Doble clic en QR → cobro duplicado | sin idempotencia a nivel BD | índice único parcial (`007`) + guard en cliente | R22, R35 | ⚠️ **007 sin aplicar** |
| 2.3 | PDF/XML abiertos adivinando UUID | descarga sin token | `issueArchivoToken` HMAC 60 min ligado a cuenta+cobro, en todas las rutas | R9, R13, R18 | ✅ Código |
| 2.4 | OCR "confirmaba" su propio error ($4,418 vs $4,398) | 2ª pasada anclada a la 1ª | 2ª pasada **ciega** + `lib/ocr/disputa.ts` capa confianza ≤50 en disputa | R21, R26 | ✅ Código |
| 2.5 | Verificador sin estado de pago | — | badge "PAGADO ✓" + enlace CEP Banxico | R23 | ✅ Código |
| 2.6 | WhatsApp fallaba en silencio (límite 5/día trial) | error no propagado a UI | acción `mensaje.fallido` + `mensajeErrorEnvioHumano()` | R20, R30 | ✅ Código |

**Webhook pey (corazón):** firma Standard Webhooks fail-closed (R8/R10), idempotencia
atómica vía `INSERT` en `eventos_webhook` (R22), confirmación independiente
`GET /transaction` (R23), reclamación atómica `.neq("estatus","pagado")` anti-doble-abono,
guard anti-doble-timbrado CFDI, y `broadcastDemoUpdate` en vivo. Pagos parciales
acumulados correctamente. **Excelente.**

**`lib/consent-token.ts`:** HMAC con `OAUTH_STATE_SECRET` segregado del AES (R13),
`timingSafeEqual` (R9), `exp` + `nonce` (R19), `import "server-only"` (R12). Impecable.

---

## 3. Hallazgos abiertos (priorizados)

### H1 · P0-OPERATIVO · Producción no tiene los arreglos de Muse
`GET https://saldado-zeta.vercel.app/api/version` responde **404**. Esa ruta la creó
Muse en `03eb482`; si prod estuviera al día devolvería JSON. **Conclusión: producción
corre un commit anterior a v1+v2.** Todo el trabajo está en GitHub `main` pero no
desplegado (el auto-deploy no surtió, o `saldado-zeta` es el proyecto CLI manual y no
el conectado a GitHub).
**Acción:** forzar deploy del `main` actual a `saldado-zeta` y confirmar
`/api/version` → JSON con el commit `03eb482`.

### H2 · P1-BD · Migración `007_idempotencia_cobros` sin aplicar
`list_migrations` en Supabase devuelve solo `001`, `002` y `add_pagado_centavos`.
El índice único parcial que impide cobros QR duplicados **no existe en la BD**. El
guard de cliente reduce el riesgo, pero la garantía real (BD) falta. Los 7 cobros
`cancelado` actuales son los duplicados de prueba, ya cancelados.
**Acción:** aplicar `infra/migrations/007_idempotencia_cobros.sql` en Supabase y
verificar el índice con `pg_indexes`.

### H3 · P2-VERIFICAR · Código de estado del gate de consentimiento Vapi
`probe-webhooks` esperaba 400/401/403 al pedir llamada a un teléfono arbitrario sin
consentimiento y recibió **422**. El endpoint **sí rechaza** (no coloca la llamada),
pero conviene confirmar que el gate es el consentimiento (R19) y no solo validación
de esquema zod, y alinear el status a 403 para que la intención quede explícita.

---

## 4. Plan de remediación

| Prioridad | Acción | Dónde | Bloquea |
|---|---|---|---|
| P0 | Desplegar `main` (`03eb482`) a producción; verificar `/api/version` | Vercel | Que los 6 arreglos lleguen al jurado |
| P1 | Aplicar migración `007` en Supabase + verificar índice | Supabase | Idempotencia QR real |
| P2 | Confirmar/alinear gate de consentimiento Vapi (422→403) | `app/api/vapi/llamar` | Claridad anti-acoso (R19) |

Ninguna acción requiere tocar los archivos intocables. H1 y H2 son de
despliegue/operación, no de código.

---

## 5. Reglas con cobertura destacada

RLS por fila + sin PII a `anon` (R1–R6) · fail-closed en webhooks (R8) · timingSafe
(R9) · firma Standard Webhooks (R10) · `server-only` + segregación de llaves (R12–R13)
· idempotencia y atomicidad financiera (R22) · confirmación independiente pey (R23)
· guardrails OCR/IA (R21, R26) · <400 líneas y Zero-Any (R27, R29) · intocables
respetados (R44).
