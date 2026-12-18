-- Chat de WhatsApp de un pedido: el número equivocado deja de salir (17 dic 2026, pedido de Jhokser). A veces el teléfono del pedido en Shopify está mal y el cliente escribe desde
-- otro número nombrando el pedido: la ficha deja «usar ese número» (se cambia en Shopify y en el sistema) o «quitar este chat del pedido». `pedidos_descartados` guarda los números
-- de pedido con los que esa conversación ya no se relaciona, para que no vuelva a salir como «otro número» de ese pedido.
-- Con RLS y sin políticas: solo el servidor (la tabla ya lo tiene). Se puede correr más de una vez. Reversa: supabase/rollbacks/1040_rollback.sql
alter table tienda_chat_conversaciones add column if not exists pedidos_descartados text[] not null default '{}';
notify pgrst, 'reload schema';
