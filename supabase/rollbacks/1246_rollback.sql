-- Reversa de la 1246: solo un reparto vuelve a anotar la bodega como repartida (0297). La corrección de las Medias (#0116) se queda: son unidades que salieron de cada talla.
drop trigger if exists wms_movimientos_reparto_bodega on wms_movimientos;
create trigger wms_movimientos_reparto_bodega
  after insert on wms_movimientos
  for each row when (new.origen = 'reparto' and new.tipo = 'entrada')
  execute function wms_reparto_anotar_bodega();
drop function if exists wms_reparto_bodega_por_variante();
select 'revertida la 1246' as resultado;
