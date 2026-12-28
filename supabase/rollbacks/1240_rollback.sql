-- Reversa de la 1240 (la tienda de cada asesor con fechas). La Jornada vuelve a usar la tienda de `jornada_asesores` y se pierde el historial de tiendas y la tienda de cada minuto.
drop function if exists jornada_tramos_tienda(uuid[], timestamptz, timestamptz, uuid);
drop table if exists jornada_tiendas;
alter table actividad_minutos drop column if exists tienda_id;
notify pgrst, 'reload schema';
