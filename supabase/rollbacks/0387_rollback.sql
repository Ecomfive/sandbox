drop index if exists tienda_chat_conversaciones_citado;
alter table tienda_chat_conversaciones drop column if exists pedido_citado;
alter table tienda_chat_conversaciones drop column if exists citado_hasta;
notify pgrst, 'reload schema';
