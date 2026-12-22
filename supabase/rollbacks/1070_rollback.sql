-- Reversa de 1070 (avisos de SKU en Shopify). El tipo «sku_shopify» se deja en el check: quitarlo rompería los avisos ya guardados. Los avisos de ese tipo se pasan a «tarea».
update notificaciones_usuario set tipo = 'tarea' where tipo = 'sku_shopify';
