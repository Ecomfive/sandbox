-- WMS: el segundo descuento de un paquete que se perdió con el delivery y se le vuelve a mandar al cliente (29 dic 2026).
-- El pedido ya se descontó una vez (`ven_ordenes.stock_descontado`), así que la unidad del reemplazo se anota aparte: una fila por pedido y fila de reparto.
create table if not exists wms_reemplazos (
  orden_id uuid not null references ven_ordenes(id) on delete cascade,
  item_id text not null,
  creado_en timestamptz not null default now(),
  primary key (orden_id, item_id)
);

alter table wms_reemplazos enable row level security;
select espacio_proteger('wms_reemplazos');

-- Verificación: debe decir tabla_1 = 1 y protegida = true.
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'wms_reemplazos') as tabla_1,
  (select relrowsecurity from pg_class where oid = 'public.wms_reemplazos'::regclass) as protegida;
