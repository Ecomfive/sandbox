-- Reversa de 0388: la regla de la cola vuelve a como quedó en la 0254 (un cambio solo de galería deja de poder guardarse). Antes, que no haya cambios
-- de galería esperando, o fallará.
alter table dropi_cambios_pendientes drop constraint if exists dropi_cambios_pendientes_algo_check;
alter table dropi_cambios_pendientes add constraint dropi_cambios_pendientes_algo_check
  check (tipo in ('republicar', 'apagar', 'archivar', 'crear', 'privatizar', 'stock', 'reserva') or nombre is not null or precio is not null or precio_sugerido is not null or descripcion is not null or fotos is not null);
notify pgrst, 'reload schema';
