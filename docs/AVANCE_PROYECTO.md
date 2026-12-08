# Bitácora y Estado de Avance — Saldado

> Corte al **2026-12-08** · Hackatón México 2026 (`pey.build`)

---

## 1. Resumen ejecutivo

**Saldado** está **100% operativo en producción**, con landing editorial en `/`, cobros CoDi reales contra `https://api.pey.mx`, webhook verificado con Standard Webhooks y acumulación de abonos parciales, actualización en vivo por Supabase Realtime, Voz IA mexicana en vivo (Vapi), WhatsApp/SMS bidireccional (Twilio + Claude), política de cobranza configurable, reagendamiento automático de llamadas, cron diario autónomo para cuotas `2..N`, timbrado automático de CFDI 4.0 (Facturapi) y recibo verificable Merkle SHA-256 en TypeScript puro.

- **URL pública en producción:** `https://saldado-zeta.vercel.app` (Landing) · `https://saldado-zeta.vercel.app/demo` (Tablero sin login)
- **Proyecto Vercel:** `g2407g3-6088/saldado` (último deploy de app verificado: `dpl_FpH7iuM5iRViiPnvbSt6zT5ffUYC`)
- **Commits principales en `main`:** `807d14c` (Fases 1–4), `79b2c3e` (docs), `e20090e` (Vapi live), `f183d55` (Claude + Twilio), `0f291f7` (parcialidades reales + Modo Piloto + rediseño editorial), `19afe32` (logo propio + nuevo arte Hero), `a6623f7` (política editable + reagendamiento + cron autónomo) — repositorio limpio, sin secretos rastreados.

---

## 2. Cronología verificada de hitos

1. **Infraestructura Supabase (`plfvjkjmeiofkqdrcltz`):**
   - Migraciones [`001_saldado_core.sql`](../infra/migrations/001_saldado_core.sql) y [`002_auditoria_rls.sql`](../infra/migrations/002_auditoria_rls.sql) aplicadas, junto con [`seed.sql`](../infra/seed/seed.sql) (*Taller Mecánico Torres*, 3 cuentas demo iniciales).
   - RLS activo en tablas núcleo (lectura `anon` solo en `cuentas_por_cobrar` y `cobros` para Realtime; `negocios`, `facturas` y `logs_auditoria` cerrados a `anon`) + publicación Realtime habilitada + `GRANT` corregidos para `anon` y `service_role`.
2. **Desbloqueo de pey CoDi en producción (`https://api.pey.mx`):**
   - Se confirmó en `docs.pey.mx` que la cuenta bancaria de prueba oficial (CLABE `012180015826225713`, `Ramón Orraca Lascurain`) se activa de inmediato en producción sin esperar los 5 días hábiles de Banxico.
   - Al vincularla en `portal.pey.mx` a la llave productiva (`sk_live_...8s52`) con el webhook apuntando a `https://saldado-zeta.vercel.app/api/webhooks/pey/00000000-0000-0000-0000-0000000000a1`, `POST https://api.pey.mx/codi/qr` comenzó a responder **`201 Created`** con QR CoDi real de Banxico.
   - Se ajustó [`lib/pey/adapter.ts`](../lib/pey/adapter.ts) para soportar `PEY_BANK_ACCOUNT_ID` opcional e inferir base por prefijo (`sk_test_` → `api.dev.pey.mx` / `sk_live_` → `api.pey.mx`), y se añadió correlación por `codiQrId` en [`app/api/webhooks/pey/[negocioId]/route.ts`](../app/api/webhooks/pey/%5BnegocioId%5D/route.ts).
3. **Primer pago CoDi real de `$1.00 MXN` en producción (BanCoppel):**
   - Se ajustó la cuenta de *Juan Pérez* (`00000000-0000-0000-0000-0000000000c1`, *Afinación mayor*) a `$1.00 MXN` (`100` centavos) y se liquidó en vivo desde la app de **BanCoppel**.
   - **Evidencia real registrada en Supabase:**
     - `cuentas_por_cobrar`: `00000000-0000-0000-0000-0000000000c1` → `estatus: "pagada"`
     - `cobros`: `id: e4ed09e2-f08c-4ae4-9548-f73305e668d2`, `pey_charge_id: "35215de4bb"`, `pey_transaction_id: "01M997WVQSNVTDDHSR9T4YS859"`, `num_ref: "8266961"`, `estatus: "pagado"`
     - `eventos_webhook`: `codi.qr.payment_received` (`bankCode: 40137`, `trackingKey: "50116909TRANSBPI88884146"`)
     - `facturas`: **CFDI 4.0 timbrado automáticamente** (`uuid_cfdi: "B8794BF1-D595-407D-9422-0B48AA9618DE"`, `receptor_rfc: "XAXX010101000"`)
     - `logs_auditoria`: 4 registros (`cobro.creado` → `webhook.recibido` → `cobro.pagado` → `cfdi.timbrado`)
     - **Merkle Root (SHA-256 TS puro):** `c82b9bb6cd73acfbdd0202d6c8d0cd6e0b31fe72944acf2f4892dd582687bcea`
4. **Implementación completa de Fases 1–4 y despliegue en Vercel:**
   - Se cerraron los faltantes de UX/P0, se completó P1 (Cerebro IA + Google Sheet sync), se sumó P2 (Merkle + KPIs CFO + Vapi controlado) y se consolidó la documentación de entrega.

---

## 3. Inventario técnico implementado (Fases 1–4)

### Fase 1 — Cierre P0 en `/demo` y `/pagar/[cobroId]`
- **Comprobante público seguro y proxy CFDI:**
  - `GET /api/cuentas/[id]/recibo` ([`route.ts`](../app/api/cuentas/%5Bid%5D/recibo/route.ts)): expone datos públicos del pago, UUID del CFDI y prueba Merkle sin abrir RLS de `facturas` a `anon`. Soporta `?verify=<hash>`.
  - `GET /api/cuentas/[id]/recibo/archivo?formato=pdf|xml` ([`route.ts`](../app/api/cuentas/%5Bid%5D/recibo/archivo/route.ts)): proxy server-side autenticado contra Facturapi (evita `401` en navegador y nunca filtra `FACTURAPI_KEY`).
- **Los 3 métodos CoDi + RFC opcional:**
  - [`lib/cobros.ts`](../lib/cobros.ts) y [`app/api/cobros/route.ts`](../app/api/cobros/route.ts): soportan `qr`, `pn` (Push a 10 dígitos) y `enlace` (`/pagar/[cobroId]`), propagando opcionalmente datos fiscales vía `externalMetadata`.
  - [`lib/cfdi/facturapi.ts`](../lib/cfdi/facturapi.ts): mantiene `XAXX010101000` (Público en General) por defecto y corrige receptores con RFC específico usando `address: { zip }` exigido por Facturapi v2.
  - [`app/pagar/[cobroId]/page.tsx`](../app/pagar/%5BcobroId%5D/page.tsx) y [`PagarClient.tsx`](../app/pagar/%5BcobroId%5D/PagarClient.tsx): página móvil de cobro con QR, copia de cadena CoDi, envío Push a 10 dígitos y transición en vivo a `PAGADO ✓` vía Realtime.
- **Resiliencia multi-jurado:**
  - `POST /api/cuentas/demo` ([`route.ts`](../app/api/cuentas/demo/route.ts)): crea cuentas vencidas frescas de `$1.00 MXN` sin borrar `eventos_webhook`, `facturas` ni `logs_auditoria`.

### Fase 2 — P1 Diferenciadores
- **Cerebro de Cobranza (Claude tool calling + determinista):**
  - [`lib/cobranza/policy.ts`](../lib/cobranza/policy.ts) + [`lib/cobranza/agent.ts`](../lib/cobranza/agent.ts) + [`app/api/cobranza/route.ts`](../app/api/cobranza/route.ts): usa Anthropic Messages API (`claude-haiku-4-5` o `ANTHROPIC_MODEL`) con tool calling estricto (`proponer_acuerdo_codi`) acotado por política, más fallback determinista corregido (`\bpagos\b` en plural para que `"Pago el total ahora"` liquide el 100% en 1 pago). Registra parcialidades en `planes_pago` y emite el cobro CoDi real.
- **Mensajería automática y bidireccional (Twilio):**
  - [`lib/messaging/twilio.ts`](../lib/messaging/twilio.ts) + [`app/api/twilio/webhook/route.ts`](../app/api/twilio/webhook/route.ts): al emitir cobros (`lib/cobros.ts`) envía automáticamente por SMS el enlace `/pagar/[cobroId]` si hay credenciales `TWILIO_*`, y atiende mensajes entrantes SMS/WhatsApp pasándolos por el agente de Claude/determinista y respondiendo TwiML con el cobro CoDi actualizado.
- **Sync de cartera real:**
  - [`lib/crm/sheet.ts`](../lib/crm/sheet.ts) + [`app/api/cartera/sync/route.ts`](../app/api/cartera/sync/route.ts): importa CSV desde Google Sheet público (reescritura `/export?format=csv` + validación anti-SSRF) o Sheet demo con deduplicación.

### Fase 3 — P2 Confianza, Voz en vivo y métricas CFO
- **Recibo verificable sin blockchain:** [`lib/audit/merkle.ts`](../lib/audit/merkle.ts) calcula y verifica en tiempo constante el Merkle Root SHA-256 sobre `cuenta_id`, `monto_centavos`, `pey_transaction_id` y `uuid_cfdi`.
- **Tablero Split-Screen, barra de canales y KPIs CFO:** [`app/demo/page.tsx`](../app/demo/page.tsx), [`app/demo/DemoClient.tsx`](../app/demo/DemoClient.tsx) y [`app/globals.css`](../app/globals.css) muestran barra ejecutiva de canales (`CoDi Live`, `CFDI 4.0`, `Claude IA`, `Voz Vapi`, `Mensajería Twilio`), cartera por cobrar, recuperado en vivo, ahorro en comisiones (`CoDi 0%` vs `tarjeta 4.176%`) y CFDIs timbrados, con suscripción Realtime a `INSERT` y `UPDATE` (`cuentas_por_cobrar` y `cobros`).
- **Voz IA en vivo (Vapi + Tool Calling):** [`lib/vapi/phone.ts`](../lib/vapi/phone.ts), [`app/api/vapi/llamar/route.ts`](../app/api/vapi/llamar/route.ts) y [`app/api/vapi/webhook/route.ts`](../app/api/vapi/webhook/route.ts): normalizan teléfonos MX (`+52` / 10 dígitos), mantienen rate-limit (`3 req / 5 min`), arman asistente en español de México y ejecutan la tool `generar_cobro_codi` en tiempo real durante la llamada (Push CoDi + SMS + actualización Realtime en `/demo`).

### Fase 4 — Entregables, cumplimiento y Git
- [`COMPONENTES_PREVIOS.md`](COMPONENTES_PREVIOS.md) reconciliado 1:1 con los archivos reales en producción.
- [`RUNBOOK_DEMO.md`](RUNBOOK_DEMO.md) actualizado a `$1.00 MXN` y URL pública real.
- [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md) creado (descripción `280` palabras `≤500`, instrucciones `381` palabras `≤1,000`, guion de video `≤3` minutos).
- Repositorio Git inicializado en `main` (`807d14c`), verificando `0` archivos `.env*` o secretos en `git ls-files`.

---

## 4. Verificaciones ejecutadas en producción tras los últimos deploys

| Prueba | Resultado |
|---|---|
| `npx tsc --noEmit` | Exit `0` (sin errores de tipos) |
| `npm run build` | Exit `0` (todas las rutas App Router, `/api/politica`, `/api/seguimientos`, `/api/cron/cobros-programados` compiladas) |
| `vercel --prod --yes` | `READY` (`dpl_FpH7iuM5iRViiPnvbSt6zT5ffUYC`) en `https://saldado-zeta.vercel.app` |
| `GET /` | `200 OK` (landing editorial, `SaldadoLogo`, `/hero-saldado.jpg?v=2`, sin badge anterior) |
| `GET /demo` | `200 OK` (panel de Política & Cron autónomo, Modo Piloto, Agenda y Expediente) |
| `GET /icon.svg` | `200 OK` (`image/svg+xml`) |
| `GET /api/cuentas/00000000-0000-0000-0000-0000000000c1/recibo` | `200 OK` (`uuidCfdi: B8794BF1-D595-407D-9422-0B48AA9618DE`, `merkle.root` presente) |
| `GET /api/cuentas/2ea6442e-26a6-45f3-934f-6c77314e28f4/detalle` | `200 OK` (`pagadoCentavos: 30`, `saldoCentavos: 70`, `4` cuotas quincenales, CFDI `77E65ACD-4F2B-4764-A928-EE09C6C1305B`, política y seguimientos) |
| `GET /api/cuentas/2ea6442e-26a6-45f3-934f-6c77314e28f4/recibo/archivo?formato=pdf` | `200 OK` (`application/pdf`, `93,984` bytes, firma `%PDF-`) |
| `GET /api/politica` y `PUT /api/politica` | `200 OK` (actualización persistente verificada y defaults restaurados) |
| `POST /api/cobranza` (`"Hoy no tengo dinero, llámame en 15 días"`) | `200 OK` (`intencion.tipo: "reagendar"`, `dias: 15`, seguimiento creado y limpiado vía `PATCH /api/seguimientos`) |
| `POST /api/vapi/webhook` (`verificar_estado_pago` y `agendar_seguimiento`) | `200 OK` (validación verbal de saldo + confirmación exacta de fecha en español) |
| `POST /api/cron/cobros-programados` (`dryRun: true`) | `200 OK` (`cuotasFuturas: 3` detectadas sin efectos secundarios) |
| `GET /api/webhooks/pey/00000000-0000-0000-0000-0000000000a1` | `405 Method Not Allowed` (endpoint público esperando `POST`) |

---

## 5. Actualización reciente — Parcialidades reales, voz confirmada e identidad Saldado

- **Acumulación real de abonos parciales:** el webhook de pey acumula `pagado_centavos` por cuenta, mantiene `estatus: "en_cobro"` hasta liquidar el 100%, timbra CFDI 4.0 por cada abono y actualiza el calendario quincenal (`cuota pagada` vs `pendiente`) verificado con abono real de `$0.30 MXN` sobre `$1.00 MXN` (`2ea6442e-26a6-45f3-934f-6c77314e28f4`, CFDI `77E65ACD-4F2B-4764-A928-EE09C6C1305B`).
- **Voz IA mexicana + validación en llamada:** [`lib/vapi/money-words.ts`](../lib/vapi/money-words.ts) y [`app/api/vapi/webhook/route.ts`](../app/api/vapi/webhook/route.ts) convierten montos a palabras en español mexicano e incorporan `verificar_estado_pago` para confirmar el pago en vivo y anunciar saldo restante + próximas fechas antes de despedirse.
- **Identidad visual propia y landing limpia:** logotipo geométrico Saldado (`SaldadoLogo` + `app/icon.svg`), nueva composición visual en el Hero conceptual de voz IA hacia liquidación instantánea y encabezado limpio sin el badge previo.
- **Automatización total implementada:**
  - **Política de cobranza editable en vivo:** [`lib/cobranza/politica-store.ts`](../lib/cobranza/politica-store.ts) y `/api/politica` (`GET`/`PUT`) permiten configurar en `/demo` parcialidades máximas, primer pago mínimo, descuento pronto pago, días entre cuotas y autoescalado a voz; consumida en vivo por Claude, Twilio, Vapi y calendario.
  - **Reagendamiento automático (*"llámame en 15 días"*):** [`lib/cobranza/seguimientos.ts`](../lib/cobranza/seguimientos.ts), `/api/seguimientos`, tool `agendar_seguimiento` en Vapi ([`lib/vapi/call.ts`](../lib/vapi/call.ts) + [`app/api/vapi/webhook/route.ts`](../app/api/vapi/webhook/route.ts)) y detección en `/api/cobranza` + `/api/twilio/webhook`.
  - **Motor autónomo de cuotas futuras (2..N) y callbacks:** [`lib/cobranza/scheduler.ts`](../lib/cobranza/scheduler.ts), `/api/cron/cobros-programados`, [`vercel.json`](../vercel.json) (`0 15 * * *` diario) y migración [`004_politica_y_seguimientos.sql`](../infra/migrations/004_politica_y_seguimientos.sql) (con modo dual inmediato vía `logs_auditoria`).
- **Integraciones CRM / ERP MX + Webhook HMAC + Servidor MCP (Sprints 0–6):**
  - **Fundación cifrada multi-tenant:** [`005_integraciones.sql`](../infra/migrations/005_integraciones.sql), [`catalogo.ts`](../lib/integraciones/catalogo.ts), [`store.ts`](../lib/integraciones/store.ts) (AES-256-GCM dual), [`normalizador.ts`](../lib/cartera/normalizador.ts) y `/api/integraciones`.
  - **CRM OAuth (HubSpot + Salesforce) & ERP México (Alegra + Bind):** [`lib/oauth/`](../lib/oauth/config.ts), `/api/integraciones/oauth/[provider]/{connect,callback}`, [`hubspot.ts`](../lib/cartera/adaptadores/hubspot.ts), [`salesforce.ts`](../lib/cartera/adaptadores/salesforce.ts), [`alegra.ts`](../lib/cartera/adaptadores/alegra.ts) y [`bind.ts`](../lib/cartera/adaptadores/bind.ts) integrados en `/api/cartera/sync`.
  - **Webhook HMAC & Sync Bidireccional:** `/api/cartera/webhook` ([`WEBHOOK_ZAPIER_MAKE.md`](WEBHOOK_ZAPIER_MAKE.md)) + [`push-estatus.ts`](../lib/integraciones/push-estatus.ts) conectado al ciclo autónomo.
  - **Servidor MCP HTTP + Stdio & UI `/demo`:** [`server-core.ts`](../lib/mcp/server-core.ts), `/api/mcp`, paquete [`@saldado/mcp-server`](../packages/saldado-mcp/package.json), [`MCP.md`](MCP.md) y [`IntegracionesPanel.tsx`](../app/demo/_components/IntegracionesPanel.tsx).

---

## 6. Pendientes administrativos para el cierre del hackatón

1. **Registro en `pey.build` (antes del 10 dic 23:59 CDMX):** crear proyecto + vincular equipo usando los textos de [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
2. **Video demo ≤3 min y envío final (antes del 12 dic 23:59 CDMX):** grabar siguiendo el guion de [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md) (pago real de `$1.00 MXN` con `+ Crear cuenta demo ($1.00)`).
3. **Opcional:** conectar remoto GitHub (`git remote add origin ... && git push -u origin main`) si el formulario pide URL de repositorio público.
