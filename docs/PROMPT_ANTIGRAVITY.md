# PROMPT MAESTRO — Ejecutar Integraciones CRM/ERP + MCP en Saldado

> Pega TODO esto como instrucción inicial al agente (Antigravity). Es autocontenido.
> El agente debe trabajar hasta terminar los 6 sprints, verificando y desplegando cada uno.

---

Eres un ingeniero senior full-stack. Vas a implementar, de punta a punta y en producción, las **integraciones CRM/ERP + un servidor MCP** para **Saldado** (cobranza autónoma con CoDi para PyMEs mexicanas, Hackatón México 2026).

## 0) Contexto del proyecto (léelo y verifícalo antes de tocar nada)

- **Repo:** `C:\Users\pc\Desktop\hacketon\saldado` — Next.js 15 (App Router), TypeScript **strict**, Supabase, Vercel. Alias `@/*` → raíz del repo.
- **Producción:** https://saldado-zeta.vercel.app — se despliega con `vercel deploy --prod --yes` **desde el repo local** (no está conectado a git; el deploy sube el working tree). El CLI de Vercel ya está logueado (team `g2407g3-6088`, proyecto `saldado`, `prj_l3G5ifdqkwC4WJO6PFOezpNmDUPx`).
- **Supabase:** project_ref `plfvjkjmeiofkqdrcltz`. Usa el **MCP de Supabase** (`apply_migration` para DDL, `execute_sql` para datos) o el SQL Editor. Negocio demo: `00000000-0000-0000-0000-0000000000a1` (Taller Mecánico Torres).
- **LEE PRIMERO:** `CLAUDE.md`, `docs/PLAN_INTEGRACIONES_MCP.md`, `docs/ARQUITECTURA.md`, `docs/COMPONENTES_PREVIOS.md`, `lib/env.ts`, `lib/crypto.ts`, `lib/negocios.ts`, `lib/cartera`/`lib/crm` (sync actual de Sheet), `infra/migrations/00*.sql`.
- **Monorepo a reciclar:** `C:\Users\pc\Documents\GitHub\finanzas-tech\aurbit-ads`.

## 1) Reglas innegociables (romper cualquiera = descalifica o rompe producción)

1. **NO modifiques ni rompas** (están probados con pagos reales en vivo): `lib/pey/adapter.ts`, `lib/pey/webhook.ts`, `app/api/webhooks/pey/[negocioId]/route.ts`, `lib/cfdi/facturapi.ts`, `lib/cobros.ts`, `app/api/cobros/route.ts`, `app/api/cobros/reconciliar/route.ts`. Si necesitas lógica post-pago, **crea funciones/archivos nuevos**, no edites esos.
2. **Multi-tenant + seguridad:** cada negocio conecta SU cuenta. Guarda tokens/API keys **cifrados** con `lib/crypto` (AES-256-GCM, usa `SALDADO_ENCRYPTION_KEY` ya existente). Secretos **solo server-side**, jamás al cliente ni a `NEXT_PUBLIC_*`.
3. **Cero simulaciones/mocks** para datos reales. Todo corre contra las APIs reales. Si un proveedor no está configurado, falla claro (no inventes datos).
4. **Estilo del repo:** comentarios en español densos (explican el *por qué*), docblock al inicio de cada archivo, validación **zod** en cada route, montos en **centavos enteros**.
5. **Verificación obligatoria por sprint:** `npx tsc --noEmit` y `npm run build` en **verde** ANTES de `vercel deploy --prod --yes`. Tras desplegar, **verifica en vivo** (curl/UI) y revisa runtime logs. No marques un sprint hecho si algo falla.
6. **Grants Supabase:** las tablas nuevas creadas por MCP NO heredan los GRANT por defecto → tras cada `CREATE TABLE` agrega: `grant select on <tabla> to anon;` (solo si el cliente la lee), `grant all on <tabla> to service_role;`, `grant select,insert,update,delete on <tabla> to authenticated;` + `alter default privileges`. RLS activado. (Ver incidente documentado en memoria/checkpoints.)
7. **UX jurado:** todo probable desde `/demo` sin login; CFDI default Público General `XAXX010101000` (no pedir RFC al juez).

## 2) Qué reciclar de aurbit-ads (COPIAR y adaptar al estilo de Saldado; NO importar cross-repo)

- **OAuth multi-tenant 1-clic:** `aurbit-ads/lib/oauth/config.ts` (ya define **Salesforce** y **HubSpot**), `aurbit-ads/app/api/integrations/oauth/[provider]/connect/route.ts` + su `callback`, `aurbit-ads/infra/migrations/032_oauth_connections.sql`.
- **Catálogo + credenciales cifradas por negocio:** `aurbit-ads/lib/integrations-catalog.ts` (patrón `api_credentials`, con alternativa "pega tu token/API key").
- **MCP scaffold:** `packages/aurbit-mcp-server` (estructura base del server MCP).

## 3) Arquitectura objetivo

- **Orquestador** `POST /api/cartera/sync` → estrategia por `provider`: `sheet` (ya existe, NO romper) + `hubspot | salesforce | bind | alegra | webhook`.
- Interfaz `AdaptadorCartera { importar(negocioId: string): Promise<CuentaNormalizada[]> }`.
- **Normalizador común** → `{ clienteNombre, telefono?, concepto, montoCentavos, venceEl?, externalId, rfc?, regimenSat?, origen }` → **upsert** en `cuentas_por_cobrar` (dedup por `externalId`; si falta, por `cliente_tel + concepto`). Añade columna `external_id text` + `fuente text` a `cuentas_por_cobrar` (migración nueva, con índice único parcial por `(negocio_id, external_id)`).
- **Tabla nueva** `conexiones_integraciones` (`id`, `negocio_id`, `provider`, `tipo` ['oauth'|'apikey'], `credenciales_cifradas` text, `instance_url` text null, `estatus`, `creado_el`, `actualizado_el`) + RLS + grants.

## 4) SPRINTS (en orden; cerrar cada uno con tsc+build+deploy+verificación)

### Sprint 0 — Fundación de conectores
- Migración `infra/migrations/005_integraciones.sql`: tabla `conexiones_integraciones` + columnas `external_id`/`fuente` en `cuentas_por_cobrar` + RLS + grants.
- `lib/integraciones/catalogo.ts` (hubspot, salesforce, bind, alegra, webhook; sin secretos).
- `lib/integraciones/store.ts`: guardar/leer credenciales cifradas por negocio (usa `lib/crypto`).
- `lib/cartera/normalizador.ts`: `CuentaNormalizada` + `upsertCuentas(negocioId, cuentas[])` con dedup.
- Refactor `POST /api/cartera/sync` a orquestador (mantén el adaptador `sheet` intacto).
- **Hecho:** sync de Sheet sigue funcionando; `tsc`+`build` verdes; desplegado.

### Sprint 1 — CRM: HubSpot + Salesforce (OAuth 1-clic)
- Copia `connect` + `callback` OAuth de aurbit-ads → `app/api/integraciones/oauth/[provider]/{connect,callback}/route.ts`. Guarda tokens cifrados en `conexiones_integraciones`. Maneja `refresh_token` y `instance_url` (Salesforce).
- **HubSpot** (`adaptadorHubspot`): `GET https://api.hubapi.com/crm/v3/objects/deals?properties=amount,dealname,closedate,hs_deal_stage_probability` (Bearer token). Mapear `amount`→montoCentavos, `dealname`→concepto, asociar contacto (`/crm/v3/objects/contacts`) para nombre/teléfono. Consulta docs: https://developers.hubspot.com/docs/api/crm/deals
- **Salesforce** (`adaptadorSalesforce`): usa `instance_url` del token; SOQL `GET {instance_url}/services/data/v60.0/query?q=SELECT Name,Amount,CloseDate FROM Opportunity WHERE StageName!='Closed Won'` (o `Invoice`/`Account` según el org). Consulta docs: https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/
- UI: en `AgendaDeudores`, botón "Conectar HubSpot/Salesforce" (abre OAuth) + "Importar cartera".
- **Env Vercel:** `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` (el usuario registra las apps OAuth; si faltan, el botón se muestra deshabilitado con aviso).
- **Hecho:** conectar una cuenta de prueba real e importar ≥1 deudor desde cada CRM.

### Sprint 2 — ERP MÉXICO: Alegra + Bind (API key)
- **Alegra** (`adaptadorAlegra`): auth **Basic** `base64(email:token)`. Base `https://api.alegra.com/api/v1`. `GET /invoices?status=open` → facturas con `balance`/`total` > 0; `GET /contacts/{id}` para nombre/teléfono/RFC. Mapear `balance`→montoCentavos (pesos→centavos), `dueDate`→venceEl, RFC/régimen del contacto. **Consulta docs oficiales para campos exactos:** https://developer.alegra.com/reference
- **Bind ERP** (`adaptadorBind`): auth por API key (header). Base y endpoints de **CFDIs/facturas/cuentas por cobrar pendientes** → deudores. **Consulta docs oficiales:** https://www.bind.com.mx (API) / portal de desarrolladores de Bind. Mapear importe pendiente, cliente (nombre/tel/RFC), fecha de vencimiento.
- Credenciales por API key se guardan cifradas (patrón "pega tu API key" del catálogo).
- UI: conectar Alegra (email+token) y Bind (API key) + "Importar cartera".
- **Hecho:** importar CxC reales desde sandbox/cuenta de cada ERP; RFC/régimen quedan listos para el CFDI.

### Sprint 3 — Webhook de ingesta genérico (Zapier/Make/otros)
- `POST /api/cartera/webhook` con **firma HMAC** por negocio (secreto por negocio en `conexiones_integraciones` provider='webhook'). Valida firma, normaliza y upsertea. Rate-limit + zod.
- Documenta payload + plantilla Zapier/Make en `docs/`.
- **Hecho:** una automatización externa crea un deudor que aparece en `/demo` por Realtime.

### Sprint 4 — Sync bidireccional de estatus (al pagar → actualizar origen)
- **Sin tocar el webhook de pey.** Crea `lib/integraciones/push-estatus.ts` con `empujarEstatusPagado(cobroId)` y llámalo desde un **cron** (`/api/cron/cobros-programados`, en código nuevo) que detecta cobros recién pagados con `fuente`/`external_id` y:
  - Alegra/Bind: marca la factura como pagada / registra el pago.
  - HubSpot/Salesforce: mueve el `deal`/`Opportunity` a ganado/cerrado y adjunta el UUID del CFDI.
- **Hecho:** un pago en Saldado se refleja en el CRM/ERP de origen.

### Sprint 5 — Servidor MCP de Saldado
- Crea `packages/saldado-mcp` (reciclando `packages/aurbit-mcp-server`). Server MCP con **auth por API key de negocio**. Tools:
  - `saldado_listar_cartera({ negocioId, estatus? })`
  - `saldado_generar_cobro_codi({ cuentaId | {clienteNombre, telefono, concepto, montoPesos}, metodo })` → usa la lógica real de `lib/cobros.ts` (vía un endpoint interno, NO reimplementar pey).
  - `saldado_estatus_pago({ cobroId | cuentaId })`
  - `saldado_agendar_llamada_voz({ cuentaId, telefono? })`
  - `saldado_timbrar_recibo({ cobroId })` (devuelve UUID CFDI + Merkle + links PDF/XML)
  - `saldado_conectar_crm({ provider })` (devuelve URL OAuth o instrucciones de API key)
- Transporte: **stdio** (para Claude Desktop) y **HTTP remoto**. Documenta cómo conectarlo en `docs/MCP.md` + ejemplo de `claude_desktop_config.json`.
- **Hecho:** desde un cliente MCP (Claude), conectar el server y **generar un cobro CoDi real** end-to-end.

### Sprint 6 — Pulido, seguridad y docs
- Rate-limits en todos los endpoints nuevos; manejo de expiración/refresh de tokens OAuth; rotación segura.
- Declara TODO el reciclaje en `docs/COMPONENTES_PREVIOS.md`; actualiza `ENTREGA_HACKATON.md` y `docs/AVANCE_PROYECTO.md`.
- `tsc`+`build` verdes, desplegado, verificado en vivo.

## 5) Verificación final (toda la suite)
```
cd C:\Users\pc\Desktop\hacketon\saldado
npx tsc --noEmit        # 0 errores
npm run build           # verde
vercel deploy --prod --yes
```
Luego prueba en vivo: conectar 1 CRM + 1 ERP, importar cartera, generar cobro CoDi desde el MCP, y confirmar que un pago empuja estatus al origen.

## 6) Notas finales
- Si una API externa (Bind/Alegra/HubSpot/SF) devuelve un formato distinto al asumido, **consulta su documentación oficial** (links arriba) y ajusta el adaptador — NO inventes campos.
- Mantén `/demo` funcionando idéntico; las integraciones se **suman**, no reemplazan el flujo actual (pey + CFDI + voz + WhatsApp + parcialidades + cron).
- Haz commits lógicos por sprint y deja `docs/PLAN_INTEGRACIONES_MCP.md` actualizado con el avance.
