-- Confirmación con IA › encenderla por tienda (2 dic 2026, pedido de Jhokser: solo Kenku por ahora; Oferfy y Nuvo después y ClickSi nunca, y las tiendas apagadas no deben
-- gastar crédito de IA). Hasta ahora el interruptor «Confirmación automática» era del país entero (todas las tiendas de Panamá).
--   * `tiendas.ia_confirma`: la IA analiza los pedidos de esa tienda. Apagado de entrada; solo un administrador lo enciende (Confirmación con IA › «Confirmación automática»).
--   * El interruptor del país sigue siendo el general: sin él encendido, ninguna tienda analiza. Con él, solo analizan las tiendas con `ia_confirma`.
--   * Para no cambiar nada de lo que ya funciona, las tiendas de un país con la confirmación automática ya encendida quedan encendidas.
-- Se puede correr de nuevo. Reversa: supabase/rollbacks/0994_rollback.sql
alter table tiendas add column if not exists ia_confirma boolean not null default false;
alter table tiendas add column if not exists ia_confirma_por uuid references perfiles(id) on delete set null;
alter table tiendas add column if not exists ia_confirma_en timestamptz;

update tiendas set ia_confirma = true
where ia_confirma = false
  and pais_id in (select pais_id from confirmacion_ia_config where activa is true);

notify pgrst, 'reload schema';

-- Revisión: la columna debe existir y se ve qué tiendas quedaron encendidas.
select t.nombre, p.codigo as pais, t.ia_confirma as ia_confirma
from tiendas t
left join paises p on p.id = t.pais_id
order by p.codigo, t.nombre;
