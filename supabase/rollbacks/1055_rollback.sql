-- Reversa de 1055_cambios_drop_freno.sql
alter table ven_cambios_drop drop column if exists antes_provincia;
alter table ven_cambios_drop drop column if exists antes_canton;
alter table ven_cambios_drop drop column if exists antes_distrito;
alter table ven_cambios_drop drop column if exists antes_direccion;
alter table ven_cambios_drop drop column if exists conflicto;
select case when count(*) = 0 then 'sí' else 'no' end as reversa_lista
from information_schema.columns
where table_schema = 'public' and table_name = 'ven_cambios_drop' and column_name in ('antes_provincia', 'antes_canton', 'antes_distrito', 'antes_direccion', 'conflicto');
