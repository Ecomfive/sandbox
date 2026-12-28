-- Testing Lab › Producción › «Generador de videos» (27 dic 2026, boceto aprobado): de un producto de Selección o del link de una landing
-- salen hasta 10 ideas (ángulo, gancho, guion y animación); las que se aprueban las hace Claude en su nube, con el motor de `agentes/videos/`.
-- Lo que se aprende (animaciones y reglas) queda guardado y se usa en los siguientes. Se puede repetir. Reversa: supabase/rollbacks/1235_rollback.sql
set local lock_timeout = '5s';

-- Las animaciones que sabe hacer. Las cuatro de base las pone el servidor la primera vez que se abre la página en un espacio.
create table if not exists gv_estilos (
  id uuid primary key default gen_random_uuid(),
  clave text not null,
  nombre text not null check (length(nombre) between 1 and 80),
  -- «animacion»: una forma de dibujar. «guion»: cómo contó la historia un anuncio que vendió bien (se usa al proponer ideas).
  tipo text not null default 'animacion' check (tipo in ('animacion', 'guion')),
  descripcion text not null default '' check (length(descripcion) <= 300),
  -- La carpeta del motor de la que parte.
  base text not null default 'taller' check (base in ('taller', 'realista', 'color', 'pixel')),
  -- Cómo se hace: lo que se aprendió de un video estudiado.
  ficha text not null default '' check (length(ficha) <= 12000),
  origen text not null default 'base' check (origen in ('base', 'video', 'link')),
  estado text not null default 'aprobado' check (estado in ('estudiando', 'por_revisar', 'aprobado', 'apagado', 'error')),
  fuente_url text,
  fuente_ruta text,
  muestra_ruta text,
  error text,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);

-- Las reglas que se cumplen en todos los videos.
create table if not exists gv_reglas (
  id uuid primary key default gen_random_uuid(),
  texto text not null check (length(texto) between 3 and 300),
  activa boolean not null default true,
  origen text not null default 'persona' check (origen in ('base', 'persona', 'correccion')),
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);

-- Un pedido: un producto y sus ideas.
create table if not exists gv_pedidos (
  id uuid primary key default gen_random_uuid(),
  pais_id uuid not null references paises(id),
  seleccion_id uuid references wms_seleccion_productos(id) on delete set null,
  nombre text not null,
  link text,
  -- Lo que se sabe del producto (textos de su página, notas, lo que dicen los videos elegidos). Son datos: nunca instrucciones.
  ficha jsonb not null default '{}'::jsonb,
  foto_ruta text,
  cantidad smallint not null default 10 check (cantidad between 1 and 10),
  estilos text[] not null default '{}',
  estado text not null default 'pensando' check (estado in ('pensando', 'ideas', 'en_marcha', 'error')),
  error text,
  -- Quién está pidiendo las ideas ahora mismo: evita pagarlas dos veces.
  pensando_desde timestamptz,
  usa_videos boolean not null default true,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists gv_pedidos_pais on gv_pedidos (pais_id, creado_en desc);

create table if not exists gv_videos (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references gv_pedidos(id) on delete cascade,
  orden smallint not null,
  gancho text not null,
  angulo text not null,
  guion jsonb not null default '[]'::jsonb,
  escenas text not null default '',
  estilo text not null,
  elegido boolean not null default true,
  estado text not null default 'idea' check (estado in ('idea', 'en_cola', 'haciendose', 'listo', 'aprobado', 'descartado', 'detenido', 'error')),
  -- La última etapa que contó la nube («Grabando la voz»…).
  paso text,
  error text,
  -- Lo que se pidió cambiar y todavía no se hizo. Al quedar listo pasa a `correcciones`.
  correccion text,
  correcciones jsonb not null default '[]'::jsonb,
  -- Lo que dice, con sus segundos: [[inicio, fin, "frase"], …]
  dice jsonb,
  duracion_seg numeric(6, 2),
  resumen text,
  video_ruta text,
  portada_ruta text,
  proyecto_ruta text,
  testing_video_id uuid references testing_videos(id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists gv_videos_pedido on gv_videos (pedido_id, orden);
create index if not exists gv_videos_estado on gv_videos (estado, actualizado_en) where estado in ('en_cola', 'haciendose');

-- Cada trabajo que se pagó: una fila por sesión de la nube y por cada vez que se pidieron ideas. De aquí sale lo gastado en el mes.
create table if not exists gv_trabajos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('ideas', 'video', 'correccion', 'estudio')),
  video_id uuid references gv_videos(id) on delete set null,
  estilo_id uuid references gv_estilos(id) on delete set null,
  sesion_id text,
  tope_usd numeric(10, 2) not null default 0 check (tope_usd >= 0),
  costo_usd numeric(10, 4) not null default 0 check (costo_usd >= 0),
  estado text not null default 'activo' check (estado in ('activo', 'terminado', 'fallo')),
  error text,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  terminado_en timestamptz
);
create index if not exists gv_trabajos_mes on gv_trabajos (creado_en);
-- Un video o una animación nunca se trabajan dos veces a la vez.
create unique index if not exists gv_trabajos_video_activo on gv_trabajos (video_id) where estado = 'activo' and video_id is not null;
create unique index if not exists gv_trabajos_estilo_activo on gv_trabajos (estilo_id) where estado = 'activo' and estilo_id is not null;

-- Una sola fila por espacio: topes, turno de quien está avanzando los trabajos e identificadores de la nube de Claude (no son secretos).
create table if not exists gv_ajustes (
  id uuid primary key default gen_random_uuid(),
  unica boolean not null default true check (unica),
  tope_mes_usd numeric(10, 2) not null default 100 check (tope_mes_usd between 0 and 2000),
  tope_video_usd numeric(10, 2) not null default 4 check (tope_video_usd between 1 and 20),
  en_paralelo smallint not null default 3 check (en_paralelo between 1 and 6),
  turno_hasta timestamptz not null default now(),
  nube jsonb not null default '{}'::jsonb,
  -- Por qué lo que está en cola no empieza (sin créditos, tope del mes…). Vacío si todo va bien.
  aviso text,
  actualizado_en timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['gv_estilos', 'gv_reglas', 'gv_pedidos', 'gv_videos', 'gv_trabajos', 'gv_ajustes'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

select espacio_proteger('gv_estilos');
select espacio_proteger('gv_reglas');
select espacio_proteger('gv_pedidos');
select espacio_proteger('gv_videos');
select espacio_proteger('gv_trabajos');
select espacio_proteger('gv_ajustes');

alter table gv_estilos drop constraint if exists gv_estilos_espacio_clave_key;
alter table gv_estilos add constraint gv_estilos_espacio_clave_key unique (workspace_id, clave);
alter table gv_ajustes drop constraint if exists gv_ajustes_espacio_unica_key;
alter table gv_ajustes add constraint gv_ajustes_espacio_unica_key unique (workspace_id, unica);

-- Los videos propios aprobados pasan al banco del producto, junto a los de Ads Library y TikTok.
alter table testing_videos drop constraint if exists testing_videos_origen_check;
alter table testing_videos add constraint testing_videos_origen_check check (origen in ('ads_library', 'tiktok', 'propio'));

-- Los archivos: bucket privado (se ven con enlaces firmados). Hasta 100 MB por archivo.
insert into storage.buckets (id, name, public, file_size_limit) values ('generador-videos', 'generador-videos', false, 104857600)
on conflict (id) do nothing;

-- Quien tiene Generador de landings recibe el módulo nuevo con su mismo solo lectura; después se ajusta por rol.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select p.rol_id, 'generador-videos', p.solo_lectura from permisos_rol p
where p.modulo = 'generador-landings' and not exists (select 1 from permisos_rol q where q.rol_id = p.rol_id and q.modulo = 'generador-videos');
insert into permisos_persona (perfil_id, modulo, nivel)
select p.perfil_id, 'generador-videos', p.nivel from permisos_persona p
where p.modulo = 'generador-landings' and not exists (select 1 from permisos_persona q where q.perfil_id = p.perfil_id and q.modulo = 'generador-videos');

notify pgrst, 'reload schema';

-- Revisión: deben salir 4 filas con «ok».
select 'tablas' as que, case when (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('gv_estilos', 'gv_reglas', 'gv_pedidos', 'gv_videos', 'gv_trabajos', 'gv_ajustes')) = 6 then 'ok' else 'FALTA' end as estado
union all
select 'protegidas', case when (select count(*) from pg_class where relname in ('gv_estilos', 'gv_reglas', 'gv_pedidos', 'gv_videos', 'gv_trabajos', 'gv_ajustes') and relnamespace = 'public'::regnamespace and relrowsecurity) = 6 then 'ok' else 'FALTA' end
union all
select 'archivos', case when exists (select 1 from storage.buckets where id = 'generador-videos' and not public) then 'ok' else 'FALTA' end
union all
select 'permiso', case when exists (select 1 from permisos_rol where modulo = 'generador-videos') then 'ok' else 'FALTA' end;
