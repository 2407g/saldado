-- 007_idempotencia_cobros.sql — Idempotencia atómica de QR/Push en BD.
--
-- Causa raíz del duplicado de QR en vivo: la deduplicación vivía solo en
-- `lib/cobros.ts` (SELECT antes de llamar a pey). Dos POST paralelos — o dos
-- clics seguidos contra un despliegue sin el parche — pasaban la consulta a
-- la vez y cada uno creaba un cargo real nuevo en pey. Un índice único
-- parcial hace que la segunda inserción falle con 23505 y `emitirCobroCodi`
-- reutilice el cobro vigente en vez de crear otro.
--
-- Solo un cobro "creado" (pendiente) por cuenta+negocio+método+monto. Los
-- pagados, expirados y cancelados no cuentan: una cuenta puede tener varios
-- cobros pagados (abonos) y volver a cobrarse tras expirar uno anterior.
-- APLICAR en Supabase (SQL editor) antes o junto con el deploy que lo usa;
-- el código tolera que el índice aún no exista (sigue la doble comprobación
-- en aplicación), pero sin él la carrera paralela no está blindada en BD.

create unique index if not exists idx_cobros_un_creado_vigente
  on cobros (cuenta_id, negocio_id, metodo, monto_centavos)
  where estatus = 'creado';
