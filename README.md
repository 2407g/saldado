# Saldado

**Plataforma autónoma de cobranza con IA para PyMEs mexicanas.** Detecta cuentas por cobrar vencidas, negocia por **Voz IA en español mexicano (Vapi)** o **WhatsApp / SMS (Twilio + Claude)** dentro de la política del negocio, dispara cobros **CoDi** reales en producción (vía API de `pey`), lleva control exacto de abonos parciales, reagenda promesas de pago y ejecuta cuotas futuras automáticamente — timbrando el **CFDI 4.0** y sellando cada comprobante con recibo **Merkle SHA-256** sin intervención humana.

> Proyecto para **Hackatón México 2026** (`pey.build`). Categoría general.
> Eje: cobro real con CoDi en producción + reacción autónoma a su webhook.

---

## Modelo de cobranza (sin custodia de fondos de terceros)

Saldado es software de cobranza para que cada negocio cobre facturas y servicios con su propia cuenta y CLABE en `pey`. Saldado nunca concentra, retiene ni dispersa fondos de terceros: el dinero va directo del cliente a la cuenta bancaria del negocio.

## Qué resuelve

El flujo de efectivo es el dolor #1 de toda PyME mexicana: se persiguen facturas vencidas a mano (WhatsApp, llamadas, capturas difíciles de conciliar), se pagan comisiones altas en tarjetas (`~4.176%` vs `0%` en CoDi), un humano revisa el banco y apenas entonces se factura. **Saldado automatiza el ciclo completo.**

## El flujo en una línea

`cuenta vencida → política configurable → Voz IA / WhatsApp negocia o reagenda → cobro CoDi (QR/push/enlace) → webhook pey → saldo/cuotas en vivo + CFDI 4.0 + Merkle + cron autónomo (2..N)`

## Stack

- **Next.js 15** (App Router) + **TypeScript** (strict) — landing `/` + tablero `/demo` + pago `/pagar/[cobroId]`.
- **Supabase** (Postgres + RLS + Realtime) — estado en vivo, planes de pago, auditoría y migraciones `001`–`004`.
- **API de pey** (`api.pey.mx`) — CoDi directo al negocio (QR / Push / Enlace) + Standard Webhooks + `GET /transaction/{id}`.
- **Facturapi** — timbrado automático CFDI 4.0 por cada abono o liquidación (`XAXX010101000` o RFC receptor).
- **Anthropic Claude + Vapi + Twilio** — negociación con tool calling estricto, voz es-MX con confirmación verbal de pagos, mensajería bidireccional WhatsApp/SMS y prellenado OCR asistido de tickets (`POST /api/ocr/ticket`, reciclado de `finanzas-tech/aurbit-ads`, con confirmación humana obligatoria).
- **Vercel Cron** (`vercel.json`) — barrido diario autónomo de callbacks reagendados y cuotas futuras `2..N`.

## Documentación

| Doc | Para qué |
|---|---|
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Arquitectura técnica, carpetas, modelo de datos, flujo end-to-end |
| [docs/PLAN_DE_TRABAJO.md](docs/PLAN_DE_TRABAJO.md) | Plan P0 / P1 / P2 + automatización total y pendientes de cierre |
| [docs/REGLAS_HACKATON.md](docs/REGLAS_HACKATON.md) | Reglas oficiales + checklist anti-descalificación |
| [docs/API_PEY.md](docs/API_PEY.md) | Referencia de la API de pey (endpoints, auth, firma del webhook) |
| [docs/COMPONENTES_PREVIOS.md](docs/COMPONENTES_PREVIOS.md) | Declaración de código nuevo vs reciclado (regla del hackatón) |
| [docs/RUNBOOK_DEMO.md](docs/RUNBOOK_DEMO.md) | Guion de la demo ≤3 min + instrucciones rápidas |
| [docs/AVANCE_PROYECTO.md](docs/AVANCE_PROYECTO.md) | Bitácora técnica, evidencia de pagos reales en producción y verificaciones |
| [ENTREGA_HACKATON.md](ENTREGA_HACKATON.md) | Documento consolidado oficial para registro en `pey.build` y jurado |

## Arranque (local)

```bash
npm install
cp .env.example .env.local   # llenar llaves de pey + Supabase + Facturapi (y opcionales Anthropic/Vapi/Twilio)
npm run dev
```

## Estado en producción

🟢 **100% operativo en producción y verificado con pagos reales.**
- **Landing:** https://saldado-zeta.vercel.app
- **Demo pública (sin login):** https://saldado-zeta.vercel.app/demo
- **Pagos reales verificados:** liquidación total de `$1.00 MXN` vía BanCoppel y abono parcial de `$0.30 MXN` vía Push CoDi durante llamada en vivo con Vapi (`saldo $0.70` + `4` cuotas + CFDI `4.0` timbrado + Merkle SHA-256).
- Ver bitácora completa en [docs/AVANCE_PROYECTO.md](docs/AVANCE_PROYECTO.md) y [docs/PLAN_DE_TRABAJO.md](docs/PLAN_DE_TRABAJO.md).
