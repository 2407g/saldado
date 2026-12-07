-- Saldado — esquema núcleo (Supabase / Postgres)
-- Aplica en el SQL editor de Supabase. Ver docs/ARQUITECTURA.md §3.
--
-- Principio anti-descalificación: cada negocio cobra con SU propia cuenta de
-- pey (pey_api_key cifrada por negocio). Saldado nunca concentra fondos.

-- ── Negocios (tenants) ──────────────────────────────────────────────
create table if not exists negocios (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null,
  -- Config de cobro PROPIA del negocio (cifrada en la app, no en claro).
  pey_api_key    text,
  pey_webhook_secret text,
  -- Config fiscal para CFDI (Facturapi).
  facturapi_key  text,
  rfc_emisor     text,
  razon_social   text,
  creado_el      timestamptz not null default now()
);

-- ── Cartera: cuentas por cobrar ─────────────────────────────────────
create type estatus_cuenta as enum ('vigente', 'vencida', 'en_cobro', 'pagada', 'cancelada');

create table if not exists cuentas_por_cobrar (
  id             uuid primary key default gen_random_uuid(),
  negocio_id     uuid not null references negocios(id) on delete cascade,
  cliente_nombre text not null,
  cliente_tel    text,
  cliente_email  text,
  concepto       text not null,
  -- Monto en centavos (entero): nunca floats en dinero.
  monto_centavos bigint not null check (monto_centavos > 0),
  vence_el       date,
  estatus        estatus_cuenta not null default 'vencida',
  -- Origen de la cartera (sheet/airtable/supabase) para trazabilidad.
  origen         text default 'manual',
  creado_el      timestamptz not null default now(),
  actualizado_el timestamptz not null default now()
);
create index if not exists idx_cxc_negocio_estatus on cuentas_por_cobrar(negocio_id, estatus);

-- ── Cobros CoDi emitidos (uno o varios por cuenta: parcialidades) ───
create type metodo_codi as enum ('qr', 'pn', 'enlace');
create type estatus_cobro as enum ('creado', 'pagado', 'expirado', 'cancelado');

create table if not exists cobros (
  id                 uuid primary key default gen_random_uuid(),
  cuenta_id          uuid not null references cuentas_por_cobrar(id) on delete cascade,
  negocio_id         uuid not null references negocios(id) on delete cascade,
  -- Id del cobro en pey (QR: `id`; PN: `transactionId`). Se correlaciona con
  -- `payableId` de GET /transaction en el webhook.
  pey_charge_id      text,
  -- ULID de la transacción PAGADA (llega en el webhook; null hasta que paguen).
  pey_transaction_id text unique,
  -- Referencia numérica 1-7 dígitos (respaldo de correlación).
  num_ref            text not null,
  metodo             metodo_codi not null,
  monto_centavos     bigint not null check (monto_centavos > 0),
  estatus            estatus_cobro not null default 'creado',
  qr_payload         text,
  payment_url        text,
  pagado_el          timestamptz,
  creado_el          timestamptz not null default now()
);
create index if not exists idx_cobros_numref on cobros(num_ref);
create index if not exists idx_cobros_charge on cobros(pey_charge_id);

-- ── Planes de pago (parcialidades negociadas por el Cerebro de Cobranza, P1) ─
create table if not exists planes_pago (
  id             uuid primary key default gen_random_uuid(),
  cuenta_id      uuid not null references cuentas_por_cobrar(id) on delete cascade,
  parcialidades  int not null check (parcialidades between 1 and 36),
  monto_parcial_centavos bigint not null,
  acordado_el    timestamptz not null default now()
);

-- ── Facturas CFDI timbradas ─────────────────────────────────────────
create table if not exists facturas (
  id          uuid primary key default gen_random_uuid(),
  cobro_id    uuid not null references cobros(id) on delete cascade,
  uuid_cfdi   text,
  pdf_url     text,
  xml_url     text,
  receptor_rfc text default 'XAXX010101000', -- Público en General por default
  timbrado_el timestamptz not null default now()
);

-- ── Idempotencia de webhooks ────────────────────────────────────────
-- El INSERT es la puerta: una segunda entrega del mismo transaction_id choca
-- (UNIQUE) y no se re-procesa. Mismo patrón que el webhook de Stripe de aurbit-ads.
create table if not exists eventos_webhook (
  transaction_id text primary key,
  tipo_evento    text not null,
  payload        jsonb,
  recibido_el    timestamptz not null default now()
);

-- ── Realtime: el tablero escucha cambios de estatus en vivo ─────────
-- (Habilitar Realtime para estas tablas en el dashboard de Supabase.)
-- alter publication supabase_realtime add table cuentas_por_cobrar, cobros, facturas;
-- Saldado — auditoría, RLS y Realtime. Aplica DESPUÉS de 001.

-- ── Bitácora append-only ────────────────────────────────────────────
create table if not exists logs_auditoria (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid references negocios(id) on delete set null,
  accion     text not null,
  detalle    text,
  meta       jsonb not null default '{}',
  creado_el  timestamptz not null default now()
);
create index if not exists idx_logs_negocio on logs_auditoria(negocio_id, creado_el desc);
-- Sin UPDATE/DELETE desde la app: la bitácora es inmutable (solo INSERT vía service-role).

-- ── Row Level Security ──────────────────────────────────────────────
-- El service-role (backend) puentea RLS; estas políticas protegen el acceso
-- público (anon key) que usa el tablero en vivo. Para la demo, el tablero solo
-- LEE estatus de cuentas/cobros (no datos sensibles) del negocio demo.
alter table cuentas_por_cobrar enable row level security;
alter table cobros             enable row level security;
alter table facturas           enable row level security;
alter table negocios           enable row level security;
alter table logs_auditoria      enable row level security;

-- Lectura pública SOLO de cuentas/cobros (para Realtime del tablero demo).
-- (En producción se restringe por sesión/tenant; para la demo pública se expone
--  la cartera ficticia del negocio demo, sin RFC/CLABE reales.)
drop policy if exists p_cuentas_read on cuentas_por_cobrar;
create policy p_cuentas_read on cuentas_por_cobrar for select to anon using (true);

drop policy if exists p_cobros_read on cobros;
create policy p_cobros_read on cobros for select to anon using (true);

-- negocios, facturas y logs: SIN acceso anon (solo backend service-role).
-- (no se crean políticas para anon → denegado por defecto con RLS activo)

-- ── Realtime: el tablero escucha cambios de estatus en vivo ─────────
alter publication supabase_realtime add table cuentas_por_cobrar;
alter publication supabase_realtime add table cobros;
-- Saldado — datos de demo FICTICIOS (nunca RFC/CLABE reales).
-- Aplica después de 001 y 002. Las llaves de pey/Facturapi del negocio demo se
-- dejan NULL: el backend cae a las variables de entorno (single-tenant demo).

insert into negocios (id, nombre, rfc_emisor, razon_social)
values ('00000000-0000-0000-0000-0000000000a1', 'Taller Mecánico Torres', null, 'TALLER TORRES DEMO')
on conflict (id) do nothing;

insert into cuentas_por_cobrar (id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, vence_el, estatus, origen)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'Juan Pérez',     '+525500000001', 'Afinación mayor',        500,  current_date - 7,  'vencida', 'seed'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', 'María López',    '+525500000002', 'Cambio de balatas',      1200, current_date - 3,  'vencida', 'seed'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a1', 'Carlos Ramírez', '+525500000003', 'Servicio de frenos',     800,  current_date - 1,  'vencida', 'seed')
on conflict (id) do nothing;
-- Montos pequeños (centavos): $5, $12, $8 — para pruebas de pago real mínimo.
