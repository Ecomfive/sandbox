-- Prepublicación (30 dic 2026, pedido de Hernán): los productos de Compras en camino o recién llegados que todavía no están publicados en la plataforma del país.
-- La lista sale sola de Compras; aquí solo se guarda lo que la gente prepara:
--   prepublicaciones          por país y producto: nombre público, fotos, descripción, categorías, peso y medidas.
--   prepublicaciones_precios  por plataforma: precio de venta y sugerido, quién lo aprobó y con qué costo, y la publicación que salió de ahí.
-- El permiso nuevo «prepublicacion» queda en los mismos roles y personas que ya tienen Gestión de IDs Dropi, con el mismo nivel.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1263_rollback.sql

create table if not exists prepublicaciones (
  id uuid primary key default gen_random_uuid(),
  pais_id uuid not null references paises(id) on delete cascade,
  sku_id uuid not null references skus_maestros(id) on delete cascade,
  nombre text check (char_length(nombre) <= 300),
  -- Las rutas de las fotos en Storage, en orden (la primera es la principal). null = todavía nadie las tocó: vale la foto de la compra.
  fotos jsonb,
  descripcion text,
  categorias text[] not null default '{}',
  peso numeric(12, 3),
  largo numeric(12, 3),
  ancho numeric(12, 3),
  alto numeric(12, 3),
  bodega_id integer,
  actualizado_por uuid references perfiles(id) on delete set null,
  actualizado_por_nombre text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists prepublicaciones_precios (
  id uuid primary key default gen_random_uuid(),
  prepublicacion_id uuid not null references prepublicaciones(id) on delete cascade,
  plataforma text not null check (plataforma in ('dropi', 'drop', 'effi', 'dunamixfy', 'droplatam')),
  precio_venta numeric(14, 2) check (precio_venta > 0),
  precio_sugerido numeric(14, 2) check (precio_sugerido > 0),
  aprobado_en timestamptz,
  aprobado_por uuid references perfiles(id) on delete set null,
  aprobado_por_nombre text,
  -- Con qué costo y margen se aprobó, para avisar si después cambian.
  aprobado_costo numeric(14, 2),
  aprobado_margen numeric(8, 4),
  -- La publicación que se creó desde aquí (Dropi).
  publicacion_id uuid references dropi_publicaciones(id) on delete set null,
  enviado_en timestamptz,
  enviado_por_nombre text,
  actualizado_en timestamptz not null default now()
);
create index if not exists prepublicaciones_precios_publicacion on prepublicaciones_precios (publicacion_id) where publicacion_id is not null;

select espacio_proteger('prepublicaciones');
select espacio_proteger('prepublicaciones_precios');
create unique index if not exists prepublicaciones_una_por_producto on prepublicaciones (workspace_id, pais_id, sku_id);
create unique index if not exists prepublicaciones_precios_uno_por_plataforma on prepublicaciones_precios (workspace_id, prepublicacion_id, plataforma);

insert into permisos_rol (rol_id, modulo, solo_lectura)
select p.rol_id, 'prepublicacion', p.solo_lectura from permisos_rol p
where p.modulo = 'publicaciones-dropi' and not exists (select 1 from permisos_rol q where q.rol_id = p.rol_id and q.modulo = 'prepublicacion');

insert into permisos_persona (perfil_id, modulo, nivel)
select p.perfil_id, 'prepublicacion', p.nivel from permisos_persona p
where p.modulo = 'publicaciones-dropi' and not exists (select 1 from permisos_persona q where q.perfil_id = p.perfil_id and q.modulo = 'prepublicacion');

notify pgrst, 'reload schema';

-- Revisión: debe decir «QUEDÓ» y los dos pares de números deben ser iguales.
select
  case when to_regclass('public.prepublicaciones') is not null and to_regclass('public.prepublicaciones_precios') is not null
        and (select bool_and(relrowsecurity) from pg_class where oid in (to_regclass('public.prepublicaciones'), to_regclass('public.prepublicaciones_precios')))
       then 'QUEDÓ: Prepublicación' else 'FALTA: vuelve a correrla' end as resultado,
  (select count(*) from permisos_rol where modulo = 'publicaciones-dropi') as roles_gestion_ids,
  (select count(*) from permisos_rol where modulo = 'prepublicacion') as roles_prepublicacion,
  (select count(*) from permisos_persona where modulo = 'publicaciones-dropi') as personas_gestion_ids,
  (select count(*) from permisos_persona where modulo = 'prepublicacion') as personas_prepublicacion;
