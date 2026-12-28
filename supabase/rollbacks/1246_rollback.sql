-- Reversa de la 1246: solo un reparto vuelve a anotar la bodega como repartida (0297). La corrección de las Medias (#0116) se queda: son unidades que salieron de cada talla.
create or replace function wms_reparto_anotar_bodega() returns trigger
language plpgsql as $$
begin
  update skus_maestros p
  set reparto_bodegas_repartidas = array_append(p.reparto_bodegas_repartidas, new.bodega_id)
  from skus_maestros h
  where h.id = new.sku_maestro_id and p.id = h.padre_id and p.reparto_pendiente
    and not (new.bodega_id = any(p.reparto_bodegas_repartidas));
  return null;
end;
$$;
drop trigger if exists wms_movimientos_reparto_bodega on wms_movimientos;
create trigger wms_movimientos_reparto_bodega
  after insert on wms_movimientos
  for each row when (new.origen = 'reparto' and new.tipo = 'entrada')
  execute function wms_reparto_anotar_bodega();
select 'revertida la 1246' as resultado;
