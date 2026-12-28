-- Competencia de Droplatam (27 dic 2026, pedido de Hernán: «Droplatam y Dropi no son lo mismo»): el catálogo de Droplatam (mx.droplatam.com.br) leído con la
-- cuenta de proveedor ECOMFIVE de allá, aparte del de Dropi México. Las mismas cuatro tablas de la 0108 (Dropi) y la 0271 (Dunamixfy), con las fotos, videos y
-- descripción de la 0129: cada lectura anota todo cambio (precio, stock, aparece, desaparece), empareja cada producto con el nuestro igual (por nombre y por foto)
-- y deja las alertas en Análisis de competencia. `dropi_producto_id` es el número del producto en esa plataforma (la misma API de Dropi México).
-- Con espacios de trabajo (1208): cada tabla lleva `workspace_id` y la llave natural del producto es única POR ESPACIO.
-- La revisión con IA de los dudosos (0246) también acepta la plataforma «droplatam».
-- Las llena guardarCompetencia (src/lib/competencia/guardar-dropi.ts) desde «Actualizar › Droplatam: competencia». RLS con la regla de espacio. Se puede repetir.
-- Reversa: supabase/rollbacks/1234_rollback.sql
set local lock_timeout = '5s';

create table if not exists droplatam_competencia_busquedas (
  id uuid primary key default uuid_v7(),
  workspace_id uuid not null default espacio_de_escritura() references workspaces(id),
  pais_id uuid not null references paises(id),
  inicio timestamptz not null default now(),
  fin timestamptz,
  estado text not null default 'corriendo' check (estado in ('pendiente', 'corriendo', 'lista', 'fallida')),
  productos integer,
  proveedores integer,
  nuevos integer,
  cambios integer,
  alertas integer,
  duracion_ms integer,
  detalle text
);
create index if not exists droplatam_competencia_busquedas_pais_idx on droplatam_competencia_busquedas (pais_id, inicio desc);

create table if not exists droplatam_competencia_productos (
  id uuid primary key default uuid_v7(),
  workspace_id uuid not null default espacio_de_escritura() references workspaces(id),
  pais_id uuid not null references paises(id),
  dropi_producto_id bigint not null,
  proveedor_dropi_id bigint not null,
  proveedor_nombre text not null,
  sku text,
  nombre text not null,
  foto_url text,
  foto_huella text,
  precio numeric(14, 2),
  precio_sugerido numeric(14, 2),
  stock integer,
  categoria text,
  creado_en_dropi timestamptz,
  es_nuestro boolean not null default false,
  estado text not null default 'activo' check (estado in ('activo', 'desaparecido')),
  igual_a uuid references droplatam_competencia_productos(id) on delete set null,
  igual_parecido numeric(5, 2),
  igual_metodo text check (igual_metodo is null or igual_metodo in ('nombre', 'foto')),
  primera_vez timestamptz not null default now(),
  ultima_vez timestamptz not null default now(),
  fotos integer,
  videos integer,
  descripcion_largo integer,
  unique (workspace_id, pais_id, dropi_producto_id)
);
create index if not exists droplatam_competencia_productos_pais_idx on droplatam_competencia_productos (pais_id, estado);
create index if not exists droplatam_competencia_productos_igual_idx on droplatam_competencia_productos (igual_a);

create table if not exists droplatam_competencia_historial (
  id uuid primary key default uuid_v7(),
  workspace_id uuid not null default espacio_de_escritura() references workspaces(id),
  producto_id uuid not null references droplatam_competencia_productos(id) on delete cascade,
  busqueda_id uuid references droplatam_competencia_busquedas(id) on delete set null,
  fecha timestamptz not null default now(),
  evento text not null check (evento in ('primera_vez', 'precio', 'stock', 'desaparecio', 'reaparecio')),
  precio numeric(14, 2),
  stock integer,
  precio_antes numeric(14, 2),
  stock_antes integer,
  detalle text
);
create index if not exists droplatam_competencia_historial_prod_idx on droplatam_competencia_historial (producto_id, fecha desc);
create index if not exists droplatam_competencia_historial_fecha_idx on droplatam_competencia_historial (fecha desc);

create table if not exists droplatam_competencia_alertas (
  id uuid primary key default uuid_v7(),
  workspace_id uuid not null default espacio_de_escritura() references workspaces(id),
  pais_id uuid not null references paises(id),
  busqueda_id uuid references droplatam_competencia_busquedas(id) on delete set null,
  fecha timestamptz not null default now(),
  tipo text not null check (tipo in ('bajo_precio', 'mas_barato', 'bajo_stock', 'nuevo', 'competidor_nuevo', 'desaparecio')),
  producto_id uuid references droplatam_competencia_productos(id) on delete cascade,
  nuestro_id uuid references droplatam_competencia_productos(id) on delete set null,
  titulo text not null,
  detalle text,
  vista boolean not null default false
);
create index if not exists droplatam_competencia_alertas_pais_idx on droplatam_competencia_alertas (pais_id, fecha desc);

alter table droplatam_competencia_busquedas enable row level security;
alter table droplatam_competencia_productos enable row level security;
alter table droplatam_competencia_historial enable row level security;
alter table droplatam_competencia_alertas enable row level security;
select espacio_proteger('droplatam_competencia_busquedas');
select espacio_proteger('droplatam_competencia_productos');
select espacio_proteger('droplatam_competencia_historial');
select espacio_proteger('droplatam_competencia_alertas');

-- La revisión con IA de los dudosos (0246) también para Droplatam. La restricción se busca por lo que dice, no por su nombre.
do $$
declare c text;
begin
  if to_regclass('competencia_verificaciones') is null then
    return;
  end if;
  for c in select conname from pg_constraint where conrelid = 'competencia_verificaciones'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%plataforma%' loop
    execute format('alter table competencia_verificaciones drop constraint %I', c);
  end loop;
  alter table competencia_verificaciones add constraint competencia_verificaciones_plataforma_check check (plataforma in ('dropi', 'drop', 'effi', 'dunamixfy', 'droplatam'));
end $$;

notify pgrst, 'reload schema';

-- Revisión: deben salir 3 filas con «ok».
select 'tablas de Droplatam' as que, case when to_regclass('public.droplatam_competencia_productos') is not null and to_regclass('public.droplatam_competencia_busquedas') is not null
  and to_regclass('public.droplatam_competencia_historial') is not null and to_regclass('public.droplatam_competencia_alertas') is not null then 'ok' else 'FALTA' end as estado
union all
select 'llave única por espacio', case when exists (select 1 from pg_constraint where conrelid = 'public.droplatam_competencia_productos'::regclass and contype = 'u'
  and pg_get_constraintdef(oid) like '%workspace_id, pais_id, dropi_producto_id%') then 'ok' else 'FALTA' end
union all
select 'protegidas por espacio', case when (select count(*) from pg_policies where schemaname = 'public' and policyname = 'espacio' and tablename like 'droplatam_competencia_%') = 4 then 'ok' else 'FALTA' end;
