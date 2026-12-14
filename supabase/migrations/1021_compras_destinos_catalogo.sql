-- 1021 · Compras: «Tienda» pasa a llamarse «Destino» y sus opciones y las de Etiquetas quedan en un catálogo fijo (14 dic 2026, pedido de Hernán para Francis).
-- Reversa: supabase/rollbacks/1021_rollback.sql. Se puede correr dos veces.
--
-- Hasta hoy la lista para elegir salía de las compras: una opción sin compras desaparecía. Ahora cada opción vive en su tabla
-- (`wms_compras_tiendas` para Destino, `wms_compras_etiquetas`) aunque tenga 0 compras, y solo se va si alguien la elimina.
-- Lo que se escriba nuevo en una compra entra solo al catálogo (disparador), con el país de esa compra.
-- Cada destino dice de qué países es (`paises`; vacío = general, para todos) y en qué lugar va (`orden`).
-- Queda la lista oficial; MELI y «EcomFive» (sin uso) se eliminan, y MELI se quita de las 2 compras de México que lo tenían.

-- 1) Catálogo de destinos: países, orden y color opcional (sin color, uno automático por su nombre).
alter table wms_compras_tiendas add column if not exists paises text[] not null default '{}';
alter table wms_compras_tiendas add column if not exists orden integer not null default 1000;
alter table wms_compras_tiendas alter column color drop not null;
alter table wms_compras_etiquetas alter column color drop not null;

-- 2) Las opciones oficiales, en su orden. Las que ya existen conservan su color.
insert into wms_compras_tiendas (nombre, paises, orden) values
  ('Ecomfive 🇵🇦', '{}', 10), ('Ecomfive 🇲🇽', '{}', 11), ('Ecomfive 🇨🇷', '{}', 12), ('Ecomfive 🇻🇪', '{}', 13),
  ('Ecomfive 🇭🇳', '{}', 14), ('Ecomfive 🇳🇮', '{}', 15), ('Ecomfive Importadora', '{}', 16),
  ('Dropi', '{PA,MX}', 20), ('Tiendas', '{PA}', 21), ('Mixto', '{PA}', 22), ('Nuvo', '{PA}', 23), ('Kenku', '{PA}', 24),
  ('ClickSy', '{PA}', 25), ('Oferfy', '{PA}', 26), ('Oficina', '{PA}', 27),
  ('DropLatam', '{MX}', 30),
  ('Plataformas', '{CR}', 40), ('Exclusivo', '{CR}', 41)
on conflict (nombre) do update set paises = excluded.paises, orden = excluded.orden;

-- 3) Fuera MELI (y de sus compras, con la línea en la Actividad) y lo viejo sin compras que no es oficial.
insert into wms_compra_eventos (compra_id, campo, valor_antes, valor_despues, autor, origen)
select id, 'tienda', array_to_string(tiendas, ', '), coalesce(nullif(array_to_string(array_remove(tiendas, 'MELI'), ', '), ''), '—'), 'Sistema (destinos oficiales)', 'sistema'
from wms_compras where 'MELI' = any(tiendas)
on conflict do nothing;
update wms_compras set tiendas = array_remove(tiendas, 'MELI'), actualizado_en = now() where 'MELI' = any(tiendas);
delete from wms_compras_tiendas t
where t.orden >= 1000
  and not exists (select 1 from wms_compras c where t.nombre = any(c.tiendas));

-- 4) Las etiquetas que ya están en alguna compra entran al catálogo (sin color: usan el automático hasta que se elija).
insert into wms_compras_etiquetas (nombre)
select distinct btrim(e) from wms_compras, unnest(etiquetas) e where btrim(e) <> ''
on conflict (nombre) do nothing;

-- 5) Lo nuevo que se escriba en una compra entra solo al catálogo, con el país de la compra (Importadora: general).
create or replace function wms_compras_catalogos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pais text;
begin
  if coalesce(array_length(new.tiendas, 1), 0) > 0 then
    if new.tipo is distinct from 'importacion' then
      select codigo into v_pais from paises where id = new.pais_id;
    end if;
    insert into wms_compras_tiendas (nombre, paises)
    select distinct btrim(t), case when v_pais is null then '{}'::text[] else array[v_pais] end
    from unnest(new.tiendas) t where btrim(t) <> ''
    on conflict (nombre) do nothing;
  end if;
  if coalesce(array_length(new.etiquetas, 1), 0) > 0 then
    insert into wms_compras_etiquetas (nombre)
    select distinct btrim(e) from unnest(new.etiquetas) e where btrim(e) <> ''
    on conflict (nombre) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function wms_compras_catalogos() from public, anon, authenticated;

drop trigger if exists wms_compras_catalogos on wms_compras;
create trigger wms_compras_catalogos after insert or update of tiendas, etiquetas on wms_compras
for each row execute function wms_compras_catalogos();

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when (select count(*) from information_schema.columns where table_name = 'wms_compras_tiendas' and column_name in ('paises', 'orden')) = 2
   and (select count(*) from wms_compras_tiendas where orden < 1000) = 18
   and not exists (select 1 from wms_compras_tiendas where nombre = 'MELI')
   and not exists (select 1 from wms_compras where 'MELI' = any(tiendas))
   and exists (select 1 from pg_trigger where tgname = 'wms_compras_catalogos')
  then 'quedó: ' || (select count(*) from wms_compras_tiendas) || ' destinos y ' || (select count(*) from wms_compras_etiquetas) || ' etiquetas en el catálogo'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
