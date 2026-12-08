# Webhook de Ingesta Genérico — Zapier / Make / n8n

> Endpoint en producción: **`POST https://saldado-zeta.vercel.app/api/cartera/webhook`**

Permite inyectar cuentas por cobrar desde cualquier flujo de **Zapier**, **Make**, **n8n** o ERP personalizado en tiempo real (aparecen al instante en `/demo` vía Supabase Realtime).

---

## 1. Obtener tu secreto HMAC

1. Abre https://saldado-zeta.vercel.app/demo y haz clic en **"Conectar CRM / ERP / MCP"**.
2. En la tarjeta **Webhook Zapier / Make**, pulsa **"Generar secreto HMAC"**.
3. Copia el secreto hexadecimal mostrado una sola vez (`secret`).

---

## 2. Cabeceras obligatorias

| Cabecera | Valor |
|---|---|
| `Content-Type` | `application/json` |
| `x-saldado-signature` | `sha256=<HMAC_SHA256_HEX(secret, rawBody)>` (o hex puro) |
| `x-saldado-negocio-id` | *(opcional)* UUID del negocio; por defecto usa Taller Mecánico Torres (`00000000-0000-0000-0000-0000000000a1`) |

---

## 3. Esquema JSON (cuenta única o lote hasta 25)

```json
{
  "clienteNombre": "Comercializadora Maya SA",
  "telefono": "5512345678",
  "concepto": "Factura F-2041",
  "montoPesos": 1450.00,
  "venceEl": "2026-12-20",
  "externalId": "INV-2041",
  "rfc": "CMA200101AB1",
  "regimenSat": "601",
  "origen": "zapier"
}
```

También acepta lote: `{ "cuentas": [ { ... }, { ... } ] }` o `montoCentavos` (entero).

---

## 4. Ejemplo de firma en Node.js / Zapier Code Step

```js
import crypto from "node:crypto";

const rawBody = JSON.stringify({
  clienteNombre: "Comercializadora Maya",
  telefono: "5512345678",
  concepto: "Factura F-2041",
  montoPesos: 1.0,
  externalId: "ZAP-2041"
});

const signature = crypto
  .createHmac("sha256", process.env.SALDADO_WEBHOOK_SECRET)
  .update(rawBody, "utf8")
  .digest("hex");

await fetch("https://saldado-zeta.vercel.app/api/cartera/webhook", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-saldado-signature": `sha256=${signature}`
  },
  body: rawBody
});
```
