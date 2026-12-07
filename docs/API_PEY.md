# Referencia — API de pey (CoDi)

> Confirmado contra el OpenAPI de `docs.pey.mx` el 2026-12-07.

## Confirmado (OpenAPI) — úsalo como verdad

- **Montos en PESOS** (MXN, admite decimales). 5 = $5.00. (No centavos.)
- **Crear QR** `POST /codi/qr` body `{ amount, concept(≤40), numRef(1-7 dígitos), expiration(≥360 s), generateImage?, bankAccountId?, metadata? }` → respuesta `{ id, qrString, qrImage? }`. El **`id`** es el identificador del QR (correlación).
- **Crear push** `POST /codi/pn` body `{ amount, phoneNumber(10 díg), concept, numRef, expiration, metadata? }` → `{ transactionId, codiId }`.
- **Consultar** `GET /transaction/{id}` (id = ULID) → `{ status: "PENDING"|"PAID", amount, paymentMethod, payableType, payableId, datePaid }`. **`payableId` == el `id` del QR** → así se correlaciona el pago con el cobro creado.
- **Webhook**: eventos `codi.qr.payment_received` / `codi.pn.payment_received`, firma **Standard Webhooks** (`webhook-id/timestamp/signature`, `v1,<firma>`). El payload del webhook no está en el OpenAPI; por eso confirmamos con `GET /transaction/{id}` y correlacionamos por `payableId`/`numRef`.

## Estado de la cuenta (verificado en vivo 2026-12-07)

- **Producción activa (`sk_live_…`)**: vinculada a la cuenta de prueba oficial de `docs.pey.mx` (CLABE `012180015826225713`, Ramón Orraca Lascurain — activación inmediata sin esperar los 5 días hábiles de Banxico). `POST https://api.pey.mx/codi/qr` devuelve **201 Created** con `{ id, qrString }` real de Banxico.
- **Webhook**: configurado en `portal.pey.mx` apuntando a `/api/webhooks/pey/<negocioId>` con firma Standard Webhooks (`PEY_WEBHOOK_SECRET`). El payload de `codi.qr.payment_received` incluye `codiQrId`, `transactionId` y `numRef`, todos soportados por nuestro correlacionador.
- **Nota de pruebas**: los pagos reales a la CLABE de prueba de pey no se devuelven; usar montos pequeños (p.ej. `$0.01`–`$1.00 MXN`).

## Base URL y ambientes

| Ambiente | API | Portal |
|---|---|---|
| **Producción** | `https://api.pey.mx` | `https://portal.pey.mx` |
| Sandbox | "Próximamente" | — |

> Implicación: para el hackatón el cobro CoDi debe ir **en producción** (dinero real). Requiere persona física con actividad empresarial o moral + CLABE validada por pey.

## Autenticación

```
Authorization: Bearer <PEY_API_KEY>
```
La API key se genera en `portal.pey.mx` → Developers.

## Crear cobro CoDi — QR

```
POST https://api.pey.mx/codi/qr
Authorization: Bearer <key>
Content-Type: application/json

{
  "amount": 150,          // monto en MXN
  "concept": "Saldo cuenta #12345",
  "expiration": 600,      // segundos
  "numRef": "12345"       // referencia numérica (usar para mapear la cuenta)
}
```
Respuesta: incluye el payload/imagen del QR y un identificador de transacción (confirmar nombres de campos en la respuesta real).

## Crear cobro CoDi — Notificación Push

```
POST https://api.pey.mx/codi/pn      # confirmar ruta exacta en el portal
```
Campos similares (monto, concepto, referencia) + el teléfono/identificador del pagador para disparar la notificación a su app bancaria.

> Para WhatsApp: se usa **push** o un **enlace de pago** (el QR no se escanea en el mismo teléfono). El QR queda para la vista web/mostrador del split-screen.

## Consultar transacción (recomendado antes de dar por bueno el pago)

```
GET https://api.pey.mx/transaction/{id}     # confirmar ruta exacta
```
Buena práctica: nunca confiar ciegamente en el webhook; confirmar el estado con esta consulta antes de registrar el pago.

## Webhooks

**Eventos:**
- `codi.qr.payment_received` — pago por QR recibido.
- `codi.pn.payment_received` — pago por push recibido.

**Payload (ejemplo):**
```json
{
  "amount": 150,
  "concept": "Saldo cuenta #12345",
  "datePaid": 1790724818,
  "transactionId": "01HXYZTXN1234567890RSTUVWX"
}
```

**Verificación de firma — Standard Webhooks** (https://www.standardwebhooks.com):
Headers entrantes:
- `webhook-id`
- `webhook-timestamp`
- `webhook-signature`

Algoritmo: `HMAC-SHA256` sobre `"{webhook-id}.{webhook-timestamp}.{raw-body}"`, con el secreto `PEY_WEBHOOK_SECRET` (base64, suele venir con prefijo `whsec_`). Se compara en base64 contra cada firma de `webhook-signature` (puede traer varias, formato `v1,<firma>`). Rechazar si el timestamp está fuera de una ventana (p.ej. ±5 min) para evitar replay.

Implementación en `lib/pey/webhook.ts`.

## Configuración del webhook

En el portal de pey: crear API Key → crear webhook con la URL pública (`https://<app>/api/webhooks/pey/<negocioId>`) → copiar el secreto a `PEY_WEBHOOK_SECRET`.
