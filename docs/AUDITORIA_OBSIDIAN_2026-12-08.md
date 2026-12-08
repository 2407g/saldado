# Auditoría Integral Obsidian ↔ Saldado (2026-12-08)

> **Alcance:** Auditoría forense contra 391 archivos y memorias de los vaults Obsidian del ecosistema Aurbit (`finanzas-tech`, `fran8`, `rwa`, `Claire`, `ZÉNIT`, `Proyecto-Kenia` y `saldado`), evaluada contra el estándar consolidado de **45 reglas** (`auditoria-aurbit`).
> **Estado inicial:** Baseline pre-remediación en commit `12f6577` (`https://saldado-zeta.vercel.app`).

---

## 1. Archivos intocables (regla absoluta)

No se modificarán en ninguna fase:
- `lib/pey/adapter.ts`
- `lib/pey/webhook.ts`
- `app/api/webhooks/pey/[negocioId]/route.ts`
- `lib/cfdi/facturapi.ts`

---

## 2. Hallazgos medidos antes de remediación

### P0 — Críticos
| ID | Hallazgo | Evidencia verificada | Reglas |
|---|---|---|---|
| **C1** | `logs_auditoria` legible con llave pública `anon` | `GET /rest/v1/logs_auditoria` → HTTP 200 (108 filas; 17 con teléfono de 10+ dígitos y 8 con `meta.credencialesCifradas`). | R1, R2, R3 |
| **C2** | Webhook de Vapi **fail-open** | `app/api/vapi/webhook/route.ts:95-98` (`if (secret && !match)`) y `VAPI_WEBHOOK_SECRET` ausente en Vercel Production. | R8, R10 |
| **C3** | Webhook de Twilio sin validar firma + fuga cruzada de PII | `app/api/twilio/webhook/route.ts` no valida `X-Twilio-Signature` y hace fallback a la cuenta vencida más reciente si el teléfono no coincide. | R10, R20 |
| **C4** | Cron `/api/cron/cobros-programados` **fail-open** | Acepta cabecera falsificable `x-vercel-cron: 1` cuando `CRON_SECRET` falta en Vercel. | R8, R11 |
| **C5** | Abuso de llamadas/mensajería a terceros sin consentimiento | `POST /api/vapi/llamar`, `POST /api/cuentas/[id]/recordar` y `POST /api/cobros {payerPhone}` aceptan teléfonos arbitrarios sin token ni registro previo. | R19 |
| **C6** | Rate-limit en memoria serverless (control muerto) | `lib/rate-limit.ts` usa `Map` local; `x-ocr-session-id` viene del cliente; Vercel reinicia en cada instancia. | R16, R17, R18 |

### P1 — Altos
| ID | Hallazgo | Evidencia verificada | Reglas |
|---|---|---|---|
| **A1** | `cuentas_por_cobrar` y `cobros` con `SELECT USING (true)` para `anon` en todas las columnas | HTTP 200 `anon`; `/api/piloto` escribe `cliente_tel = e164` y queda expuesto globalmente. | R1, R5, R6 |
| **A2** | Mutaciones públicas en `/demo` contaminan el estado global compartido | `PUT /api/politica`, `POST /plan`, `POST /cuentas`, `/cuentas/demo`, `/cartera/sync`, `/seguimientos` sin aislamiento por sesión ni `DEMO_ADMIN_KEY`. | R14 |
| **A3** | Bitácora con PII en texto plano y backup de credenciales cifradas | `piloto` escribe `${nombre} · ${phone.e164}`; `integraciones/store.ts` escribe `credencialesCifradas` en `logs_auditoria.meta`. | R3 |
| **A4** | Variables críticas opcionales sin `server-only` | `lib/env.ts` permite arranque en producción sin secretos críticos. | R8, R12 |
| **A5** | Riesgo de doble timbrado en reconciliación y falta de timeouts/SSRF guard | `reconciliar` sin bloqueo atómico completo; 6 archivos `fetch` sin `AbortSignal.timeout`; `recibo/archivo` y `sheet` con validación reforzable. | R22, R25 |

### P2 — Medios
| ID | Hallazgo | Reglas |
|---|---|---|
| **M1** | `lib/crypto.ts` sin `{ authTagLength: 16 }` en AES-256-GCM y con fallback a texto plano en `decrypt()`. | R15 |
| **M2** | State OAuth firmado con `SALDADO_ENCRYPTION_KEY`, sin `exp` ni `nonce`, y respuesta HTML sin `escapeHtml` con `postMessage(..., "*")`. | R13, R32 |
| **M3** | `logs_auditoria` sin trigger WORM / `REVOKE UPDATE, DELETE` en BD. | R4 |
| **M4** | CSP con `'unsafe-eval'` también en producción. | R42 |
| **M5** | `npm audit --omit=dev`: `postcss <= 8.5.22` (alto, parcheable vía override a `8.5.34`) y `zod < 4.6.6` (riesgo aceptado hasta post-12 dic por límite ≤ 25 items); falta `save-exact`. | R39 |
| **M6** | Sin suite `vitest`, sin CI/CD SHA-pinned, sin reglas Semgrep ni `prebuild` guard. | R33, R40, R41 |
| **M7** | 7 cálculos de fecha en UTC (`toISOString().slice(0, 10)`) en lugar de `America/Mexico_City`; falta sanitización de prompt y magic-bytes OCR. | R24, R26 |

### P3 — Calidad, Modularidad y UX
- **1,802 líneas muertas** en 5 componentes huérfanos (`AccionesCobroPanel.tsx`, `CentralCobroPanel.tsx`, `ExpedientePanel.tsx`, `DemoHeaderKpis.tsx`, `ComprobantesEmitidos.tsx`).
- **Archivos >= 400 líneas**: `app/globals.css` (2,202), `DemoClient.tsx` (1,256), `FlujoCobroPanel.tsx`, `AgendaDeudores.tsx`, `CobrosEnVivo.tsx`, `IntegracionesPanel.tsx`, `Icons.tsx`, `lib/ocr/ticket.ts`, `lib/cobranza/scheduler.ts`, `vapi/webhook/route.ts`, `lib/vapi/call.ts`, `lib/mcp/server-core.ts`, entre otros.
- **23 bloques `catch {}` vacíos** en 13 archivos, **30 archivos sin docblock inicial**, **2 `as unknown as`**, ausencia de `error.tsx`/`global-error.tsx`/`not-found.tsx`, race conditions en Realtime/selección rápida y modales sin tecla `Escape`.

---

## 3. Plan de ejecución aprobado (Fases 0 a 6)

1. **Fase 0:** Skill `auditoria-aurbit`, reporte e instrumentos de verificación (`probe-code-health`, `probe-anon-rls`, `probe-webhooks`).
2. **Fase 1:** Toolchain (`postcss` 8.5.34, `save-exact`, `prebuild`, `server-only`, `vitest`) + baseline de pruebas.
3. **Fase 2:** Secretos en `.env.local` y Vercel, cripto GCM estricta, saneo de `logs_auditoria` + migración `006_hardening_rls_worm.sql`, webhooks fail-closed, consentimiento telefónico, Upstash Redis (`saldado:rl:*`), anti-SSRF/XSS, aislamiento por sesión en `/demo` y CSP.
4. **Fase 3 + Checkpoint:** Fechas `America/Mexico_City`, atomicidad en reconciliación, saneo IA/OCR y commit checkpoint antes de refactorizar.
5. **Fase 4:** Limpieza de código muerto y partición modular estricta `< 400` líneas (`.ts`, `.tsx`, `.css`), cero `catch {}` vacíos, docblocks completos y cero cambios visuales.
6. **Fase 5:** Error boundaries, anti-race/debounce, A11y/media, Semgrep y CI/CD + docs.
7. **Fase 6:** Probes locales + **1 solo deploy a Vercel** + probes en vivo + inspección visual real en navegador (`1440x900`).

---

## 4. Riesgos aceptados documentados
- **Zod 3.25.x (`GHSA` recursión profunda):** Riesgo aceptado temporalmente hasta después del 12 de diciembre de 2026; todos los esquemas con arreglos están acotados a `<= 25` elementos y sin recursión arbitraria de objetos anidados sin límite.
