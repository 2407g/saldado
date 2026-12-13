# Saldado — Entregable Oficial Hackatón México 2026

> Landing: **https://saldado-zeta.vercel.app**
> Tablero demo en producción (sin login): **https://saldado-zeta.vercel.app/demo**

---

## 1. Declaración transparente de componentes previos vs. nuevos

Para total cumplimiento con las reglas del Hackatón México 2026, declaramos exclusivamente los módulos presentes hoy en producción (`saldado/`):

### Construido 100% durante el hackatón (código nuevo)
- **Integración CoDi vía API de pey (producción):** `lib/pey/types.ts`, `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/webhooks/pey/[negocioId]/route.ts`.
- **Landing editorial, marca propia y tablero operativo:** `app/page.tsx`, `app/_components/HeroVideo.tsx`, `app/error.tsx`, `app/demo/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`, `app/icon.svg`, `components/Icons.tsx`, `components/IconsExtra.tsx`, `public/hero-saldado.jpg`, `public/hero-saldado.png`, `app/demo/page.tsx`, `app/demo/DemoClient.tsx`, `app/demo/_components/*`, `app/demo/_hooks/*`, `app/pagar/[cobroId]/page.tsx`, `app/pagar/[cobroId]/PagarClient.tsx`, `app/globals.css`, `app/styles/*`.
- **Base de datos, RLS, Realtime, parcialidades y utilidades:** `infra/migrations/001_saldado_core.sql`, `infra/migrations/002_auditoria_rls.sql`, `infra/migrations/003_pagos_parciales.sql`, `infra/migrations/004_politica_y_seguimientos.sql`, `infra/migrations/005_integraciones.sql`, `infra/migrations/006_hardening_rls_worm.sql`, `infra/seed/seed.sql`, `lib/env.ts`, `lib/public-env.ts`, `lib/negocios.ts`, `lib/crypto.ts`, `lib/phone-crypto.ts`, `lib/consent-token.ts`, `lib/dates-mx.ts`, `lib/realtime-broadcast.ts`, `lib/audit.ts`, `lib/rate-limit.ts`.
- **Cartera, expediente, Piloto, reconciliación y comprobantes:** `app/api/cuentas/route.ts`, `app/api/cuentas/[id]/detalle/route.ts`, `app/api/cuentas/[id]/recibo/route.ts`, `app/api/cuentas/[id]/recibo/archivo/route.ts`, `app/api/cuentas/[id]/recordar/route.ts`, `app/api/cuentas/demo/route.ts`, `app/api/piloto/route.ts`, `app/api/cobros/recientes/route.ts`, `app/api/cobros/reconciliar/route.ts`, `app/_components/CobrosEnVivo.tsx`.
- **Cerebro de Cobranza, política configurable y motor autónomo:** `lib/cobranza/policy.ts`, `lib/cobranza/politica-store.ts`, `lib/cobranza/calendario.ts`, `lib/cobranza/agent.ts`, `lib/cobranza/seguimientos.ts`, `lib/cobranza/scheduler.ts`, `app/api/cobranza/route.ts`, `app/api/politica/route.ts`, `app/api/seguimientos/route.ts`, `app/api/cron/cobros-programados/route.ts`, `vercel.json`.
- **Conectores CRM/ERP MX, Webhook HMAC y Servidor MCP:** `lib/crm/sheet.ts`, `lib/cartera/normalizador.ts`, `lib/cartera/adaptadores/{hubspot,salesforce,alegra,bind}.ts`, `lib/integraciones/{catalogo,store,push-estatus}.ts`, `app/api/cartera/{sync,webhook}/route.ts`, `app/api/integraciones/route.ts`, `lib/mcp/server-core.ts`, `app/api/mcp/route.ts`, `app/demo/_components/IntegracionesPanel.tsx`.
- **Voz IA en vivo (Vapi) y Mensajería Twilio:** `lib/vapi/phone.ts`, `lib/vapi/money-words.ts`, `lib/vapi/call.ts`, `app/api/vapi/llamar/route.ts`, `app/api/vapi/webhook/route.ts`, `lib/messaging/twilio.ts`, `app/api/twilio/webhook/route.ts`.

### Componentes previos reciclados / patrones adaptados
- **Timbrado CFDI 4.0 (`lib/cfdi/facturapi.ts`):** adaptado de `aurbit-ads/app/api/facturacion/timbrar/route.ts` con default `XAXX010101000` (Público en General) y switch opcional de RFC.
- **Patrón de webhook idempotente (`app/api/webhooks/pey/[negocioId]/route.ts`):** estructura de verificación + tabla de idempotencia adaptada de `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts`, reescrita para Standard Webhooks, `GET /transaction/{id}` de pey y acumulación de abonos parciales.
- **Agente conversacional (`lib/cobranza/agent.ts`):** patrón de `aurbit-ads/lib/agents/text-agent.ts` adaptado con Claude tool calling y fallback determinista en español.
- **Conector Sheet (`lib/crm/sheet.ts`):** patrón de `aurbit-ads/lib/engine/node-handlers.ts` adaptado a CSV público con validación anti-SSRF.
- **Recibo verificable (`lib/audit/merkle.ts`):** hash Merkle SHA-256 en TypeScript puro adaptado de `packages/aurbit-acg/gateway/ReasoningAuditEngine.ts` (sin blockchain ni criptoactivos).
- **Disparador de voz Vapi (`lib/vapi/call.ts`, `app/api/vapi/llamar/route.ts`, `app/api/vapi/webhook/route.ts`):** adaptado de `aurbit-ads/app/api/vapi/*` con rate-limit (`3/5 min`), montos en palabras y herramientas en vivo (`generar_cobro_codi`, `verificar_estado_pago`, `agendar_seguimiento`).
- **OAuth multi-tenant CRM (`lib/oauth/{config,tokens}.ts`, `app/api/integraciones/oauth/[provider]/*`, `005_integraciones.sql`):** adaptado de `aurbit-ads/lib/oauth/*` y `032_oauth_connections.sql` con credenciales cifradas AES-256-GCM por negocio.
- **Servidor MCP stdio (`packages/saldado-mcp`):** estructura adaptada de `packages/aurbit-acg/packages/aurbit-mcp-server`, conectado al endpoint remoto `/api/mcp`.
- **Prellenado OCR asistido de tickets (`lib/ocr/ticket.ts`, `app/api/ocr/ticket/route.ts`):** reciclado y adaptado de `finanzas-tech/aurbit-ads/app/api/inventario/extract-factura/route.ts` (patrón Claude Vision `temperature: 0` anti-alucinación) y del esquema de ticket MX + score `confianza` de `finanzas-tech/Tlv-driver/aurbit-dispatch/src/app/api/fleet/ocr-ticket/route.ts`. Solo prellena nombre, monto MXN, fecha y referencia en `/demo`, exigiendo revisión y confirmación humana antes de guardar en Supabase.

### Excluidos explícitamente
- Cero contratos inteligentes, cero cripto/blockchain, cero escrow o agregación de pagos de terceros, y cero simuladores `SandboxSTPProvider`/STP. Cada negocio cobra con su propia llave de pey directo a su cuenta bancaria.

---

## 2. Descripción del proyecto (para registro)

En México, el flujo de efectivo es el problema operativo número uno de las PyMEs: miles de pesos quedan atrapados en facturas vencidas que se persiguen manualmente por WhatsApp y llamadas, clientes que envían capturas difíciles de conciliar y personal administrativo verificando el banco antes de facturar o cerrar una cuenta.

**Saldado** es una plataforma autónoma de cobranza con inteligencia artificial diseñada para PyMEs mexicanas que automatiza todo el ciclo desde la cuenta vencida hasta el cierre contable. Conecta la cartera por cobrar desde agenda propia, Google Sheets, CRM (**HubSpot, Salesforce**), ERP mexicanos (**Alegra, Bind ERP**), webhooks HMAC (**Zapier / Make**) o incluso agentes externos vía su **Servidor MCP** (`/api/mcp` y stdio); permite que cada negocio configure su política de cobranza (máximo de parcialidades, porcentaje mínimo inicial, descuento de pronto pago y frecuencia semanal, quincenal o mensual) y contacta al cliente por **Voz IA en español mexicano (Vapi)** o **WhatsApp (Twilio + Claude)**.

Durante la llamada o conversación, el agente negocia dentro de la política vigente y dispara **cobros CoDi reales en producción mediante el API de pey** (QR CoDi, Push CoDi al celular a 10 dígitos o enlace `/pagar/[cobroId]`), sin intermediación ni concentración de fondos: cada PyME cobra directo a su cuenta con **0% de comisión** frente al ~4.176% (3.6% + IVA) de tarjetas o agregadores. Si el deudor dice que hoy no puede pagar y pide que le llamen en otra fecha (*"llámame en 15 días"*), la IA reagenda automáticamente el seguimiento. Si acuerda parcialidades, el sistema lleva el saldo al centavo, confirma verbalmente cada abono validado antes de despedirse y programa un **cron diario autónomo** para cobrar las cuotas futuras (`2..N`) y callbacks sin supervisión humana.

Al confirmarse el pago en Banxico, pey envía un webhook firmado (Standard Webhooks); Saldado verifica firma, aplica idempotencia, valida `GET /transaction/{id}`, actualiza el saldo en vivo mediante Supabase Realtime, empuja el estatus de regreso al CRM/ERP origen, timbra el **CFDI 4.0** automático por cada abono (vía Facturapi, a `XAXX010101000` o RFC receptor) y genera un recibo verificable Merkle SHA-256.

---

## 3. Instrucciones de prueba para el jurado

Puedes probar **Saldado** completo en producción en menos de 60 segundos, sin crear cuenta ni capturar datos fiscales:

1. **Conoce la propuesta y abre la demo pública:** revisa la landing en `https://saldado-zeta.vercel.app` o entra directo a `https://saldado-zeta.vercel.app/demo` (sin login).
2. **Ponte en los zapatos del deudor (⚡ Cóbrame $1.00):** en el header superior de `/demo`, pulsa **`⚡ Cóbrame ($1.00)`**, escribe tu celular mexicano de 10 dígitos con consentimiento explícito y recibe un cobro real de **$1.00 MXN** en vivo vía QR/Push CoDi o llamada de Voz IA (también disponibles en la fila horizontal **`Cobrar por CoDi`**).
3. **Saldado AI con Push CoDi al celular (código de jurado):** entra a `https://saldado-zeta.vercel.app/ai`. Abajo del chat pulsa **«¿Tienes código de jurado? Activa el aviso al celular»** e ingresa el código de jurado **documentado en las instrucciones de entrega del Portal del Hackatón** (no se muestra en la página pública). Al activarse verás «✅ Push CoDi activado» y la activación se recuerda en ese navegador aunque recargues o vuelvas a entrar. Luego escribe o manda nota de voz: *«Manda un Push CoDi de $1 a mi número 55XXXXXXXX»* (tu celular mexicano de 10 dígitos). Saldado AI genera el cobro como **aviso Push CoDi** en la app de tu banco —no SMS ni WhatsApp—, con tope de **$100 por cobro**, máximo **3 avisos al día por número** y **20 al día** en la demo. Págalo y pregunta *«¿Ya pagó?»*: Saldado AI revisa el historial real de CoDi (aunque recargues la página) y confirma pago, saldo, CFDI de prueba y auditoría. Sin código activado, Saldado AI no manda Push: te pedirá activar el botón de jurado y los cobros saldrán solo por enlace o QR.
3b. **Cualquier IA por MCP, también Push (código de jurado):** copia el enlace MCP `https://saldado-zeta.vercel.app/api/mcp` y conéctalo en la IA que uses (Claude, Cursor, ChatGPT, Gemini, Grok, una terminal o tu propio agente MCP); no necesitas API key para la demo. Pídele, por ejemplo: *«Con Saldado, manda un Push CoDi de $1 a Juan al número 55XXXXXXXX usando el código de jurado del Portal»*. La IA debe llamar `saldado_generar_cobro_codi` con `metodo: "pn"`, `telefono` destino y el código **solo** en el parámetro dedicado `codigoJurado` (nunca en texto libre). Mismos límites que Saldado AI: tope **$100 por cobro**, **3 avisos al día por número** y **20 al día**. Sin código válido, Saldado devuelve un error claro y **no** genera QR/enlace en su lugar; QR y enlace siguen disponibles pidiéndolos explícitos (`metodo: "qr"` o `"enlace"`).
4. **Agenda, prellenado OCR, CRM/ERP o parcialidades de $1.00 / $2.00 MXN:** selecciona cualquier deudor en la columna izquierda (por ejemplo *María López* o *Juan Pérez*, con parcialidades de `$1.00` y `$2.00 MXN`), registra un deudor con **"+ Nuevo"**, o pulsa **"📷 Ticket"** para prellenar nombre, monto MXN, fecha y referencia desde la foto de una nota/ticket (confirmación humana obligatoria antes de guardar en Supabase). También puedes importar CSV/CRM desde **Integraciones** en la barra lateral izquierda.
5. **Configura política (en sesión aislada) y motor autónomo:** abre **"Política"** en la barra lateral izquierda para ajustar máximo de parcialidades, primer pago mínimo, descuento por pronto pago o frecuencia sin alterar el tablero de otros visitantes, y pulsa **"Simular barrido ahora"** en `Cobranza` -> `Agendar` para inspeccionar cómo el cron diario detecta cuotas futuras (`2..N`) y callbacks programados.
6. **Prueba los 3 canales en el expediente derecho:**
   - **Cobrar CoDi:** elige **QR CoDi**, **Push CoDi (10 díg.)** o **Enlace de pago** (`/pagar/[cobroId]`), con RFC opcional (apagado por defecto para timbrar a `XAXX010101000`).
   - **Voz IA (Vapi):** durante la llamada en español mexicano puedes pedir dividir en pagos, recibir el Push CoDi en tu banco, pagar una parcialidad (ej. `$0.30 MXN` de `$1.00 MXN`), decir *"ya pagué"* para que el agente confirme tu abono y te dicte tus próximas fechas antes de despedirse, o pedir *"llámame en 15 días"* para verlo aparecer en **Seguimientos programados**.
   - **Simulador Chat IA (WhatsApp web):** prueba los chips rápidos (*"¿Puedo pagarlo en 2 pagos?"*, *"Pago el total ahora"*, *"Hoy no tengo dinero, llámame en 15 días"*).
7. **Observa el cierre en vivo:** tras autorizar en tu app bancaria, el webhook de pey actualiza el saldo y las cuotas en tiempo real por Supabase Realtime, timbra el **CFDI 4.0** por ese abono (descarga directa **PDF / XML**) y permite validar criptográficamente el **Merkle Root SHA-256**.

*Nota de ambiente:* los cobros CoDi corren **100% en producción real** (`https://api.pey.mx`), la Voz IA (Vapi) y WhatsApp (Twilio) corren en vivo (con fallback auditado si se alcanza rate-limit), y el timbrado CFDI 4.0 usa llave de prueba de Facturapi para la demo.

---

## 4. Guion paso a paso del video demo (3 minutos)

- **0:00 – 0:25 | Landing y el problema:** Muestra `https://saldado-zeta.vercel.app`. Resume el dolor de la cartera vencida en PyMEs mexicanas (~4.176% en comisiones de tarjeta vs `0%` en CoDi) y abre `https://saldado-zeta.vercel.app/demo`.
- **0:25 – 1:15 | Modo Piloto, Voz IA en vivo y cobro CoDi real:** Ingresa tu teléfono en **Modo Piloto** (o selecciona una cuenta de `$1.00 MXN`). En la llamada real con **Vapi**, acuerda parcialidades y recibe en segundos el **Push CoDi** en la app bancaria. Muestra también cómo si el cliente dice *"hoy no tengo dinero, llámame en 15 días"*, queda agendado en **Seguimientos programados**.
- **1:15 – 2:10 | Pago parcial real ($0.30 MXN) + confirmación verbal + Realtime:** Autoriza la parcialidad desde tu app bancaria; mientras sigues en la llamada, el agente valida el pago recibido y te confirma tu saldo restante y próximas fechas antes de despedirse. Sin recargar `/demo`, Supabase Realtime actualiza el saldo pendiente y marca la Cuota 1 como pagada.
- **2:10 – 2:45 | CFDI 4.0 + Merkle + Política & Cron autónomo:** Descarga el **PDF del CFDI 4.0** generado por ese abono, verifica el **Merkle Root SHA-256**, abre **"Configurar política / Cron"** y pulsa **"Simular barrido ahora"** para mostrar cómo las cuotas `2..N` futuras se cobran y escalan sin humanos.
- **2:45 – 3:00 | Cierre:** Destaca que cada PyME cobra directo a su cuenta con su propia llave de pey (`0%` comisión, cero custodia de fondos) y cierra: *"Saldado: de factura vencida a negociada, cobrada en cuotas, facturada y auditada — sin humanos."*
