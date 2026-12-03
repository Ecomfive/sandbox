-- «Marcar como leído» en el chat de WhatsApp de una tienda (3 dic 2026, pedido de Jhokser): un chat que ya no necesita respuesta («Ok», «gracias») sale de
-- «Sin responder» hasta que el cliente vuelva a escribir. iComfly no guarda esto: se anota aquí quién lo marcó, cuándo y hasta qué mensaje.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/0385_rollback.sql

alter table tienda_chat_conversaciones add column if not exists atendido_en timestamptz;
alter table tienda_chat_conversaciones add column if not exists atendido_por text;
alter table tienda_chat_conversaciones add column if not exists atendido_mensaje bigint;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when (select count(*) from information_schema.columns where table_name = 'tienda_chat_conversaciones' and column_name in ('atendido_en', 'atendido_por', 'atendido_mensaje')) = 3 then 'sí' else 'NO' end as listo;
