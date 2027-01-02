-- Reversa de la 1283: quita la presencia en iComfly guardada (Rendimiento y la Jornada dejan de mostrar «Conectado en iComfly»).
drop table if exists icomfly_presencia;
notify pgrst, 'reload schema';
