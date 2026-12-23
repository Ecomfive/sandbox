-- Reversa de la 1079: las novedades dejan de guardar capturas. Las imágenes ya subidas quedan en el almacén `despacho-novedades` (evidencia); si no hacen falta, se borran desde Supabase › Storage.
alter table despacho_pedidos_inventario_items drop column if exists novedad_adjuntos;
notify pgrst, 'reload schema';
