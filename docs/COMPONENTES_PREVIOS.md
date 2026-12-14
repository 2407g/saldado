# Declaración de componentes previos

> Requisito del hackatón: declarar qué código existía **antes** y qué se construyó **durante** el evento (14 nov – 15 dic 2026). El repositorio de Saldado registra su primer commit el **7 dic 2026**; los componentes previos reutilizados se declaran abajo. Lo no declarado se presume nuevo; declarar en falso descalifica.

## Construido 100% DURANTE el hackatón (nuevo)

- **Integración pey / CoDi (producción real)**: `lib/pey/types.ts`, `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/cobros/recientes/route.ts`, `app/api/cobros/reconciliar/route.ts`.
- **Saldado AI (texto y nota de voz + Push con código de jurado)**: `app/ai/page.tsx`, `app/ai/_components/*`, `app/api/saldado-ai/route.ts`, `app/api/saldado-ai/jurado/route.ts`, `lib/saldado-ai/agente.ts`, `lib/saldado-ai/herramientas.ts`, `lib/saldado-ai/consultas.ts`, `lib/saldado-ai/orden.ts`, `lib/saldado-ai/voz.ts`, `lib/saldado-ai/jurado.ts`. Incluye activación persistente del jurado, creación de cuenta y Push desde nota de voz, consulta «¿ya pagó?» por referencia exacta y límites diarios.
- **Push CoDi por MCP para cualquier IA**: `lib/mcp/push-jurado.ts`, `lib/mcp/modo-publico.ts` y `lib/mcp/tools-catalog.ts`; el código de jurado viaja solo en el parámetro dedicado `codigoJurado`, con tope $100, 3 avisos/día por número y 20/día total, sin degradar en silencio a enlace/QR.
- **Canales finales sin SMS**: Push CoDi, enlace, QR, WhatsApp y voz IA; SMS retirado como canal de envío.
- **Landing editorial, marca propia y experiencia de pago**: `app/page.tsx`, `app/_components/*`, `app/error.tsx`, `app/demo/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`, `app/icon.svg`, `components/Icons.tsx`, `components/IconsExtra.tsx`, `public/hero-saldado.jpg`, `public/hero-saldado.png`, `app/demo/page.tsx`, `app/demo/DemoClient.tsx`, `app/demo/_components/*`, `app/demo/_hooks/*`, `app/pagar/[cobroId]/page.tsx`, `app/pagar/[cobroId]/PagarClient.tsx`, `app/terminos/page.tsx`, `app/privacidad/page.tsx`, `app/autorizar/[token]/page.tsx`, `app/globals.css`, `app/styles/01-tokens-base.css` .. `07-theme-overrides.css`.
- **Modelo de datos, RLS, parcialidades y utilidades**: `infra/migrations/001_saldado_core.sql`, `infra/migrations/002_auditoria_rls.sql`, `infra/migrations/003_pagos_parciales.sql`, `infra/migrations/004_politica_y_seguimientos.sql`, `infra/migrations/006_hardening_rls_worm.sql`, `infra/seed/seed.sql`, `lib/env.ts`, `lib/public-env.ts`, `lib/audit.ts`, `lib/negocios.ts`, `lib/phone-crypto.ts`, `lib/consent-token.ts`, `lib/dates-mx.ts`, `lib/realtime-broadcast.ts`.
- **Cartera, expediente, Piloto y comprobantes**: `app/api/cuentas/route.ts`, `app/api/cuentas/[id]/detalle/route.ts`, `app/api/cuentas/[id]/recibo/route.ts`, `app/api/cuentas/[id]/recibo/archivo/route.ts`, `app/api/cuentas/[id]/recordar/route.ts`, `app/api/cuentas/demo/route.ts`, `app/api/piloto/route.ts`.
- **Conectores CRM/ERP MX, Webhook HMAC y Servidor MCP remoto**: `lib/integraciones/push-estatus.ts`, `lib/cartera/normalizador.ts`, `lib/cartera/adaptadores/{hubspot,salesforce,alegra,bind}.ts`, `app/api/integraciones/route.ts`, `app/api/cartera/webhook/route.ts`, `lib/mcp/server-core.ts`, `lib/mcp/tools-catalog.ts`, `app/api/mcp/route.ts`.
- **Política editable, calendario, motor autónomo y mensajería**: `lib/cobranza/policy.ts`, `lib/cobranza/politica-store.ts`, `lib/cobranza/calendario.ts`, `lib/cobranza/seguimientos.ts`, `lib/cobranza/scheduler.ts`, `app/api/cobranza/route.ts`, `app/api/politica/route.ts`, `app/api/seguimientos/route.ts`, `app/api/cron/cobros-programados/route.ts`, `vercel.json`, `lib/vapi/phone.ts`, `lib/vapi/money-words.ts`, `lib/messaging/twilio.ts`, `app/api/twilio/webhook/route.ts`.

## Construido durante el hackatón adaptando componentes o patrones PREVIOS (declarados)

| Componente | Origen previo | Cómo se adapta en Saldado (en producción) |
|---|---|---|
| Timbrado CFDI 4.0 (Facturapi) | `aurbit-ads/app/api/facturacion/timbrar/route.ts` | Adaptado en `lib/cfdi/facturapi.ts` con default Público en General (`XAXX010101000`), uso `S01`/`G03`, forma de pago `03` y switch opcional de RFC receptor. El cobro CoDi va en producción real; Facturapi puede correr con llave de prueba para la demo. |
| Patrón de webhook idempotente + Standard Webhooks | `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts` | Patrón estructural adaptado a pey CoDi + acumulación de `pagado_centavos` + `GET /transaction/{id}` en `app/api/webhooks/pey/[negocioId]/route.ts`. |
| Lógica conversacional con estado | `aurbit-ads/lib/agents/text-agent.ts` | Patrón adaptado en `lib/cobranza/agent.ts` (Anthropic Claude tool calling + motor determinista en español mexicano). |
| Conector de cartera desde Google Sheet | `aurbit-ads/lib/engine/node-handlers.ts` | Patrón adaptado para CSV público con anti-SSRF en `lib/crm/sheet.ts` + `app/api/cartera/sync/route.ts`. |
| Recibo verificable (Merkle SHA-256 en TS puro) | `packages/aurbit-acg/gateway/ReasoningAuditEngine.ts` | Algoritmo adaptado en TypeScript puro (`node:crypto`) en `lib/audit/merkle.ts`. **Sin blockchain.** |
| Disparador de voz saliente (Vapi) | `aurbit-ads/app/api/vapi/*` | Adaptado con rate-limit estricto (`3/5 min`), montos hablados en palabras y tools en vivo (`generar_cobro_codi`, `verificar_estado_pago`, `agendar_seguimiento`) en `lib/vapi/call.ts`, `app/api/vapi/llamar/route.ts` y `app/api/vapi/webhook/route.ts`. |
| OAuth multi-tenant 1-clic (HubSpot / Salesforce) | `aurbit-ads/lib/oauth/{config,tokens}.ts`, `aurbit-ads/app/api/integrations/oauth/[provider]/*`, `032_oauth_connections.sql` | Adaptado a `lib/oauth/{config,tokens}.ts`, `app/api/integraciones/oauth/[provider]/{connect,callback}/route.ts` y `infra/migrations/005_integraciones.sql` con `SALDADO_ENCRYPTION_KEY`. |
| Catálogo de integraciones por negocio | `aurbit-ads/lib/integrations-catalog.ts` | Patrón adaptado en `lib/integraciones/{catalogo,store}.ts` (con CRM, Alegra/Bind, Webhook HMAC y MCP). |
| Servidor MCP stdio | `packages/aurbit-acg/packages/aurbit-mcp-server` | Estructura base adaptada en `packages/saldado-mcp` (6 herramientas conectadas al endpoint remoto `/api/mcp`). |
| Prellenado OCR asistido de tickets (Claude Vision) | `finanzas-tech/aurbit-ads/app/api/inventario/extract-factura/route.ts` + `finanzas-tech/Tlv-driver/aurbit-dispatch/src/app/api/fleet/ocr-ticket/route.ts` | Reciclado en `lib/ocr/ticket.ts` + `app/api/ocr/ticket/route.ts` para extraer nombre, monto MXN, fecha y referencia sin insertar en BD hasta confirmación humana en `AgendaDeudores.tsx`. |
| Cifrado y rate-limit | Patrones de seguridad propios de proyectos previos | Implementados en `lib/crypto.ts` y `lib/rate-limit.ts` para Saldado. |

## Explícitamente NO usado (para cumplir reglas del hackatón)

- `packages/aurbit-acg` escrow on-chain (`AurbitAutonomousEscrowV3.sol`, Base Sepolia, ERC-4337) → **cripto, prohibido**.
- `gateway/spei/SandboxSTPProvider.ts` y STP → **simulación, prohibida como cobro**.
- `aurbit-app` wallet / p2p / retiro-spei → **dispersión/cripto, prohibido**.
- Pagos salientes a proveedores, nómina o servicios: no habilitados; la API de pey se usa para cobrar.
- Rutas públicas actuales: `/`, `/demo`, `/ai`, `/pagar/[cobroId]`, `/autorizar/[token]`, `/terminos` y `/privacidad`.

## Uso de IA

Permitido sin restricción. Saldado fue desarrollado por Germán Arturo Torres Alvarado sin equipo humano, asistido con herramientas de IA.
