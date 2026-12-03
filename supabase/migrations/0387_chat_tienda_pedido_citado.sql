-- El número de pedido que aparece en el chat de WhatsApp de una tienda (3 dic 2026, pedido de Jhokser): muchos clientes escriben desde otro número y dicen
-- «hice el pedido #45054». Se guarda para vincular la conversación con ese pedido. `citado_hasta` es hasta qué mensaje se miró, para no releer lo mismo.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/0387_rollback.sql

alter table tienda_chat_conversaciones add column if not exists pedido_citado text;
alter table tienda_chat_conversaciones add column if not exists citado_hasta text;
create index if not exists tienda_chat_conversaciones_citado on tienda_chat_conversaciones (tienda_id, pedido_citado) where pedido_citado is not null;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when (select count(*) from information_schema.columns where table_name = 'tienda_chat_conversaciones' and column_name in ('pedido_citado', 'citado_hasta')) = 2 then 'sí' else 'NO' end as listo;
