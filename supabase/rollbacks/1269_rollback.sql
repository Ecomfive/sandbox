-- Reversa de la 1269: quita el «desde dónde» de las marcas de leído y no leído (quién lo marcó se conserva) y los datos de reintento de archivos y plantillas (los textos siguen).
delete from tienda_chat_salida where tipo <> 'texto';
alter table tienda_chat_conversaciones drop constraint if exists tienda_chat_conversaciones_atendido_desde_check;
alter table tienda_chat_conversaciones drop constraint if exists tienda_chat_conversaciones_no_leido_desde_check;
alter table tienda_chat_conversaciones drop column if exists atendido_desde;
alter table tienda_chat_conversaciones drop column if exists no_leido_desde;
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_tipo_check;
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_texto_check;
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_nombre_archivo_check;
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_ruta_check;
alter table tienda_chat_salida drop column if exists tipo;
alter table tienda_chat_salida drop column if exists ruta;
alter table tienda_chat_salida drop column if exists nombre_archivo;
alter table tienda_chat_salida drop column if exists plantilla;
alter table tienda_chat_salida drop column if exists incierto;
alter table tienda_chat_salida add constraint tienda_chat_salida_texto_check check (char_length(texto) between 1 and 4000);
notify pgrst, 'reload schema';
