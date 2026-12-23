-- Reversa de la 1075: un chat quitado de un pedido deja de volver a salir cuando el cliente escribe, y el pedido olvida sus teléfonos anteriores.
alter table tienda_chat_conversaciones drop column if exists descartados_en;
alter table ven_ordenes_clientes drop column if exists telefonos_otros;
notify pgrst, 'reload schema';
