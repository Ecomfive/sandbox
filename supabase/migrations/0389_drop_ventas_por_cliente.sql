-- Drop: las ventas por cliente (4 dic 2026, pedido de Hernán: «en Drop no me especifica qué cliente no ha tenido ventas ni qué clientes lo tienen»). La
-- lectura de pedidos de Drop (extensión 0.8.6) trae el vendedor de cada pedido (el cliente de Drop: id y nombre de su tienda; nada del comprador). Aquí
-- quedan las unidades por producto de Drop, cliente y día, como `plataforma_ventas_diarias`: salidas el día del despacho, devueltas el día del «No
-- entregado». Cada lectura reemplaza desde el primer día que trajo. Solo el servidor (clave de servicio) la lee y la escribe.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/0389_rollback.sql

create table if not exists drop_ventas_clientes (
  id bigserial primary key,
  pais_id uuid not null references paises (id) on delete cascade,
  producto_id text not null check (char_length(producto_id) between 1 and 40),
  cliente_id text not null default '' check (char_length(cliente_id) <= 60),
  cliente text not null default '' check (char_length(cliente) <= 120),
  dia date not null,
  salidas integer not null default 0,
  devueltas integer not null default 0,
  actualizado_en timestamptz not null default now()
);
create index if not exists drop_ventas_clientes_producto on drop_ventas_clientes (pais_id, producto_id, dia);
create index if not exists drop_ventas_clientes_dia on drop_ventas_clientes (pais_id, dia);
alter table drop_ventas_clientes enable row level security;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when to_regclass('public.drop_ventas_clientes') is not null then 'sí' else 'NO' end as ventas_por_cliente;
