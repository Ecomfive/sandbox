-- Chat de WhatsApp de un pedido: un chat quitado vuelve a salir si el cliente escribe de nuevo, y la ficha guarda todos los números del pedido (22 dic 2026, pedido de Jhokser).
-- #3126 de Kenku: una asesora quitó el chat del otro número del cliente (migración 1040) y, al seguir escribiendo por ahí, los mensajes quedaron sin salir en la ficha del pedido.
--   · `descartados_en`: cuándo se quitó cada pedido de esa conversación (número de pedido -> fecha). Un mensaje del cliente posterior a esa fecha la vuelve a mostrar arriba del chat.
--     Lo quitado antes de esta migración no trae fecha: vuelve a salir mientras tenga mensajes del cliente sin responder.
--   · `ven_ordenes_clientes.telefonos_otros`: los teléfonos que el pedido tuvo como principal («Usar este número en el pedido»). Siguen en la ficha, en «Cliente y dirección».
-- Con RLS y sin políticas, como el resto: solo el servidor. Se puede correr más de una vez. Reversa: supabase/rollbacks/1075_rollback.sql
alter table tienda_chat_conversaciones add column if not exists descartados_en jsonb not null default '{}'::jsonb;
alter table ven_ordenes_clientes add column if not exists telefonos_otros text[] not null default '{}';
notify pgrst, 'reload schema';

select 'quedó: descartados_en y telefonos_otros' as resultado,
  (select count(*) from information_schema.columns where table_name = 'tienda_chat_conversaciones' and column_name = 'descartados_en') as descartados_en,
  (select count(*) from information_schema.columns where table_name = 'ven_ordenes_clientes' and column_name = 'telefonos_otros') as telefonos_otros;
