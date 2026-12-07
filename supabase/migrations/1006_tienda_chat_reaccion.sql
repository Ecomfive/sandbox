-- Reacción con emoji en mensajes del chat de tienda (para que permanezca visible aunque iComfly no la devuelva al releer el chat).
alter table public.tienda_chat_mensajes
  add column if not exists reaccion text;
