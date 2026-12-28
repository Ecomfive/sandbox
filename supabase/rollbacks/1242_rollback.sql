-- Reversa de la 1242: quita el respaldo de los chats de iComfly (solo es una copia: iComfly sigue teniendo todo).
drop table if exists tienda_chats_icomfly;
notify pgrst, 'reload schema';
