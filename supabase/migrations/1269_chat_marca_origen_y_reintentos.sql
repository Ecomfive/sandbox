-- Dos cosas del chat de pedidos (31 dic 2026, pedido de Jhokser). Solo el servidor lee y escribe estas tablas. Reversa: `supabase/rollbacks/1269_rollback.sql`.
--
-- 1) Desde dónde se marcó un chat como leído o no leído: hasta hoy solo se guardaba quién. Ahora también si fue con el botón dentro del chat, con el botón de la lista, con «Marcar
--    leídos» o solo al abrir el chat (era cortesía), para encontrar dónde falla cuando un chat con una respuesta del cliente no sale como pendiente.
-- 2) Los archivos y las plantillas que no salieron también se reintentan solos, como los textos (la 1268 solo guardaba textos): la fila lleva su tipo, la ruta del archivo guardado y los datos
--    de la plantilla. `incierto` = el error no dice si salió o no (iComfly lento, red caída): antes de reintentar se mira el chat para no mandarlo dos veces.

alter table tienda_chat_conversaciones add column if not exists atendido_desde text;
alter table tienda_chat_conversaciones add column if not exists no_leido_desde text;
alter table tienda_chat_conversaciones drop constraint if exists tienda_chat_conversaciones_atendido_desde_check;
alter table tienda_chat_conversaciones add constraint tienda_chat_conversaciones_atendido_desde_check check (atendido_desde is null or atendido_desde in ('chat', 'lista', 'masivo', 'automatico'));
alter table tienda_chat_conversaciones drop constraint if exists tienda_chat_conversaciones_no_leido_desde_check;
alter table tienda_chat_conversaciones add constraint tienda_chat_conversaciones_no_leido_desde_check check (no_leido_desde is null or no_leido_desde in ('chat', 'lista', 'masivo', 'automatico'));

alter table tienda_chat_salida add column if not exists tipo text not null default 'texto';
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_tipo_check;
alter table tienda_chat_salida add constraint tienda_chat_salida_tipo_check check (tipo in ('texto', 'archivo', 'plantilla'));
alter table tienda_chat_salida add column if not exists ruta text;
alter table tienda_chat_salida add column if not exists nombre_archivo text;
alter table tienda_chat_salida add column if not exists plantilla jsonb;
alter table tienda_chat_salida add column if not exists incierto boolean not null default false;
-- El texto de un archivo es su pie, que puede estar vacío; el de un texto no.
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_texto_check;
alter table tienda_chat_salida add constraint tienda_chat_salida_texto_check check (char_length(texto) <= 4000 and (tipo <> 'texto' or char_length(texto) >= 1));
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_nombre_archivo_check;
alter table tienda_chat_salida add constraint tienda_chat_salida_nombre_archivo_check check (nombre_archivo is null or char_length(nombre_archivo) <= 160);
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_ruta_check;
alter table tienda_chat_salida add constraint tienda_chat_salida_ruta_check check (ruta is null or char_length(ruta) <= 300);

notify pgrst, 'reload schema';

select case
  when (select count(*) from information_schema.columns where table_name = 'tienda_chat_conversaciones' and column_name in ('atendido_desde', 'no_leido_desde')) = 2
   and (select count(*) from information_schema.columns where table_name = 'tienda_chat_salida' and column_name in ('tipo', 'ruta', 'nombre_archivo', 'plantilla', 'incierto')) = 5
  then 'quedó: desde dónde se marca un chat y reintento de archivos y plantillas'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
