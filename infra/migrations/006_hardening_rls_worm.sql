-- =============================================================================
-- Migración 006: Hardening RLS, Column Grants sin PII y Bitácora WORM
-- Reglas AURBIT 1, 2, 4, 7 (agujeros-de-dinero-rls-por-fila, M3)
-- =============================================================================

-- 1. Cerrar acceso anon a logs_auditoria (elimina fuga de bitácoras y metadatos).
DROP POLICY IF EXISTS "anon puede leer logs_auditoria" ON public.logs_auditoria;
DROP POLICY IF EXISTS "public_read_logs" ON public.logs_auditoria;
REVOKE ALL ON public.logs_auditoria FROM anon, authenticated;
GRANT SELECT, INSERT ON public.logs_auditoria TO service_role;

-- 2. Bitácora inmutable (WORM / Append-Only): prohíbe UPDATE y DELETE incluso en roles generales.
CREATE OR REPLACE FUNCTION public.saldado_bloquear_mutacion_log()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'logs_auditoria es append-only; UPDATE/DELETE prohibido';
END;
$$;

DROP TRIGGER IF EXISTS trg_logs_auditoria_worm ON public.logs_auditoria;
CREATE TRIGGER trg_logs_auditoria_worm
  BEFORE UPDATE OR DELETE ON public.logs_auditoria
  FOR EACH ROW
  EXECUTE FUNCTION public.saldado_bloquear_mutacion_log();

-- 3. RLS por columna en cuentas_por_cobrar y cobros para rol anon:
--    anon solo lee columnas operativas de demostración, jamás cliente_tel, cliente_email ni qr_payload.
REVOKE ALL ON public.cuentas_por_cobrar FROM anon;
GRANT SELECT (id, negocio_id, cliente_nombre, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el, creado_el)
  ON public.cuentas_por_cobrar TO anon;

REVOKE ALL ON public.cobros FROM anon;
GRANT SELECT (id, cuenta_id, negocio_id, monto_centavos, estatus, num_ref, payment_url, vence_el, creado_el, pagado_el)
  ON public.cobros TO anon;

-- 4. Verificación explícita en catálogo de políticas y permisos.
SELECT tablename, policyname, roles, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('logs_auditoria', 'cuentas_por_cobrar', 'cobros')
ORDER BY tablename, policyname;
