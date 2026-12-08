-- Saldado — soporte real para pagos parciales y saldo acumulado.
-- Aplicada en Supabase; versionada aquí para reproducibilidad del esquema.

alter table cuentas_por_cobrar
  add column if not exists pagado_centavos bigint not null default 0;

-- Backfill determinista desde los cobros ya liquidados.
update cuentas_por_cobrar c
set pagado_centavos = coalesce((
  select sum(co.monto_centavos)
  from cobros co
  where co.cuenta_id = c.id
    and co.estatus = 'pagado'
), 0);
