# Saldado

**Cobrador autónomo con IA para PyMEs mexicanas.** Detecta cuentas por cobrar, le escribe o le llama al cliente, le manda un cobro **CoDi** real (vía el API de pey), y en el segundo que el pago se confirma **marca la cuenta como pagada, timbra la factura CFDI y cierra la cobranza — sin intervención humana.**

> Proyecto para **Hackatón México 2026** (pey.build). Categoría general.
> Eje: un cobro real con CoDi en producción + reacción a su webhook.

---

## Qué resuelve

El flujo de efectivo es el dolor #1 de toda PyME mexicana: se persiguen facturas vencidas a mano (WhatsApp, llamadas, "ya te deposité, te mando captura"), un humano revisa el banco, y apenas entonces se factura. **Saldado automatiza ese ciclo completo.**

## El flujo en una línea

`cuenta vencida → agente IA contacta/negocia → cobro CoDi (QR/push/enlace) → webhook pey → PAGADO + CFDI automático + cierre`

## Stack

- **Next.js** (App Router) + **TypeScript** (strict) — mismo stack que `aurbit-ads`.
- **Supabase** (Postgres + Realtime) — estado y tablero en vivo.
- **API de pey** (`api.pey.mx`) — Mensaje de Cobro CoDi + webhook (Standard Webhooks).
- **Facturapi** — timbrado CFDI 4.0.

## Documentación

| Doc | Para qué |
|---|---|
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Arquitectura técnica, carpetas, modelo de datos, flujo end-to-end |
| [docs/PLAN_DE_TRABAJO.md](docs/PLAN_DE_TRABAJO.md) | Plan P0 / P1 / P2 con tareas |
| [docs/REGLAS_HACKATON.md](docs/REGLAS_HACKATON.md) | Reglas oficiales + checklist anti-descalificación |
| [docs/API_PEY.md](docs/API_PEY.md) | Referencia de la API de pey (endpoints, auth, firma del webhook) |
| [docs/COMPONENTES_PREVIOS.md](docs/COMPONENTES_PREVIOS.md) | Declaración de código reciclado (regla del hackatón) |
| [docs/RUNBOOK_DEMO.md](docs/RUNBOOK_DEMO.md) | Guion de la demo + textos de registro/entrega |
| [docs/AVANCE_PROYECTO.md](docs/AVANCE_PROYECTO.md) | Bitácora técnica, evidencia de pago real en producción y verificaciones |
| [ENTREGA_HACKATON.md](ENTREGA_HACKATON.md) | Documento consolidado oficial para registro y jurado |

## Arranque (local)

```bash
npm install
cp .env.example .env.local   # llenar llaves de pey + Supabase + Facturapi
npm run dev
```

## Estado

🟢 **En producción y verificado end-to-end.**
- Demo pública (sin login): **https://saldado-zeta.vercel.app/demo**
- Primer pago CoDi real de `$1.00 MXN` liquidado vía BanCoppel, webhook verificado, cuenta marcada `pagada` en vivo y CFDI 4.0 timbrado (`XAXX010101000`) con recibo Merkle SHA-256.
- Ver detalle completo en [docs/AVANCE_PROYECTO.md](docs/AVANCE_PROYECTO.md) y [docs/PLAN_DE_TRABAJO.md](docs/PLAN_DE_TRABAJO.md).
