-- Reversa de 1225: quita la fecha de recepción de las llegadas a puerto (se pierden las fechas guardadas).
alter table compras_llegada_items drop column if exists recepcionado_el;
notify pgrst, 'reload schema';
