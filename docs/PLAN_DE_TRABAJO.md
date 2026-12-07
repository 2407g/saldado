# Plan de trabajo — Saldado

> Dev solo. Registro 10 dic · Entrega 12 dic (23:59 CDMX).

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

- [x] **Voz IA** (`app/api/vapi/llamar/route.ts`): disparador controlado desde `/demo` con rate-limit estricto y modo seguro `dry_run` auditado (listo para live si se agregan credenciales `VAPI_*`).
- [x] **Recibo verificable** (`lib/audit/merkle.ts`): hash Merkle SHA-256 en TypeScript puro visible y verificable en el recibo `PAGADO ✓` (sin blockchain).
- [ ] **Grafo de Flow Studio** iluminándose al caer el webhook (remate visual opcional, no requerido para entrega).

## Visión (NO se codea, solo en el pitch)

- MCP-native (scaffold ya existe en `aurbit-acg/packages/aurbit-mcp-server`) — se menciona/enseña si un juez pregunta.

---

## Bloqueadores / pendientes administrativos

1. [x] **Alta productiva de pey**: resuelta vinculando `sk_live_...8s52` con la cuenta de prueba oficial de `docs.pey.mx` (CLABE `012180015826225713`, activación inmediata en producción).
2. [x] **Llaves cargadas en producción (Vercel + `.env.local`)**: `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `FACTURAPI_KEY`, Supabase y `SALDADO_ENCRYPTION_KEY`.
3. [ ] **Registrar el proyecto en `pey.build`** (antes del **10 dic 23:59 CDMX**).
4. [ ] **Grabar video demo ≤3 min y enviar entrega final** (antes del **12 dic 23:59 CDMX**). Ver [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
