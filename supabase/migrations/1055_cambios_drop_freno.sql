-- Costa Rica (19 dic 2026, Hernán: «agrega el freno»): «Actualizar en Drop» no pisa una dirección que alguien cambió directo en Drop. Al guardar el cambio, el sistema anota la
-- dirección que tenía antes; al pasarlo, la extensión lee lo que hay en Drop y, si no viene del sistema (ni la de antes ni la nueva), no la toca: el cambio queda con error y
-- `conflicto`, mostrando lo que hay en Drop, y solo se pasa con «Pasar de todas formas».
-- Reversa: supabase/rollbacks/1055_rollback.sql

alter table ven_cambios_drop add column if not exists antes_provincia text;
alter table ven_cambios_drop add column if not exists antes_canton text;
alter table ven_cambios_drop add column if not exists antes_distrito text;
alter table ven_cambios_drop add column if not exists antes_direccion text;
alter table ven_cambios_drop add column if not exists conflicto boolean not null default false;

-- Revisión: dice si quedó.
select case when count(*) = 5 then 'sí' else 'no' end as columnas_listas
from information_schema.columns
where table_schema = 'public' and table_name = 'ven_cambios_drop' and column_name in ('antes_provincia', 'antes_canton', 'antes_distrito', 'antes_direccion', 'conflicto');
