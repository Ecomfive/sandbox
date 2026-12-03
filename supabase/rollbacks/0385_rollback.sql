alter table tienda_chat_conversaciones drop column if exists atendido_en;
alter table tienda_chat_conversaciones drop column if exists atendido_por;
alter table tienda_chat_conversaciones drop column if exists atendido_mensaje;
notify pgrst, 'reload schema';
