-- Saldado — datos de demo FICTICIOS (nunca RFC/CLABE reales).
-- Aplica después de 001 y 002. Las llaves de pey/Facturapi del negocio demo se
-- dejan NULL: el backend cae a las variables de entorno (single-tenant demo).

insert into negocios (id, nombre, rfc_emisor, razon_social)
values ('00000000-0000-0000-0000-0000000000a1', 'Taller Mecánico Torres', null, 'TALLER TORRES DEMO')
on conflict (id) do nothing;

insert into cuentas_por_cobrar (id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, vence_el, estatus, origen)
values
  ('00000000-0000-4000-8000-000000002847', '00000000-0000-0000-0000-0000000000a1', 'María López',  '+525500000001', 'Servicio express',         1000, '2026-10-18', 'en_cobro', 'cartera'),
  ('00000000-0000-4000-8000-000000002848', '00000000-0000-0000-0000-0000000000a1', 'Juan Pérez',   '+525500000002', 'Diagnóstico rápido',       1200, '2026-10-22', 'vencida',  'cartera'),
  ('00000000-0000-4000-8000-000000002849', '00000000-0000-0000-0000-0000000000a1', 'Carlos Ruiz',  '+525500000003', 'Mantenimiento preventivo', 600,  '2026-10-30', 'vencida',  'cartera'),
  ('00000000-0000-4000-8000-000000002850', '00000000-0000-0000-0000-0000000000a1', 'Ana Torres',   '+525500000004', 'Revisión técnica',         400,  '2026-10-25', 'vencida',  'cartera')
on conflict (id) do nothing;
-- Montos de $4.00 a $12.00 MXN divisibles en cuotas reales de $1.00 y $2.00 MXN.
