-- Reversa de la 1040: los chats descartados de un pedido vuelven a salir como «otro número».
alter table tienda_chat_conversaciones drop column if exists pedidos_descartados;
notify pgrst, 'reload schema';
