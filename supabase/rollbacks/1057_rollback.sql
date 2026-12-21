-- Reversa de 1057_puestos_pais.sql.
alter table puestos drop constraint if exists puestos_pais_codigo;
alter table puestos drop column if exists pais;
