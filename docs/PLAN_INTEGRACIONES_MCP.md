# Plan de ejecución — Integraciones CRM/ERP + MCP (Saldado)

> Estado: **COMPLETADO E IMPLEMENTADO EN PRODUCCIÓN (Sprints 0–6)**
> Fecha: 8 dic 2026. Reciclaje declarado de `aurbit-ads` y `aurbit-mcp-server` en [`COMPONENTES_PREVIOS.md`](COMPONENTES_PREVIOS.md).

## Objetivo

Que Saldado ingiera cartera vencida desde CRM y ERP mexicanos (**HubSpot, Salesforce, Alegra, Bind ERP** y **Webhook Zapier/Make**), sincronice pagos de vuelta hacia el sistema origen y exponga su cobranza CoDi, Voz IA y CFDI 4.0 como **servidor MCP** (HTTP remoto `/api/mcp` y stdio local `@saldado/mcp-server`) con credenciales cifradas AES-256-GCM por negocio.

---

## Sprints completados

- [x] **Sprint 0 — Fundación de conectores**
  - Migración [`005_integraciones.sql`](../infra/migrations/005_integraciones.sql) (`conexiones_integraciones`, `external_id`, `fuente`, RLS y `GRANT`s), catálogo [`catalogo.ts`](../lib/integraciones/catalogo.ts), store cifrado dual [`store.ts`](../lib/integraciones/store.ts), normalizador/upsert común [`normalizador.ts`](../lib/cartera/normalizador.ts) y refactor orquestador [`/api/cartera/sync`](../app/api/cartera/sync/route.ts).
- [x] **Sprint 1 — CRM: HubSpot + Salesforce (OAuth 1-clic + token manual)**
  - [`lib/oauth/config.ts`](../lib/oauth/config.ts), [`lib/oauth/tokens.ts`](../lib/oauth/tokens.ts), [`oauth/[provider]/connect`](../app/api/integraciones/oauth/%5Bprovider%5D/connect/route.ts), [`oauth/[provider]/callback`](../app/api/integraciones/oauth/%5Bprovider%5D/callback/route.ts), [`adaptadores/hubspot.ts`](../lib/cartera/adaptadores/hubspot.ts) y [`adaptadores/salesforce.ts`](../lib/cartera/adaptadores/salesforce.ts).
- [x] **Sprint 2 — ERP México: Alegra + Bind ERP**
  - [`adaptadores/alegra.ts`](../lib/cartera/adaptadores/alegra.ts) (Basic auth `/api/v1/invoices?status=open` con RFC/contacto) y [`adaptadores/bind.ts`](../lib/cartera/adaptadores/bind.ts) (Bearer `/api/Invoices`).
- [x] **Sprint 3 — Webhook de ingesta genérico (Zapier / Make / n8n)**
  - [`/api/cartera/webhook`](../app/api/cartera/webhook/route.ts) con firma HMAC-SHA256 `timingSafeEqual` + guía [`WEBHOOK_ZAPIER_MAKE.md`](WEBHOOK_ZAPIER_MAKE.md).
- [x] **Sprint 4 — Sincronización bidireccional de estatus (sin tocar webhook pey)**
  - [`push-estatus.ts`](../lib/integraciones/push-estatus.ts) conectado al ciclo autónomo en [`scheduler.ts`](../lib/cobranza/scheduler.ts) para empujar pagos CoDi/CFDI de regreso a HubSpot, Salesforce, Alegra y Bind.
- [x] **Sprint 5 — Servidor MCP de Saldado (HTTP Remoto + Stdio + UI `/demo`)**
  - [`lib/mcp/server-core.ts`](../lib/mcp/server-core.ts), [`/api/mcp`](../app/api/mcp/route.ts) (JSON-RPC 2.0 Bearer auth), paquete stdio [`packages/saldado-mcp`](../packages/saldado-mcp/package.json), guía [`MCP.md`](MCP.md) y UI [`IntegracionesPanel.tsx`](../app/demo/_components/IntegracionesPanel.tsx).
- [x] **Sprint 6 — Pulido, seguridad, docs y verificación en vivo**
  - Rate-limits, cifrado AES-256-GCM en servidor, cero llaves expuestas al cliente, declaración de reciclaje en [`COMPONENTES_PREVIOS.md`](COMPONENTES_PREVIOS.md) y actualización de [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
