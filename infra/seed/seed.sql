-- Saldado — datos de demo FICTICIOS (nunca RFC/CLABE reales).
-- Aplica después de 001 y 002. Las llaves de pey/Facturapi del negocio demo se
-- dejan NULL: el backend cae a las variables de entorno (single-tenant demo).

insert into negocios (id, nombre, rfc_emisor, razon_social)
values ('00000000-0000-0000-0000-0000000000a1', 'Taller Mecánico Torres', null, 'TALLER TORRES DEMO')
on conflict (id) do nothing;

insert into cuentas_por_cobrar (id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, vence_el, estatus, origen)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'Juan Pérez',     '+525500000001', 'Afinación mayor',        500,  current_date - 7,  'vencida', 'seed'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', 'María López',    '+525500000002', 'Cambio de balatas',      1200, current_date - 3,  'vencida', 'seed'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a1', 'Carlos Ramírez', '+525500000003', 'Servicio de frenos',     800,  current_date - 1,  'vencida', 'seed')
on conflict (id) do nothing;
-- Montos pequeños (centavos): $5, $12, $8 — para pruebas de pago real mínimo.
