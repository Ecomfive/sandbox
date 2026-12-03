alter table tienda_chat_conversaciones drop column if exists no_leido_en;
alter table tienda_chat_conversaciones drop column if exists no_leido_por;
alter table tienda_chat_conversaciones drop column if exists no_leido_nombre;
alter table tienda_chat_conversaciones drop column if exists cola;
notify pgrst, 'reload schema';
