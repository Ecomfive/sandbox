-- Comunicación despacho › Solicitud de inventario › Novedades: capturas y fotos de lo que se hizo (23 dic 2026, pedido de Jhokser: «un espacio para agregar fotos o capturas con Ctrl+V»).
-- Quien gestiona una novedad («Email enviado, solicitud de ajuste en plataforma») puede pegar o arrastrar capturas de pantalla o fotos como respaldo.
--   * `novedad_adjuntos`: las imágenes de esa gestión ([{ ruta, nombre }], hasta 6). Se limpian cuando la novedad vuelve a pendiente; el archivo queda guardado en el almacén.
--   * Almacén privado `despacho-novedades` (10 MB por imagen, solo imágenes): suben directo con un permiso firmado y el servidor las revisa por su contenido.
-- Con RLS y sin políticas, como el resto: solo el servidor. Se puede correr más de una vez. Reversa: supabase/rollbacks/1079_rollback.sql

alter table despacho_pedidos_inventario_items add column if not exists novedad_adjuntos jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('despacho-novedades', 'despacho-novedades', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'despacho_pedidos_inventario_items' and column_name = 'novedad_adjuntos')
    and exists (select 1 from storage.buckets where id = 'despacho-novedades')
  then 'quedó: capturas de las novedades'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
