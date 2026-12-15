-- Banco de videos por producto de Selección (Testing Lab, 14 dic 2026, prototipo aprobado por Hernán).
-- Cada video guardado desde la Biblioteca de anuncios de Meta o desde TikTok con el favorito «Guardar videos»: el archivo va al
-- bucket privado testing-videos; aquí queda de dónde salió, su anunciante, desde cuándo circula y si se eligió para el test.
-- En la fila de Selección quedan las señales de la última lectura de Ads Library (anunciantes y días del anuncio más viejo).

create table if not exists testing_videos (
  id uuid primary key default gen_random_uuid(),
  seleccion_id uuid not null references wms_seleccion_productos(id) on delete cascade,
  origen text not null check (origen in ('ads_library', 'tiktok')),
  -- El identificador en su origen: el de la biblioteca de Meta o el del video de TikTok. Un video se guarda una sola vez por producto.
  id_externo text not null,
  url_origen text,
  anunciante text,
  activo_desde date,
  anuncios_mismo_contenido int,
  vistas bigint,
  duracion_seg int,
  archivo_ruta text,
  tamano_bytes bigint,
  -- Si no se pudo bajar el archivo, por qué (queda el link).
  error text,
  elegido boolean not null default false,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  unique (seleccion_id, origen, id_externo)
);
create index if not exists testing_videos_seleccion on testing_videos (seleccion_id);
alter table testing_videos enable row level security;

alter table wms_seleccion_productos
  add column if not exists ads_anunciantes int,
  add column if not exists ads_dias_max int,
  add column if not exists ads_resultados int,
  add column if not exists ads_leido_en timestamptz;

insert into storage.buckets (id, name, public, file_size_limit)
values ('testing-videos', 'testing-videos', false, 104857600)
on conflict (id) do nothing;

notify pgrst, 'reload schema';

select case
  when to_regclass('testing_videos') is not null
    and exists (select 1 from storage.buckets where id = 'testing-videos')
    and exists (select 1 from information_schema.columns where table_name = 'wms_seleccion_productos' and column_name = 'ads_leido_en')
  then '1022 lista: banco de videos'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
