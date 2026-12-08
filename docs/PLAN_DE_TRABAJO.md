# Plan de trabajo — Saldado

> Dev solo. Registro y entrega 15 dic (23:59 CDMX) · Resultados 19 dic.

## Regla de oro

**P0 debe funcionar en producción antes de tocar P1.** Cada feature extra le roba tiempo a que el cobro CoDi funcione — y eso es lo único que descalifica si falla. No se agregan features fuera de esta lista.

---

## P0 — Entregable blindado (esto NO puede fallar)

El mínimo que **califica y ya es ganador**:

- [x] `infra/migrations/001_saldado_core.sql` (y `002_auditoria_rls.sql`) aplicado en Supabase.
- [x] Seed de cuentas vencidas demo (`infra/seed/seed.sql`) + botón multi-jurado `POST /api/cuentas/demo`.
- [x] `lib/pey/adapter.ts` → `createQrCharge` / `createPushCharge` contra `api.pey.mx` (producción).
- [x] `app/api/cobros/route.ts` → crea el cobro (QR / Push / Enlace `/pagar/[cobroId]`) y guarda `pey_charge_id` + `num_ref`.
- [x] `app/api/webhooks/pey/[negocioId]/route.ts` → verifica firma (Standard Webhooks) + idempotencia + confirma `GET /transaction` + marca `pagada`.
- [x] `lib/cfdi/` → timbra CFDI 4.0 (default **XAXX010101000**, switch opcional RFC + proxy PDF/XML).
- [x] `app/demo` → split-screen: izq. tablero cartera; der. QR/Push/Enlace CoDi. Al pagar → salta a `PAGADO` en vivo (Supabase Realtime) + aparece el CFDI y recibo verificable.
- [x] Prueba con **pago real de $1.00 MXN** en producción (BanCoppel → webhook `codi.qr.payment_received` → CFDI `B8794BF1-D595-407D-9422-0B48AA9618DE`).

**Criterio de "P0 listo":** ✅ Cumplido y verificado en `https://saldado-zeta.vercel.app/demo`.

---

## P1 — Diferenciadores (suben al 1er lugar)

- [x] **Cerebro de Cobranza** (`lib/cobranza/`, `app/api/cobranza/route.ts`): interpreta mensajes, negocia parcialidades/pronto pago dentro de política, guarda en `planes_pago` y genera el cobro CoDi real por el monto acordado desde `/demo`. *(Canal WhatsApp externo opcional fuera de scope web.)*
- [x] **Lectura de cartera desde fuente real** (`lib/crm/sheet.ts`, `app/api/cartera/sync/route.ts`): importación CSV desde Google Sheet público o Sheet demo con deduplicación.

---

## P2 — Remate (solo si P0+P1 sólidos)

- [x] **Voz IA en vivo** (`app/api/vapi/llamar/route.ts`, `app/api/vapi/webhook/route.ts`): llamada en español mexicano con rate-limit estricto (`3 req / 5 min`), tool calling en tiempo real (`generar_cobro_codi` + `verificar_estado_pago`), montos en palabras y confirmación de abono + próximas fechas antes de colgar.
- [x] **Recibo verificable** (`lib/audit/merkle.ts`): hash Merkle SHA-256 en TypeScript puro visible y verificable en el recibo `PAGADO ✓` (sin blockchain).
- [ ] **Grafo de Flow Studio** iluminándose al caer el webhook (remate visual opcional, no requerido para entrega).

## Visión (NO se codea, solo en el pitch)

- MCP-native (scaffold ya existe en `aurbit-acg/packages/aurbit-mcp-server`) — se menciona/enseña si un juez pregunta.

---

## Automatización total y política configurable (completado)

- [x] **Panel configurable de Política de Cobranza en `/demo`**: editable desde el tablero (máximo de parcialidades 1–12, primer pago mínimo 10–100%, descuento máximo pronto pago 0–25%, frecuencia semanal/quincenal/mensual y autoescalamiento a voz), persistido vía [`politica-store.ts`](../lib/cobranza/politica-store.ts) y `GET`/`PUT /api/politica`, consumido en vivo por Vapi, Twilio, Claude y el calendario.
- [x] **Reagendamiento automático de llamadas / promesas futuras ("llámame en 15 días")**: tool `agendar_seguimiento` en Vapi + detección en Claude y fallback determinista + [`seguimientos.ts`](../lib/cobranza/seguimientos.ts) + `GET`/`POST`/`PATCH /api/seguimientos` + migración [`004_politica_y_seguimientos.sql`](../infra/migrations/004_politica_y_seguimientos.sql).
- [x] **Ejecución autónoma de cuotas pendientes futuras (cuotas 2..N) sin supervisión humana**: motor [`scheduler.ts`](../lib/cobranza/scheduler.ts) + `GET`/`POST /api/cron/cobros-programados` + [`vercel.json`](../vercel.json) (`0 15 * * *` = 09:00 CDMX diario) para emitir el cobro CoDi exacto, enviar WhatsApp/SMS y escalar a Vapi automáticamente.

---

## Bloqueadores / pendientes administrativos

1. [x] **Alta productiva de pey**: resuelta vinculando `sk_live_...8s52` con la cuenta de prueba oficial de `docs.pey.mx` (CLABE `012180015826225713`, activación inmediata en producción).
2. [x] **Llaves cargadas en producción (Vercel + `.env.local`)**: `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `FACTURAPI_KEY`, Supabase y `SALDADO_ENCRYPTION_KEY`.
3. [ ] **Registrar el proyecto en `pey.build`** (antes del **15 dic 23:59 CDMX**).
4. [ ] **Grabar video demo ≤3 min y enviar entrega final** (antes del **15 dic 23:59 CDMX**). Ver [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
