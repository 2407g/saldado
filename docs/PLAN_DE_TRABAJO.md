# Plan de trabajo — Saldado

> Dev solo. Registro 10 dic · Entrega 12 dic (23:59 CDMX).

## Regla de oro

**P0 debe funcionar en producción antes de tocar P1.** Cada feature extra le roba tiempo a que el cobro CoDi funcione — y eso es lo único que descalifica si falla. No se agregan features fuera de esta lista.

---

## P0 — Entregable blindado (esto NO puede fallar)

El mínimo que **califica y ya es ganador**:

- [ ] `infra/migrations/001_saldado_core.sql` aplicado en Supabase.
- [ ] Seed de una cuenta vencida demo (`infra/seed/`).
- [ ] `lib/pey/adapter.ts` → `createQrCharge` contra `POST /codi/qr` (producción).
- [ ] `app/api/cobros/route.ts` → crea el cobro y guarda `pey_transaction_id` + `numRef`→cuenta.
- [ ] `app/api/webhooks/pey/[negocioId]/route.ts` → verifica firma (Standard Webhooks) + idempotencia + marca `pagada`.
- [ ] `lib/cfdi/` → timbra CFDI 4.0 (default **XAXX010101000**, sin pedir RFC al juez).
- [ ] `app/demo` → split-screen: izq. tablero cartera; der. QR/enlace CoDi. Al pagar → salta a `PAGADO` en vivo (Supabase Realtime) + aparece el CFDI.
- [ ] Prueba con **pago real de $5** en producción.

**Criterio de "P0 listo":** un pago CoDi real mueve la cuenta a PAGADO y emite CFDI, visible en la URL pública, sin tocar el teclado.

---

## P1 — Diferenciadores (suben al 1er lugar)

- [ ] **Cerebro de Cobranza** (`lib/cobranza/`, sobre el `text-agent` reciclado): el agente contacta, y **negocia parcialidades** dentro de una política; genera el cobro CoDi por el monto acordado. Chat web (juez) + WhatsApp.
- [ ] **Lectura de cartera desde fuente real** (`lib/crm/`): un Google Sheet o Airtable con la cartera vencida (conectores ya existentes en aurbit-ads). Momento "empresa real".

---

## P2 — Remate (solo si P0+P1 sólidos)

- [ ] **Voz IA** (Vapi reciclado): el agente llama y manda el enlace CoDi a mitad de llamada — estrella del video.
- [ ] **Recibo verificable** (`lib/audit/`, ReasoningAuditEngine reciclado) visible en el recibo.
- [ ] **Grafo de Flow Studio** iluminándose al caer el webhook (remate visual).

## Visión (NO se codea, solo en el pitch)

- MCP-native (scaffold ya existe en `aurbit-acg/packages/aurbit-mcp-server`) — se menciona/enseña si un juez pregunta.

---

## Bloqueadores (responsabilidad del fundador, urgentes)

1. **Alta productiva de pey** (RFC/CSF + CLABE validada) → sin esto no hay calificación.
2. **Llaves**: `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `FACTURAPI_KEY`.
3. **Registrar el proyecto en pey.build** (antes del 10 dic).
