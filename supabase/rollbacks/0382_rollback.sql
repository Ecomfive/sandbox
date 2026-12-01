-- Reversa de 0382 (novedades de Servientrega). Los avisos ya enviados quedan; se quitan las columnas de control y el evento.
-- El tipo «novedad» de los avisos personales se deja (quitarlo rompería los avisos ya guardados).
delete from compras_avisos_destinatarios where evento = 'novedad_servientrega';
alter table compras_avisos_destinatarios drop constraint if exists compras_avisos_destinatarios_evento_check;
alter table compras_avisos_destinatarios add constraint compras_avisos_destinatarios_evento_check check (evento in ('llegada_puerto', 'llegada_bodega', 'pago_adelantado'));
drop index if exists tienda_guias_con_novedad;
alter table tienda_guias drop column if exists novedad_gestionada_en;
alter table tienda_guias drop column if exists novedad_gestionada_por;
alter table tienda_guias drop column if exists novedad_gestionada;
alter table tienda_guias drop column if exists novedad_avisada;
notify pgrst, 'reload schema';
