-- Reversa de 1058_actividad_precision.sql: quita las dos columnas nuevas de actividad_minutos (los minutos y todo lo demás siguen igual).
alter table actividad_minutos drop column if exists uso_hace_seg;
alter table actividad_minutos drop column if exists latido_en;
notify pgrst, 'reload schema';
