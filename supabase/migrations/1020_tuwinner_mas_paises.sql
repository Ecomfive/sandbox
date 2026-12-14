-- Tu Winner: Colombia, Ecuador y Guatemala (14 dic 2026, pedido de Hernán: «también me gustaría que metieras Guatemala, Ecuador y Colombia»).
-- La tabla de productos solo aceptaba Panamá y México.
alter table tuwinner_productos drop constraint if exists tuwinner_productos_pais_check;
alter table tuwinner_productos add constraint tuwinner_productos_pais_check check (pais in ('PA', 'MX', 'CO', 'EC', 'GT'));

-- Revisión: debe decir «quedó».
select case when pg_get_constraintdef(oid) like '%GT%' then 'quedó' else 'revisar' end as resultado
from pg_constraint where conname = 'tuwinner_productos_pais_check';
