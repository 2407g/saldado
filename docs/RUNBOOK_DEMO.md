# Runbook de demo + textos de entrega

## URLs públicas de producción

- **Landing editorial:** `https://saldado-zeta.vercel.app`
- **Tablero demo en vivo (sin login):** `https://saldado-zeta.vercel.app/demo`
- **Monto demo:** `$1.00 MXN` (cobro CoDi real en producción vía API de `pey`, soporta abonos parciales como `$0.30 MXN`).

## Guion del video (≤3 min)

1. **(0:00–0:25) Landing y el problema.** Presenta `https://saldado-zeta.vercel.app`: cartera vencida de PyMEs mexicanas y comparativa `CoDi 0%` vs `4.176%` tarjeta. Pasa a `/demo` (*Taller Mecánico Torres*).
2. **(0:25–1:15) Modo Piloto + Voz IA en vivo.** Ingresa un teléfono en **Modo Piloto Automático** para lanzar cuenta de `$1.00 MXN` y llamada real con **Vapi** (español mexicano). Negocia parcialidades y dispara Push CoDi en vivo (o prueba reagendar *"llámame en 15 días"*).
3. **(1:15–2:10) Pago parcial real + confirmación verbal + Realtime.** Autoriza `$0.30 MXN` desde la app bancaria. El agente confirma el pago en llamada y dicta las próximas fechas pendientes. En `/demo`, Supabase Realtime actualiza el saldo (`$0.70` restante) y marca Cuota 1 pagada sin recargar.
4. **(2:10–2:45) CFDI 4.0 + Merkle + Política & Cron autónomo.** Descarga **PDF/XML CFDI 4.0**, valida el **Merkle Root SHA-256**, abre **Configurar política / Cron** y ejecuta **Simular barrido ahora** mostrando las cuotas futuras `2..N`.
5. **(2:45–3:00) Cierre.** Arquitectura sin concentración de fondos (cada PyME con su llave de pey): *"De factura vencida a cobrada en parcialidades, facturada y auditada — sin humanos."*

## Instrucciones rápidas para el jurado

1. Abre `https://saldado-zeta.vercel.app/demo` (sin login).
2. Usa **Modo Piloto Automático** con tu celular (10 dígitos) para vivir la llamada de Voz IA + cobro CoDi de `$1.00 MXN`, o elige cualquier cuenta de la **Agenda de deudores** / pulsa **"+ Prueba $1.00"**.
3. En el expediente derecho puedes cobrar por **QR CoDi**, **Push CoDi**, **Enlace (`/pagar/[cobroId]`)**, **Llamar con Voz IA**, **Enviar WhatsApp / SMS** o negociar en el **Simulador Chat IA** (incluyendo *"Hoy no tengo dinero, llámame en 15 días"*).
4. En **"Configurar política / Cron"** puedes ajustar límites de parcialidades/frecuencia y simular el barrido diario autónomo de cuotas futuras `2..N`.
5. Al autorizar cualquier monto en tu banco, el webhook de `pey` actualiza saldo, cuotas, **CFDI 4.0** (a `XAXX010101000` por defecto o RFC opcional) y **Merkle Root** en tiempo real.

> Ver el documento oficial consolidado en [`ENTREGA_HACKATON.md`](../ENTREGA_HACKATON.md).
