-- Reversa de 0374: «06 - Llegada a Puerto» (`arribo_mercancia`) vuelve a ser una etapa válida en la tabla.
-- Las compras que pasaron a Lote 1 se quedan ahí (no se sabe cuáles se movieron después a mano); para volverlas, usar los eventos
-- del sistema con autor «Sistema (se quitó la etapa «06 - Llegada a Puerto», 28 nov 2026)».
alter table wms_compras drop constraint if exists wms_compras_etapa_check;
alter table wms_compras add constraint wms_compras_etapa_check check (
  etapa in (
    'backlog', 'solicitud_local', 'solicitud_internacional', 'cotizar', 'enviado_cotizacion', 'cotizado',
    'evaluacion_proveedor', 'solicitud_proveedor', 'compra_pago', 'produccion', 'tracking',
    'aviso_logistica', 'arribo_mercancia', 'llegada_puerto_lote_1', 'llegada_puerto_lote_2', 'llegada_puerto_lote_3',
    'en_bodega', 'completado', 'descartado'
  )
);
notify pgrst, 'reload schema';
