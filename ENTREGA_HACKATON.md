# Saldado — Entregable Oficial Hackatón México 2026

> URL pública en producción (sin login): **https://saldado-zeta.vercel.app/demo**

---

## 1. Declaración transparente de componentes previos vs. nuevos

Para total cumplimiento con las reglas del Hackatón México 2026, declaramos exclusivamente los módulos presentes hoy en producción (`saldado/`):

### Construido 100% durante el hackatón (código nuevo)
- **Integración CoDi vía API de pey (producción):** `lib/pey/types.ts`, `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/webhooks/pey/[negocioId]/route.ts`.
- **Tablero split-screen y página hospedada de pago:** `app/demo/page.tsx`, `app/demo/DemoClient.tsx`, `app/pagar/[cobroId]/page.tsx`, `app/pagar/[cobroId]/PagarClient.tsx`, `app/globals.css`.
- **Base de datos, RLS, Realtime y utilidades multi-tenant:** `infra/migrations/001_saldado_core.sql`, `infra/migrations/002_auditoria_rls.sql`, `infra/seed/seed.sql`, `lib/negocios.ts`, `lib/crypto.ts`, `lib/audit.ts`, `lib/rate-limit.ts`.
- **Comprobante público, proxy PDF/XML y resiliencia multi-jurado:** `app/api/cuentas/[id]/recibo/route.ts`, `app/api/cuentas/[id]/recibo/archivo/route.ts`, `app/api/cuentas/demo/route.ts`.
- **Cerebro de Cobranza (política de parcialidades + Claude tool calling):** `lib/cobranza/policy.ts`, `lib/cobranza/agent.ts`, `app/api/cobranza/route.ts`.
- **Conector de cartera CSV / Google Sheet:** `lib/crm/sheet.ts`, `app/api/cartera/sync/route.ts`.
- **Voz IA en vivo (Vapi tool calling) y Mensajería Twilio:** `lib/vapi/phone.ts`, `app/api/vapi/webhook/route.ts`, `lib/messaging/twilio.ts`, `app/api/twilio/webhook/route.ts`.

### Componentes previos reciclados / patrones adaptados
- **Timbrado CFDI 4.0 (`lib/cfdi/facturapi.ts`):** adaptado de `aurbit-ads/app/api/facturacion/timbrar/route.ts` con default `XAXX010101000` (Público en General) y switch opcional de RFC.
- **Patrón de webhook idempotente (`app/api/webhooks/pey/[negocioId]/route.ts`):** estructura de verificación + tabla de idempotencia adaptada de `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts`, reescrita para Standard Webhooks y `GET /transaction/{id}` de pey.
- **Agente conversacional (`lib/cobranza/agent.ts`):** patrón de `aurbit-ads/lib/agents/text-agent.ts` adaptado con fallback determinista en español.
- **Conector Sheet (`lib/crm/sheet.ts`):** patrón de `aurbit-ads/lib/engine/node-handlers.ts` adaptado a CSV público con validación anti-SSRF.
- **Recibo verificable (`lib/audit/merkle.ts`):** hash Merkle SHA-256 en TypeScript puro adaptado de `packages/aurbit-acg/gateway/ReasoningAuditEngine.ts` (sin blockchain ni criptoactivos).
- **Disparador de voz Vapi (`app/api/vapi/llamar/route.ts` + `app/api/vapi/webhook/route.ts`):** adaptado de `aurbit-ads/app/api/vapi/*` con rate-limit estricto (`3/5 min`) y herramienta en vivo `generar_cobro_codi`.

### Excluidos explícitamente
- Cero contratos inteligentes, cero cripto/blockchain, cero escrow o agregación de pagos de terceros, y cero simuladores `SandboxSTPProvider`/STP. Cada negocio cobra con su propia llave de pey directo a su cuenta bancaria.

---

## 2. Descripción del proyecto (para registro)

En México, el flujo de efectivo es el problema operativo número uno de las PyMEs: miles de pesos quedan atrapados en facturas vencidas que se persiguen manualmente por WhatsApp y llamadas, clientes que envían capturas de transferencia difíciles de conciliar y personal administrativo verificando el banco antes de poder facturar o cerrar una cuenta.

**Saldado** es un cobrador autónomo con inteligencia artificial diseñado para PyMEs mexicanas que automatiza todo el ciclo desde la cuenta vencida hasta el cierre contable. Conecta la cartera por cobrar (desde Google Sheets o base de datos), negocia en lenguaje natural dentro de políticas definidas por el propio negocio —permitiendo pronto pago o parcialidades— y emite mensajes de cobro **CoDi reales en producción mediante el API de pey** (QR CoDi, notificación Push a 10 dígitos o enlace de pago hospedado), sin intermediación ni concentración de fondos: cada empresa cobra directamente en su propia cuenta bancaria con **0% de comisión** frente al ~4.176% (3.6% + IVA) de una terminal o agregador de tarjetas.

En el instante en que el cliente liquida desde su app bancaria, pey dispara un webhook firmado con Standard Webhooks. Saldado verifica la firma criptográfica, aplica idempotencia atómica, confirma el estado `PAID` directamente contra `GET /transaction/{id}` y ejecuta la reacción autónoma sin intervención humana: marca la cuenta como **PAGADA** en tiempo real en el tablero mediante Supabase Realtime, timbra automáticamente el **CFDI 4.0** vía Facturapi (a Público en General `XAXX010101000` por defecto o al RFC del cliente) con descarga directa de PDF y XML, y genera un recibo verificable mediante árbol de Merkle SHA-256 en TypeScript puro para auditoría inmutable. De una factura vencida a cobrada y facturada, sin que nadie mueva un dedo.

---

## 3. Instrucciones de prueba para el jurado

Puedes probar **Saldado** completo en menos de 60 segundos, sin crear cuenta ni capturar datos fiscales:

1. **Entra a la demo pública:** abre `https://saldado-zeta.vercel.app/demo` (acceso directo sin login).
2. **Prepara una cuenta de prueba ($1.00 MXN):**
   - Verás en la barra superior los KPIs en vivo (cartera por cobrar, recuperado, ahorro en comisiones CoDi 0% y CFDIs timbrados) y en el panel izquierdo la cartera de *Taller Mecánico Torres* (incluyendo un pago real ya liquidado desde BanCoppel cuyo recibo y CFDI puedes inspeccionar con **"Ver recibo y CFDI ✓"**).
   - Para realizar un pago nuevo, selecciona una cuenta pendiente o pulsa **"+ Crear cuenta demo ($1.00)"** para generar una cuenta vencida fresca de **$1.00 MXN** sin borrar el historial de auditoría.
   - Si deseas probar la importación real de cartera, abre **"Sincronizar cartera (Sheet)"**, pega la URL de un Google Sheet público o pulsa **"Sincronizar Sheet Demo (3 cuentas)"**.
3. **Elige cómo cobrar o negociar (panel derecho):**
   - **Cobro CoDi directo:** selecciona **QR CoDi**, **Push CoDi** (teléfono de 10 dígitos) o **Enlace de pago** (`/pagar/[cobroId]`, ideal si pruebas desde el mismo celular) y pulsa **"Generar..."**.
   - **Cerebro IA (Negociación):** cambia a la pestaña **Cerebro IA**, escribe o elige un chip como *"¿Puedo pagarlo en 2 pagos?"* o *"Si pago hoy ¿hay descuento?"*. El agente aplica la política del negocio, registra el plan y genera el cobro CoDi real por el monto acordado.
   - **RFC opcional:** el switch **"Quiero factura con mi RFC"** viene apagado por defecto para timbrar automáticamente a **Público en General (`XAXX010101000`)**; actívalo si deseas capturar RFC, Razón Social, Régimen y CP.
4. **Paga $1.00 MXN con tu app bancaria:** escanea el QR o autoriza el cobro CoDi desde tu banco mexicano.
5. **Observa el cierre autónomo en vivo:** al confirmarse el pago en Banxico/pey, el webhook actualiza la pantalla a **PAGADO ✓** sin recargar, muestra el `peyTransactionId`, el **UUID del CFDI 4.0**, botones de **Descargar PDF / XML** y el botón **"Verificar integridad"** del Merkle Root.

*Nota transparente de ambiente:* el cobro CoDi corre **100% en producción real** contra `https://api.pey.mx` (vinculado a la CLABE de pruebas documentada por pey). El timbrado CFDI 4.0 corre con llave de prueba de Facturapi y la pestaña **Voz IA (Vapi)** corre en modo seguro `dry_run` auditado cuando no hay credenciales telefónicas configuradas.

---

## 4. Guion paso a paso del video demo (3 minutos)

- **0:00 – 0:25 | El problema y la promesa:** Muestra `https://saldado-zeta.vercel.app/demo`. Explica el dolor de la cobranza PyME en México (seguimiento manual, conciliación lenta, ~4.18% en comisiones de tarjeta) y cómo Saldado cobra directo a la cuenta del negocio con CoDi (0% comisión) y timbra CFDI automático.
- **0:25 – 0:55 | Cartera real + Cerebro IA:** Haz clic en **"Sincronizar cartera (Sheet)"** o **"+ Crear cuenta demo ($1.00)"**. Abre la pestaña **Cerebro IA** y envía *"¿Puedo pagarlo en 2 pagos?"* para mostrar cómo el agente negocia dentro de política y genera al instante el cobro CoDi real por la parcialidad acordada (mostrando QR y Enlace de pago `/pagar/[id]`).
- **0:55 – 1:45 | Pago CoDi real en vivo (split-screen):** Enfoca la app bancaria en tu celular escaneando el QR CoDi de **$1.00 MXN** y autorizando la transferencia. Deja visible el tablero en pantalla sin tocar teclado ni ratón: en segundos, el webhook firmado de pey llega a Saldado y Supabase Realtime cambia el estado a **PAGADO ✓** en vivo, actualizando los KPIs de recuperado y ahorro en comisiones.
- **1:45 – 2:30 | CFDI 4.0 + Recibo verificable:** En la tarjeta **PAGADO ✓**, señala el `peyTransactionId`, el **UUID real del CFDI 4.0** emitido por defecto a `XAXX010101000`, haz clic en **"Descargar PDF"** para abrir la factura generada y pulsa **"Verificar integridad"** para validar criptográficamente el Merkle Root (SHA-256 en TypeScript puro). Muestra brevemente la pestaña **Voz IA (Vapi)** en modo seguro auditado.
- **2:30 – 3:00 | Cierre:** Resume la arquitectura anti-intermediación (cada PyME usa su propia llave de pey, cero custodia de fondos, idempotencia atómica) y cierra con el mensaje clave: *"Saldado: de una factura vencida a cobrada, facturada y auditada — sin humanos."*
