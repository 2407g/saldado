-- 008_autorizaciones_recurrentes.sql — Mandato de cobro recurrente ("Pix Automático MX" con CoDi).
--
-- Autorización del cliente, REVOCABLE y AUDITADA: habilita al negocio a generar
-- un cobro CoDi mensual de forma autónoma. OJO: NO es débito automático —
-- CoDi exige que el cliente apruebe cada cobro en su app bancaria. Esto
-- automatiza la GENERACIÓN del cobro + el aviso, con consentimiento guardado,
-- día fijo y tope de monto (anti-abuso / LFPDPPP). Cada ciclo crea una
-- cuenta_por_cobrar nueva (la mensualidad del mes); el webhook de pey marca
-- pagado y timbra CFDI igual que siempre (sin cambios en el core).
--
-- Aplicar en Supabase SQL Editor (proyecto plfvjkjmeiofkqdrcltz).

create table if not exists autorizaciones_recurrentes (
  id                   uuid primary key default gen_random_uuid(),
  negocio_id           uuid not null references negocios(id) on delete cascade,
  -- Cuenta de la que se tomó el cliente (trazabilidad). No se reutiliza: cada
  -- ciclo genera su propia cuenta_por_cobrar.
  cuenta_origen_id     uuid references cuentas_por_cobrar(id) on delete set null,
  cliente_nombre       text not null,
  cliente_tel          text,                 -- cifrado en la app (phone-crypto), nunca en claro
  concepto             text not null default 'Mensualidad',
  monto_centavos       bigint not null check (monto_centavos > 0),
  -- Tope de seguridad por ciclo: nunca cobrar más que esto (anti-abuso).
  monto_max_centavos   bigint,
  dia_cobro            int not null default 1 check (dia_cobro between 1 and 28),
  canal                text not null default 'whatsapp' check (canal in ('whatsapp', 'voz')),
  estatus              text not null default 'activa' check (estatus in ('activa', 'revocada', 'pausada')),
  -- Consentimiento: cómo y cuándo lo otorgó el titular.
  consentimiento_canal text,                 -- 'whatsapp' | 'link' | 'demo'
  consentimiento_ref   text,                 -- nonce/token/hash del consentimiento (sin PII)
  otorgado_el          timestamptz not null default now(),
  revocado_el          timestamptz,
  proximo_cobro        date not null,
  ultimo_cobro_el      timestamptz,
  ciclos_cobrados      int not null default 0,
  creado_el            timestamptz not null default now()
);

create index if not exists idx_autorizaciones_activas
  on autorizaciones_recurrentes(negocio_id, estatus, proximo_cobro);

alter table autorizaciones_recurrentes enable row level security;

-- Sin política para anon: queda inaccesible por la llave pública (service_role
-- la omite). Coherente con el resto de tablas operativas (probe-anon-rls = 401).
grant all on table autorizaciones_recurrentes to service_role;
grant select, insert, update, delete on table autorizaciones_recurrentes to authenticated;
