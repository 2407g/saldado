# Runbook de demo + textos de entrega

## URL pública de producción

- **Tablero demo (sin login):** `https://saldado-zeta.vercel.app/demo`
- **Monto demo:** `$1.00 MXN` (cobro CoDi real en producción vía API de `pey`).

## Guion del video (≤3 min)

1. **(0:00–0:20) El dolor.** Tablero de "Taller Mecánico Torres" en `https://saldado-zeta.vercel.app/demo`: cuentas vencidas y KPI de ahorro en comisiones (`CoDi 0%` vs tarjeta `4.176%`).
2. **(0:20–0:55) Negociación + cobro CoDi.** Se selecciona una cuenta de `$1.00 MXN` (o se pulsa `+ Crear cuenta demo ($1.00)`), se muestra el **Cerebro IA** negociando parcialidades/pronto pago y se genera el cobro CoDi real (`QR`, `Push` o `Enlace /pagar/[id]`).
3. **(0:55–1:40) El pago real en producción.** Se escanea el QR desde una app bancaria mexicana (ej. BanCoppel) y se autoriza `$1.00 MXN`. En split-screen, **sin recargar**, la cuenta salta a `PAGADO ✓` vía webhook real + Supabase Realtime.
4. **(1:40–2:25) Reacción autónoma.** Se muestra el **UUID real de CFDI 4.0** (Facturapi), la descarga directa de **PDF/XML** y la verificación criptográfica del **Merkle Root (SHA-256 TS puro)**.
5. **(2:25–3:00) Cierre.** Sync de cartera desde Google Sheet + recordatorio de Voz IA controlado. "De una factura vencida a cobrada y facturada, sin humanos."

## Instrucciones de prueba para el jurado (≤1000 palabras)

1. Abre la URL pública: `https://saldado-zeta.vercel.app/demo` (sin login).
2. Si no ves cuentas vencidas disponibles de `$1.00`, pulsa **"+ Crear cuenta demo ($1.00)"** para generar una cuenta lista para probar sin borrar el historial.
3. Elige el método CoDi en el panel derecho: **QR CoDi**, **Push CoDi (10 dígitos)** o **Enlace de pago** (`/pagar/[cobroId]`), o prueba la pestaña **Cerebro IA** para negociar parcialidades antes de cobrar.
4. Opcionalmente activa **"Quiero factura con mi RFC"**; si lo dejas apagado, timbra automático a **Público en General (`XAXX010101000`)** sin pedir datos fiscales.
5. Paga **`$1.00 MXN`** desde tu app bancaria mexicana con CoDi.
6. En cuanto tu banco liquida, el webhook de `pey` actualiza la cuenta a **PAGADO ✓** en tiempo real y muestra el **UUID CFDI**, botones de **PDF/XML** y el botón **"Verificar integridad"** (Merkle SHA-256).

**Nota de ambiente:** El cobro CoDi corre en **producción real** (`https://api.pey.mx`). El timbrado CFDI 4.0 corre con llave de prueba de Facturapi para la demo.

> Ver el documento consolidado de entrega en [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
