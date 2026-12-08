-- Saldado — Política de cobranza editable y seguimientos/callbacks autónomos.
-- Aplica en Supabase SQL Editor; la app también opera en modo dual vía logs_auditoria
-- si esta migración todavía no se ejecuta en el proyecto remoto.

alter table negocios add column if not exists politica_cobranza jsonb;

create table if not exists seguimientos_programados (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null references negocios(id) on delete cascade,
  cuenta_id       uuid not null references cuentas_por_cobrar(id) on delete cascade,
  tipo            text not null default 'callback' check (tipo in ('callback', 'cuota')),
  canal           text not null default 'voz' check (canal in ('voz', 'whatsapp')),
  programado_para timestamptz not null,
  motivo          text,
  cuota_numero    int,
  monto_centavos  bigint,
  telefono        text,
  estatus         text not null default 'pendiente' check (estatus in ('pendiente', 'ejecutado', 'cancelado', 'error')),
  resultado       text,
  creado_el       timestamptz not null default now(),
  ejecutado_el    timestamptz
);

create index if not exists idx_seguimientos_pendientes
  on seguimientos_programados(negocio_id, estatus, programado_para);

alter table seguimientos_programados enable row level security;

grant all on table seguimientos_programados to service_role;
grant select, insert, update, delete on table seguimientos_programados to authenticated;
