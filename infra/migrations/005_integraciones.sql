-- Saldado — Integraciones CRM/ERP multi-tenant, Webhook HMAC y Servidor MCP.
-- Aplica en Supabase SQL Editor; la app también opera en modo dual vía
-- logs_auditoria si esta migración todavía no se ejecuta en el proyecto remoto.

create table if not exists conexiones_integraciones (
  id                    uuid primary key default gen_random_uuid(),
  negocio_id            uuid not null references negocios(id) on delete cascade,
  provider              text not null check (provider in ('hubspot', 'salesforce', 'alegra', 'bind', 'webhook', 'mcp')),
  tipo                  text not null check (tipo in ('oauth', 'apikey')),
  credenciales_cifradas text not null,
  instance_url          text,
  account_label         text,
  estatus               text not null default 'activa' check (estatus in ('activa', 'desconectada', 'error')),
  creado_el             timestamptz not null default now(),
  actualizado_el        timestamptz not null default now(),
  unique (negocio_id, provider)
);

alter table cuentas_por_cobrar add column if not exists external_id text;
alter table cuentas_por_cobrar add column if not exists fuente text;

create unique index if not exists idx_cxc_negocio_external_id
  on cuentas_por_cobrar(negocio_id, external_id)
  where external_id is not null;

alter table conexiones_integraciones enable row level security;

grant all on table conexiones_integraciones to service_role;
grant select, insert, update, delete on table conexiones_integraciones to authenticated;
alter default privileges in schema public grant all on tables to service_role;
