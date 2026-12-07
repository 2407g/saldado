# Arquitectura — Saldado

> Última actualización: 2026-12-07

## 0. Principio rector

Un solo chasis (Next.js + Supabase, un deploy), componiendo motores que **ya existen** en el monorepo Aurbit + **lo nuevo del hackatón** (adaptador pey + webhook + cerebro de cobranza). Nada de pegar stacks distintos.

Tres capas:
1. **Chasis** (nuevo, limpio): este repo `saldado`.
2. **Motores reciclados** (declarados como componentes previos → ver [COMPONENTES_PREVIOS.md](COMPONENTES_PREVIOS.md)).
3. **Lo 100% nuevo**: integración pey/CoDi, webhook, cerebro de cobranza, UI/identidad Saldado.

---

## 1. Flujo end-to-end

```mermaid
flowchart TD
    CRM["Cartera vencida<br/>(Google Sheet / Airtable / Supabase)"] --> BRAIN
    BRAIN["Cerebro de Cobranza (IA)<br/>prioriza · elige canal/tono · negocia parcialidades"] --> CONTACT
    CONTACT["Contacto<br/>chat web (juez) · WhatsApp · voz (P2)"] --> CHARGE
    CHARGE["Adaptador pey<br/>POST /codi/qr o /codi/pn"] --> PAY["Cliente paga con su app bancaria (CoDi, producción real)"]
    PAY -->|"webhook codi.*.payment_received"| WH["/api/webhooks/pey/[negocioId]"]
    WH -->|verifica firma Standard Webhooks| VERIFY{"firma válida<br/>+ idempotente?"}
    VERIFY -->|sí| REACT["Reacción autónoma"]
    REACT --> PAID["cuenta → PAGADO (Supabase Realtime → tablero en vivo)"]
    REACT --> CFDI["timbra CFDI 4.0 (Facturapi) → PDF/XML"]
    REACT --> AUDIT["recibo verificable (hash Merkle)"]
    REACT --> STOP["detiene recordatorios / cierra cuenta"]
```

**Momento wow (demo):** cuando cae el webhook, el tablero salta `VENCIDO → PAGADO` en vivo y aparece el CFDI — sin que nadie toque el teclado.

---

## 2. Mapa de carpetas

```
saldado/
├── app/
│   ├── demo/                      # [NUEVO] pantalla pública split-screen (el juez prueba aquí)
│   ├── dashboard/                 # [NUEVO] tablero de cartera (negocio)
│   └── api/
│       ├── cobros/route.ts        # [NUEVO] crea un Mensaje de Cobro CoDi (QR/push) vía pey
│       ├── webhooks/pey/[negocioId]/route.ts  # [NUEVO] recibe y verifica el webhook de pey → reacciona
│       ├── cobranza/route.ts      # [NUEVO] cerebro: decide a quién/cuánto/cómo cobrar (P1)
│       └── cfdi/route.ts          # timbrado CFDI (adapta facturacion/timbrar de aurbit-ads)
├── lib/
│   ├── pey/                       # [NUEVO] adaptador pey: types, adapter, verificación de firma
│   │   ├── types.ts
│   │   ├── adapter.ts             # createQrCharge / createPushCharge / getTransaction
│   │   └── webhook.ts             # verifyStandardWebhook (HMAC-SHA256)
│   ├── cobranza/                  # [NUEVO] cerebro de cobranza (sobre el text-agent reciclado)
│   ├── cfdi/                      # adaptador Facturapi (default Público en General XAXX010101000)
│   ├── crm/                       # conector de cartera (Sheet/Airtable/Supabase) — nodos reciclados
│   ├── audit/                     # recibo verificable (ReasoningAuditEngine reciclado)
│   └── supabase-admin.ts          # cliente service-role
├── infra/
│   ├── migrations/                # SQL de tablas
│   └── seed/                      # datos demo (cartera vencida de ejemplo)
├── components/                    # UI compartida
└── docs/
```

---

## 3. Modelo de datos (Supabase)

Ver `infra/migrations/001_saldado_core.sql`. Tablas núcleo:

| Tabla | Rol |
|---|---|
| `negocios` | cada negocio con SU propia config de pey (api_key cifrada) y fiscal. **Clave anti-descalificación:** cada negocio cobra con su propia cuenta; Saldado nunca concentra fondos. |
| `cuentas_por_cobrar` | la cartera: cliente, monto, vencimiento, estatus (`vencida`/`en_cobro`/`pagada`). |
| `cobros` | cada Mensaje de Cobro CoDi emitido: `pey_transaction_id`, método (`qr`/`pn`), monto, estatus. |
| `planes_pago` | parcialidades negociadas por el cerebro (P1). |
| `facturas` | CFDI timbrados (UUID, PDF/XML url). |
| `eventos_webhook` | **idempotencia**: `transaction_id` UNIQUE → una segunda entrega del mismo evento no re-procesa (patrón tomado del webhook de Stripe de aurbit-ads). |

---

## 4. El webhook (corazón de la "reacción")

`POST /api/webhooks/pey/[negocioId]`:
1. Lee el body **crudo** (necesario para verificar firma).
2. Verifica la firma **Standard Webhooks** (`webhook-id`, `webhook-timestamp`, `webhook-signature`) con `PEY_WEBHOOK_SECRET` → si falla, 400.
3. **Idempotencia atómica**: INSERT en `eventos_webhook(transaction_id)`; si choca (UNIQUE), responde `200 {idempotent:true}`.
4. (Recomendado) Confirma contra `GET /transaction/{id}` antes de dar por bueno el pago.
5. **Reacciona**: marca `cuentas_por_cobrar → pagada`, dispara CFDI, recibo verificable y cierre. Supabase Realtime empuja el cambio al tablero.

Patrón idéntico al de `aurbit-ads/app/api/webhooks/stripe/lead/[negocioId]/route.ts`, cambiando el emisor a pey.

---

## 5. Seguridad / cumplimiento

- Cobro **directo** negocio→cliente; cero concentración/dispersión de terceros; cero cripto. Ver [REGLAS_HACKATON.md](REGLAS_HACKATON.md).
- API keys de pey/Facturapi **server-side** (cifradas), nunca al cliente.
- CoDi corre **100% en producción**; Facturapi puede correr en prueba (declarado en la entrega).
