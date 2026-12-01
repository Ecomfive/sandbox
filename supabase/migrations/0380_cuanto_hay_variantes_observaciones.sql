-- Mercancía existente (antes «Cuánto hay»), pedido de Yiletsi vía Hernán (1 dic 2026):
-- 1) Un producto con variantes (tallas, colores) se responde variante por variante: `tienda_cuanto_hay.cantidades` guarda la lista
--    [{ "sku_id", "variante", "cantidad" }] y `cantidad` sigue siendo el total. Cada variante deja su inventario de Despacho en lo contado.
-- 2) Observaciones: un canal en cada solicitud para escribirse despacho y quien la pidió (por ejemplo «solo hay talla M», «el empaque está golpeado»).
--    A cada uno le llega el aviso en «Para ti».
-- Solo el servidor (clave de servicio) lee y escribe las observaciones. Se puede correr más de una vez. Reversa: supabase/rollbacks/0380_rollback.sql

alter table tienda_cuanto_hay add column if not exists cantidades jsonb;

create table if not exists tienda_cuanto_hay_mensajes (
  id uuid primary key default gen_random_uuid(),
  pregunta_id uuid not null references tienda_cuanto_hay (id) on delete cascade,
  autor_id uuid references perfiles (id) on delete set null,
  autor_nombre text,
  de_despacho boolean not null default false,
  texto text not null check (length(texto) between 1 and 1000),
  creado_en timestamptz not null default now()
);
create index if not exists tienda_cuanto_hay_mensajes_pregunta on tienda_cuanto_hay_mensajes (pregunta_id, creado_en);
alter table tienda_cuanto_hay_mensajes enable row level security;

notify pgrst, 'reload schema';

-- Revisión: las dos deben decir «sí».
select
  case when exists (select 1 from information_schema.columns where table_name = 'tienda_cuanto_hay' and column_name = 'cantidades') then 'sí' else 'NO' end as cantidades_por_variante,
  case when to_regclass('public.tienda_cuanto_hay_mensajes') is not null then 'sí' else 'NO' end as observaciones;
