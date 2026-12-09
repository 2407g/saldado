# Análisis + arranque del plan "Pix Automático de México con CoDi" (2026-12-09)

Análisis del plan por sprints de Muse (`plan-sprints-pix-automatico-mexico.md`) y
registro del primer bloque ya construido. Visión aprobada por German y Muse.

## Veredicto
Visión y encuadre comercial excelentes. Correcciones aplicadas al plan:

### Ya estaba hecho (no re-trabajar)
- **Sprint 0 (build `server-only`)**: resuelto y desplegado (`e84c3f2`/`d562493`).
  El archivo real es `lib/messaging/mensajes.ts` (el plan decía `errores-envio.ts`).
- **Migración `007`**: aplicada en Supabase.
- **Rail CoDi (Sprint 2)**: ya existe y probado con pesos reales (`lib/pey/*`,
  `lib/cobros.ts`), no es greenfield. Sprint 2 es endurecer, no construir.
- **OCR (Sprint 5)**: ya hace línea TOTAL literal + 2ª pasada ciega + disputa ≤50;
  hoy se arregló además la subida en móvil (HEIC + input visually-hidden).

### Decisiones abiertas (de German / verificar con pey)
1. **¿CoDi permite débito recurrente REAL sin aprobación por cobro?** CoDi hoy
   exige que el titular apruebe cada cobro en su app. Lo construido es **cobro
   recurrente ASISTIDO** (auto-genera + avisa; el cliente aprueba en un toque),
   demostrable ya. Si pey confirma mandato real, es una mejora encima.
2. **Fecha límite del hackatón**: el plan/bitácora dicen **15 dic**; la memoria
   decía 10/12 dic. **Confirmar en pey.build.**
3. **No reescribir el core probado** (webhook pey / CFDI) antes del hackatón.

## Bloque construido hoy — Sprint 3 (fundación): mandato de cobro recurrente
Todo **aditivo**, sin tocar `lib/pey`, `lib/cfdi` ni el webhook.

- **`infra/migrations/008_autorizaciones_recurrentes.sql`** (APLICADA): tabla
  `autorizaciones_recurrentes` = mandato revocable con consentimiento auditado,
  día de cobro fijo (1-28), tope de monto (anti-abuso), RLS + grants.
- **`lib/cobranza/autorizaciones.ts`**: crear / revocar / listar / listar vencidas
  hoy / avanzar al mes siguiente. Teléfono cifrado (`phone-crypto`). Degrada sin
  romper si la migración no está.
- **`lib/dates-mx.ts`**: `primerCobroMxIso` y `proximoCobroMxIso` (zona MX, día
  acotado a 28). Con pruebas (`tests/autorizaciones-recurrentes.test.ts`).
- **`lib/cobranza/scheduler.ts` — Paso D**: por cada mandato activo vencido hoy,
  crea la cuenta del mes, emite CoDi real (`emitirCobroCodi`), avisa por
  WhatsApp/SMS (`sendProactivo`, con instrucción "responde BAJA") y avanza el
  próximo cobro un mes. El webhook de pey marca pagado + timbra CFDI igual que
  siempre. Respeta `dryRun`, `maxAcciones` y el tope de monto.
- **API**: `POST /api/autorizaciones` (crear, consentimiento obligatorio),
  `GET /api/autorizaciones` (listar), `POST /api/autorizaciones/[id]/revocar`.
  Postura demo (R14): sin `DEMO_ADMIN_KEY` la mutación es efímera (`sessionOnly`);
  con admin persiste y el cron la ejecuta.

### Cómo demostrarlo
1. Crear un mandato (admin): `POST /api/autorizaciones` con `consentimiento:true`,
   `montoPesos`, `diaCobro`, `telefono`.
2. Forzar el ciclo: `POST /api/cron/cobros-programados {dryRun:false}` (admin) →
   genera el cobro CoDi del mes + aviso; `resumen.recurrentesCobradas` lo refleja.
3. Pagar → webhook → cuenta `pagada` + CFDI. Próximo mes vuelve solo.

## Pendiente del bloque (siguiente iteración)
- UI en `/demo` para crear/ver/revocar mandatos (panel "Cobro recurrente").
- Captura de consentimiento por link público `/autorizar/[token]` (HMAC, reuso
  de `consent-token.ts`) para el flujo "el cliente autoriza por WhatsApp".
- Cadencia/voz portada (Sprint 4), multi-tenant/planes (Sprint 6) = post-hackatón.
