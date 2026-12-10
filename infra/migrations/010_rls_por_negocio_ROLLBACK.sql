-- ROLLBACK de 010_rls_por_negocio.sql.
--
-- Solo ejecutar a mano (no es parte del pipeline de migraciones) si el
-- filtro por negocio_id rompe /demo o Realtime en producción y no hay
-- tiempo de diagnosticar antes de la entrega. Restaura el acceso anon
-- de lectura sin filtro de fila, tal como quedó en 002_auditoria_rls.sql
-- (el filtro por COLUMNA de 006_hardening_rls_worm.sql no se toca).
drop policy if exists p_cuentas_read on cuentas_por_cobrar;
create policy p_cuentas_read on cuentas_por_cobrar for select to anon using (true);

drop policy if exists p_cobros_read on cobros;
create policy p_cobros_read on cobros for select to anon using (true);
