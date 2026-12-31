-- Reversa de la 1268: quita la lista de mensajes del chat que se reintentan solos (los mensajes ya enviados siguen en iComfly; lo que estuviera pendiente deja de reintentarse).
drop table if exists tienda_chat_salida;
notify pgrst, 'reload schema';
