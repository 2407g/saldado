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
