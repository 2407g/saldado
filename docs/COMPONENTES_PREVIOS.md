# Declaración de componentes previos

> Requisito del hackatón: declarar qué código existía **antes** y qué se construyó **durante** el evento (14 nov – 12 dic 2026). Lo no declarado se presume nuevo; declarar en falso descalifica.

## Construido 100% DURANTE el hackatón (nuevo)

- **Integración pey / CoDi (producción real)**: `lib/pey/types.ts`, `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/webhooks/pey/[negocioId]/route.ts`.
- **UI pública y experiencia de pago**: `app/demo/page.tsx`, `app/demo/DemoClient.tsx`, `app/pagar/[cobroId]/page.tsx`, `app/pagar/[cobroId]/PagarClient.tsx`, `app/globals.css`.
- **Modelo de datos, RLS y auditoría**: `infra/migrations/001_saldado_core.sql`, `infra/migrations/002_auditoria_rls.sql`, `infra/seed/seed.sql`, `lib/audit.ts`, `lib/negocios.ts`, `lib/crypto.ts`, `lib/rate-limit.ts`.
- **Comprobante público y proxy CFDI**: `app/api/cuentas/[id]/recibo/route.ts`, `app/api/cuentas/[id]/recibo/archivo/route.ts`, `app/api/cuentas/demo/route.ts`.
- **Cerebro de Cobranza (política de parcialidades + Claude tool calling)**: `lib/cobranza/policy.ts`, `lib/cobranza/agent.ts`, `app/api/cobranza/route.ts`.
- **Sync de cartera CSV / Google Sheet**: `lib/crm/sheet.ts`, `app/api/cartera/sync/route.ts`.
- **Voz IA en vivo (Vapi tool calling) y Mensajería Twilio**: `lib/vapi/phone.ts`, `app/api/vapi/webhook/route.ts`, `lib/messaging/twilio.ts`, `app/api/twilio/webhook/route.ts`.

## Componentes PREVIOS reciclados / patrones adaptados (declarados)

| Componente | Origen previo | Cómo se adapta en Saldado (en producción) |
|---|---|---|
| Timbrado CFDI 4.0 (Facturapi) | `aurbit-ads/app/api/facturacion/timbrar/route.ts` | Adaptado en `lib/cfdi/facturapi.ts` con default Público en General (`XAXX010101000`) y switch opcional de RFC receptor. |
| Patrón de webhook idempotente + Standard Webhooks | `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts` | Patrón estructural adaptado a pey CoDi + `GET /transaction/{id}` en `app/api/webhooks/pey/[negocioId]/route.ts`. |
| Lógica conversacional con estado | `aurbit-ads/lib/agents/text-agent.ts` | Patrón adaptado en `lib/cobranza/agent.ts` (opcional Anthropic + motor determinista en español). |
| Conector de cartera desde Google Sheet | `aurbit-ads/lib/engine/node-handlers.ts` | Patrón adaptado para CSV público en `lib/crm/sheet.ts` + `app/api/cartera/sync/route.ts`. |
| Recibo verificable (Merkle SHA-256 en TS puro) | `packages/aurbit-acg/gateway/ReasoningAuditEngine.ts` | Algoritmo adaptado en TypeScript puro (`node:crypto`) en `lib/audit/merkle.ts`. **Sin blockchain.** |
| Disparador de voz saliente (Vapi) | `aurbit-ads/app/api/vapi/*` | Adaptado con rate-limit estricto (`3/5 min`) y tool calling en vivo en `app/api/vapi/llamar/route.ts` + `app/api/vapi/webhook/route.ts`. |

## Explícitamente NO usado (para cumplir reglas del hackatón)

- `packages/aurbit-acg` escrow on-chain (`AurbitAutonomousEscrowV3.sol`, Base Sepolia, ERC-4337) → **cripto, prohibido**.
- `gateway/spei/SandboxSTPProvider.ts` y STP → **simulación, prohibida como cobro**.
- `aurbit-app` wallet / p2p / retiro-spei → **dispersión/cripto, prohibido**.
- No existen rutas fuera del build actual (`app/dashboard` fue descartado y todo vive en `/demo` y `/pagar/[cobroId]`).

## Uso de IA

Permitido sin restricción. El desarrollo se asistió con herramientas de IA.
