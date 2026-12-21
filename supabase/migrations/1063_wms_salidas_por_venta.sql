-- WMS · salidas por venta (21 dic 2026, pedido de Hernán): el inventario se descuenta desde el WMS con lo que salen las tiendas.
--
--   * wms_tienda_bodega: de qué bodega sale cada tienda, desde qué día cuenta y en qué modo está.
--       'sombra' → el sistema revisa los pedidos que salieron y deja anotado lo que descontaría, sin tocar el inventario.
--       'activo' → descuenta de verdad (reserva al confirmar, baja el físico al despachar, libera al cancelar).
--     Va aparte de ven_tiendas_conexion porque las tiendas conectadas con claves de entorno (SHOPIFY_TIENDAS) no tienen fila allí.
--   * wms_venta_control: por pedido, qué pasó (descontado, simulado o con problema y por qué): alimenta Inventario › Salidas por venta.
--
-- Kenku queda en 'sombra' desde el 21 dic 2026 sobre Despacho Plaza 100. Las dos tablas son solo del servidor (RLS sin políticas).

create table if not exists wms_tienda_bodega (
  unidad_id uuid primary key references fin_unidades(id),
  bodega_id uuid not null references wms_bodegas(id),
  desde date not null,
  modo text not null default 'sombra' check (modo in ('sombra', 'activo')),
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
alter table wms_tienda_bodega enable row level security;
comment on table wms_tienda_bodega is 'WMS: bodega de la que sale cada tienda, día desde el que cuentan sus salidas y modo (sombra = solo anota, activo = descuenta).';

create table if not exists wms_venta_control (
  orden_id uuid primary key references ven_ordenes(id) on delete cascade,
  unidad_id uuid not null references fin_unidades(id),
  estado text not null check (estado in ('descontada', 'simulada', 'con_problema')),
  detalle text,
  lineas integer not null default 0,
  revisada_en timestamptz not null default now()
);
create index if not exists wms_venta_control_unidad_estado on wms_venta_control (unidad_id, estado, revisada_en desc);
alter table wms_venta_control enable row level security;
comment on table wms_venta_control is 'WMS: resultado de revisar cada pedido que salió de una tienda con bodega (descontado, simulado o con problema).';

-- Kenku sobre Despacho Plaza 100, en sombra, contando desde el 21 dic 2026.
insert into wms_tienda_bodega (unidad_id, bodega_id, desde, modo, creado_por)
select u.id, b.id, date '2026-12-21', 'sombra', 'Hernán (21 dic 2026)'
from fin_unidades u, wms_bodegas b
where u.nombre = 'KENKU' and u.pais = 'PA' and b.nombre = 'Despacho Plaza 100'
on conflict (unidad_id) do nothing;

-- Revisión: debe salir una fila de Kenku en modo sombra, y las dos tablas existentes.
select t.modo, t.desde, u.nombre as tienda, b.nombre as bodega,
       (select count(*) from wms_venta_control) as pedidos_revisados
from wms_tienda_bodega t
join fin_unidades u on u.id = t.unidad_id
join wms_bodegas b on b.id = t.bodega_id;
