# CLAUDE.md — Saldado

Guía para trabajar en este repo. Léela antes de codear.

## Qué es

**Saldado**: cobrador autónomo con IA para PyMEs. Cobro **CoDi** real vía API de pey → al confirmarse el webhook, marca pagado + timbra **CFDI** + cierra. Proyecto para Hackatón México 2026. Ver [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Convenciones (heredadas de aurbit-ads)

- **Next.js App Router** + **TypeScript strict**. Alias `@/*` → raíz del repo.
- Rutas API en `app/api/.../route.ts`. Lógica en `lib/`. SQL en `infra/migrations/`.
- **Comentarios en español**, densos, que expliquen el *por qué* (no el qué). Cada archivo abre con un docblock.
- Montos de dinero: enteros en centavos cuando se hashean/auditan; nunca floats en campos de auditoría.
- Validación de entrada con **zod** en cada route.
- Secretos (pey, Facturapi) **solo server-side**, cifrados; nunca al cliente.

## Reglas innegociables del hackatón (si se rompen → descalifica)

1. El cobro es un **Mensaje de Cobro CoDi real** vía API de pey en **producción**, reaccionando a su **webhook real**. Nada de `SandboxSTPProvider`/STP/simulaciones.
2. **Cero** concentración/dispersión de pagos de terceros, **cero** escrow, **cero** cripto/blockchain. Cobro directo negocio→cliente, cada negocio con su propia cuenta de pey.
3. Nombre sin "pey"/"CoDi". Declarar componentes reciclados en [`docs/COMPONENTES_PREVIOS.md`](docs/COMPONENTES_PREVIOS.md).

Detalle completo: [`docs/REGLAS_HACKATON.md`](docs/REGLAS_HACKATON.md).

## Prioridades

Trabaja **P0 antes que P1**. No agregues features fuera de [`docs/PLAN_DE_TRABAJO.md`](docs/PLAN_DE_TRABAJO.md). P0 debe funcionar en producción (pago real) antes de tocar voz, negociación o CRM.

## Integración pey

Endpoints, auth y firma del webhook: [`docs/API_PEY.md`](docs/API_PEY.md). Código en `lib/pey/`.

## UX para el jurado

Todo probable desde `/demo` (URL pública, sin login, <60s). El CFDI timbra con default **Público en General (XAXX010101000)** — nunca pedir RFC al juez para probar.

## Roadmap: Integraciones CRM/ERP + MCP

Plan completo ejecutado (Sprints 0–6): ver [`docs/PLAN_INTEGRACIONES_MCP.md`](docs/PLAN_INTEGRACIONES_MCP.md), [`docs/WEBHOOK_ZAPIER_MAKE.md`](docs/WEBHOOK_ZAPIER_MAKE.md) y [`docs/MCP.md`](docs/MCP.md). Incluye HubSpot, Salesforce, Alegra, Bind ERP, Webhook HMAC, sync bidireccional y Servidor MCP (HTTP `/api/mcp` + stdio `packages/saldado-mcp`).
