-- «Se vende en» (22 dic 2026, pedido de Hernán): todos los productos (activos, winners y fallidos) muestran en qué países y plataformas la competencia ya
-- los vende y quién. Es un resumen por producto y país que el sistema recalcula solo cada vez que se lee un catálogo de la competencia o se cambia
-- una palabra clave; el detalle (cada producto del catálogo, con su enlace) sigue saliendo en vivo de los catálogos en «Dónde se vende».

create table if not exists producto_competencia (
  sku_maestro_id uuid not null references skus_maestros(id) on delete cascade,
  pais_id uuid not null references paises(id),
  -- Mismo producto (por nombre o por foto) y parecidos (por la palabra clave).
  mismos integer not null default 0,
  parecidos integer not null default 0,
  plataformas text[] not null default '{}',
  -- Hasta 5 proveedores de la competencia, los de «mismo producto» primero.
  proveedores text[] not null default '{}',
  actualizado_en timestamptz not null default now(),
  primary key (sku_maestro_id, pais_id)
);

create index if not exists producto_competencia_pais_idx on producto_competencia (pais_id);

alter table producto_competencia enable row level security;

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when to_regclass('public.producto_competencia') is not null
  then 'QUEDÓ: la tabla producto_competencia existe'
  else 'REVISAR: falta la tabla producto_competencia'
end as resultado;
