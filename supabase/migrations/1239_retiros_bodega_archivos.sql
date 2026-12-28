-- 1239 · Retiros de bodega: varios archivos en el mismo retiro (28 dic 2026, pedido de Jhokser).
-- Reversa: supabase/rollbacks/1239_rollback.sql. Se puede correr dos veces.
--
-- El archivo de siempre sigue en despacho_retiros_bodega (es el principal). Los demás van aquí, uno por fila. Quitar uno solo lo oculta: el archivo queda en el almacén.
-- RLS activado y sin políticas: solo el servidor.
set local lock_timeout = '5s';

create table if not exists despacho_retiros_bodega_archivos (
  id uuid primary key default gen_random_uuid(),
  retiro_id uuid not null references despacho_retiros_bodega(id) on delete cascade,
  ruta text not null check (char_length(ruta) <= 300),
  nombre text not null check (char_length(nombre) <= 200),
  tipo text not null check (tipo in ('pdf', 'imagen')),
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  quitado_en timestamptz,
  quitado_por_nombre text
);
alter table despacho_retiros_bodega_archivos enable row level security;
select espacio_proteger('despacho_retiros_bodega_archivos');
alter table despacho_retiros_bodega_archivos drop constraint if exists despacho_retiros_bodega_archivos_espacio_ruta_key;
alter table despacho_retiros_bodega_archivos add constraint despacho_retiros_bodega_archivos_espacio_ruta_key unique (workspace_id, ruta);
create index if not exists despacho_retiros_bodega_archivos_retiro on despacho_retiros_bodega_archivos (retiro_id);
analyze despacho_retiros_bodega_archivos;

notify pgrst, 'reload schema';

select case
  when to_regclass('despacho_retiros_bodega_archivos') is not null
  then 'quedó: varios archivos por retiro'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
