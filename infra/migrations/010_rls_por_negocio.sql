-- 010: restringe la lectura anon de cuentas_por_cobrar/cobros al negocio demo.
--
-- Hallazgo CRÍTICO #1 de la auditoría robusta (2026-12-10): 002_auditoria_rls.sql
-- creó p_cuentas_read/p_cobros_read con `using (true)` para el rol `anon`
-- (necesario para que /demo y Realtime lean sin login). Hoy no hay fuga real
-- porque solo existe el negocio demo, pero el día que se dé de alta un
-- segundo negocio real, cualquiera con la anon key pública podría leer
-- nombre/monto/concepto/estatus de la cartera de TODOS los negocios. Esta
-- migración acota ambas políticas al negocio demo exclusivamente; el filtro
-- por COLUMNA de 006_hardening_rls_worm.sql (GRANT SELECT de columnas sin
-- PII) sigue aplicando sin cambios, ahora combinado con filtro por FILA.
drop policy if exists p_cuentas_read on cuentas_por_cobrar;
create policy p_cuentas_read on cuentas_por_cobrar
  for select to anon
  using (negocio_id = '00000000-0000-0000-0000-0000000000a1'::uuid);

drop policy if exists p_cobros_read on cobros;
create policy p_cobros_read on cobros
  for select to anon
  using (negocio_id = '00000000-0000-0000-0000-0000000000a1'::uuid);

-- Verificación explícita del catálogo de políticas.
select tablename, policyname, roles, cmd, qual
from pg_policies
where schemaname = 'public'
  and tablename in ('cuentas_por_cobrar', 'cobros')
order by tablename, policyname;
