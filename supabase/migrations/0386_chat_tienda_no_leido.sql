-- «Marcar como no leído» en el chat de WhatsApp de una tienda (3 dic 2026, pedido de Jhokser): el chat vuelve a «sin responder» aunque ya se le haya
-- contestado, hasta que alguien lo marque leído o le escriba desde el sistema. Se anota quién y el nombre del contacto, para mostrarlo en la lista.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/0386_rollback.sql

alter table tienda_chat_conversaciones add column if not exists no_leido_en timestamptz;
alter table tienda_chat_conversaciones add column if not exists no_leido_por text;
alter table tienda_chat_conversaciones add column if not exists no_leido_nombre text;
-- Los 4 últimos dígitos del teléfono del chat: iComfly no los da en su lista de «sin responder», así que se leen una vez del chat y se guardan para saber
-- de qué pedido es.
alter table tienda_chat_conversaciones add column if not exists cola text;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when (select count(*) from information_schema.columns where table_name = 'tienda_chat_conversaciones' and column_name in ('no_leido_en', 'no_leido_por', 'no_leido_nombre', 'cola')) = 4 then 'sí' else 'NO' end as listo;
