# Declaración de componentes previos

> Requisito del hackatón: declarar qué código existía **antes** y qué se construyó **durante** el evento (14 nov – 12 dic 2026). Lo no declarado se presume nuevo; declarar en falso descalifica.

## Construido 100% DURANTE el hackatón (nuevo)

- **Integración pey / CoDi (producción real)**: `lib/pey/types.ts`, `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/webhooks/pey/[negocioId]/route.ts`.
- **Landing editorial, marca propia y experiencia de pago**: `app/page.tsx`, `app/_components/HeroVideo.tsx`, `app/error.tsx`, `app/demo/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`, `app/icon.svg`, `components/Icons.tsx`, `components/IconsExtra.tsx`, `public/hero-saldado.jpg`, `public/hero-saldado.png`, `app/demo/page.tsx`, `app/demo/DemoClient.tsx`, `app/pagar/[cobroId]/page.tsx`, `app/pagar/[cobroId]/PagarClient.tsx`, `app/globals.css`, `app/styles/01-tokens-base.css` .. `07-theme-overrides.css`.
- **Modelo de datos, RLS, parcialidades y utilidades**: `infra/migrations/001_saldado_core.sql`, `infra/migrations/002_auditoria_rls.sql`, `infra/migrations/003_pagos_parciales.sql`, `infra/migrations/004_politica_y_seguimientos.sql`, `infra/migrations/006_hardening_rls_worm.sql`, `infra/seed/seed.sql`, `lib/env.ts`, `lib/public-env.ts`, `lib/audit.ts`, `lib/negocios.ts`, `lib/crypto.ts`, `lib/phone-crypto.ts`, `lib/consent-token.ts`, `lib/dates-mx.ts`, `lib/realtime-broadcast.ts`, `lib/rate-limit.ts`.
- **Cartera, expediente, Piloto, reconciliación y comprobantes**: `app/api/cuentas/route.ts`, `app/api/cuentas/[id]/detalle/route.ts`, `app/api/cuentas/[id]/recibo/route.ts`, `app/api/cuentas/[id]/recibo/archivo/route.ts`, `app/api/cuentas/[id]/recordar/route.ts`, `app/api/cuentas/demo/route.ts`, `app/api/piloto/route.ts`, `app/api/cobros/recientes/route.ts`, `app/api/cobros/reconciliar/route.ts`, `app/_components/CobrosEnVivo.tsx`, `app/_components/CobroProofModal.tsx`, `app/_components/CobrosPilotoCard.tsx`.
- **Conectores CRM/ERP MX, Webhook HMAC y Servidor MCP**: `infra/migrations/005_integraciones.sql`, `lib/integraciones/catalogo.ts`, `lib/integraciones/store.ts`, `lib/integraciones/push-estatus.ts`, `lib/cartera/normalizador.ts`, `lib/cartera/adaptadores/{hubspot,salesforce,alegra,bind}.ts`, `app/api/integraciones/route.ts`, `app/api/cartera/webhook/route.ts`, `lib/mcp/server-core.ts`, `lib/mcp/tools-catalog.ts`, `app/api/mcp/route.ts`, `app/demo/_components/*`, `app/demo/_hooks/*`.
- **Cerebro de Cobranza, calendario, política editable y motor autónomo**: `lib/cobranza/policy.ts`, `lib/cobranza/politica-store.ts`, `lib/cobranza/calendario.ts`, `lib/cobranza/agent.ts`, `lib/cobranza/seguimientos.ts`, `lib/cobranza/scheduler.ts`, `app/api/cobranza/route.ts`, `app/api/politica/route.ts`, `app/api/seguimientos/route.ts`, `app/api/cron/cobros-programados/route.ts`, `vercel.json`.
- **Sync de cartera CSV / Google Sheet**: `lib/crm/sheet.ts`, `app/api/cartera/sync/route.ts`.
- **Voz IA en vivo (Vapi) y Mensajería Twilio**: `lib/vapi/phone.ts`, `lib/vapi/money-words.ts`, `lib/vapi/call.ts`, `app/api/vapi/llamar/route.ts`, `app/api/vapi/webhook/route.ts`, `lib/messaging/twilio.ts`, `app/api/twilio/webhook/route.ts`.

## Componentes PREVIOS reciclados / patrones adaptados (declarados)

| Componente | Origen previo | Cómo se adapta en Saldado (en producción) |
|---|---|---|
| Timbrado CFDI 4.0 (Facturapi) | `aurbit-ads/app/api/facturacion/timbrar/route.ts` | Adaptado en `lib/cfdi/facturapi.ts` con default Público en General (`XAXX010101000`) y switch opcional de RFC receptor. |
| Patrón de webhook idempotente + Standard Webhooks | `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts` | Patrón estructural adaptado a pey CoDi + acumulación de `pagado_centavos` + `GET /transaction/{id}` en `app/api/webhooks/pey/[negocioId]/route.ts`. |
| Lógica conversacional con estado | `aurbit-ads/lib/agents/text-agent.ts` | Patrón adaptado en `lib/cobranza/agent.ts` (Anthropic Claude tool calling + motor determinista en español mexicano). |
| Conector de cartera desde Google Sheet | `aurbit-ads/lib/engine/node-handlers.ts` | Patrón adaptado para CSV público con anti-SSRF en `lib/crm/sheet.ts` + `app/api/cartera/sync/route.ts`. |
| Recibo verificable (Merkle SHA-256 en TS puro) | `packages/aurbit-acg/gateway/ReasoningAuditEngine.ts` | Algoritmo adaptado en TypeScript puro (`node:crypto`) en `lib/audit/merkle.ts`. **Sin blockchain.** |
| Disparador de voz saliente (Vapi) | `aurbit-ads/app/api/vapi/*` | Adaptado con rate-limit estricto (`3/5 min`), montos hablados en palabras y tools en vivo (`generar_cobro_codi`, `verificar_estado_pago`, `agendar_seguimiento`) en `lib/vapi/call.ts`, `app/api/vapi/llamar/route.ts` y `app/api/vapi/webhook/route.ts`. |
| OAuth multi-tenant 1-clic (HubSpot / Salesforce) | `aurbit-ads/lib/oauth/{config,tokens}.ts`, `aurbit-ads/app/api/integrations/oauth/[provider]/*`, `032_oauth_connections.sql` | Adaptado a `lib/oauth/{config,tokens}.ts`, `app/api/integraciones/oauth/[provider]/{connect,callback}/route.ts` y `005_integraciones.sql` con `SALDADO_ENCRYPTION_KEY`. |
| Catálogo de integraciones por negocio | `aurbit-ads/lib/integrations-catalog.ts` | Patrón adaptado en `lib/integraciones/{catalogo,store}.ts` (con CRM, Alegra/Bind, Webhook HMAC y MCP). |
| Servidor MCP stdio | `packages/aurbit-acg/packages/aurbit-mcp-server` | Estructura base adaptada en `packages/saldado-mcp` (6 herramientas conectadas al endpoint remoto `/api/mcp`). |
| Prellenado OCR asistido de tickets (Claude Vision) | `finanzas-tech/aurbit-ads/app/api/inventario/extract-factura/route.ts` + `finanzas-tech/Tlv-driver/aurbit-dispatch/src/app/api/fleet/ocr-ticket/route.ts` | Reciclado en `lib/ocr/ticket.ts` + `app/api/ocr/ticket/route.ts` para extraer nombre, monto MXN, fecha y referencia sin insertar en BD hasta confirmación humana en `AgendaDeudores.tsx`. |

## Explícitamente NO usado (para cumplir reglas del hackatón)

- `packages/aurbit-acg` escrow on-chain (`AurbitAutonomousEscrowV3.sol`, Base Sepolia, ERC-4337) → **cripto, prohibido**.
- `gateway/spei/SandboxSTPProvider.ts` y STP → **simulación, prohibida como cobro**.
- `aurbit-app` wallet / p2p / retiro-spei → **dispersión/cripto, prohibido**.
- No existen rutas fuera del build actual (todo vive en `/`, `/demo` y `/pagar/[cobroId]`).

## Uso de IA

Permitido sin restricción. El desarrollo se asistió con herramientas de IA.
