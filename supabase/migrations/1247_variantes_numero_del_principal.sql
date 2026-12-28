-- Las variantes llevan el N.º correlativo de su producto principal (28 dic 2026, pedido de Hernán: «solo el correlativo del principal, las variantes ese mismo»). Hasta hoy cada variante tenía
-- el suyo (Medias de Compresión #0116, con S/M #1703 y XL #1704), aunque en Shopify ya se escribía el del principal (26 dic). El catálogo es uno solo: vale para todos los países.
--   · `skus_maestros.numero` de una variante = el de su principal, también en las que se creen o se muevan después (disparador).
--   · `numero_propio` guarda el que tenía: los SKU viejos de Shopify, los pedidos y la hoja de costos lo traen («1491/…», «0030/BASE/…») y así siguen encontrando su variante.
--   · El N.º sigue siendo único entre los productos principales.
-- Correr con el código de este cambio ya publicado. Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1247_rollback.sql

alter table skus_maestros add column if not exists numero_propio bigint;
comment on column skus_maestros.numero_propio is 'El N.º que tuvo una variante antes de llevar el de su principal (1247). Solo para reconocer SKU viejos.';
create index if not exists skus_maestros_numero_propio on skus_maestros (numero_propio) where numero_propio is not null;

drop index if exists skus_maestros_numero_unico;
create unique index skus_maestros_numero_unico on skus_maestros (workspace_id, numero) where padre_id is null;
create index if not exists skus_maestros_numero on skus_maestros (numero);

create or replace function skus_maestros_numero_de_variante() returns trigger
language plpgsql as $$
begin
  if new.padre_id is not null then
    -- Un producto suelto que pasa a ser variante deja anotado el N.º con el que se conocía.
    if tg_op = 'UPDATE' and old.padre_id is null then new.numero_propio := coalesce(new.numero_propio, old.numero); end if;
    new.numero := coalesce((select p.numero from skus_maestros p where p.id = new.padre_id), new.numero);
  elsif tg_op = 'UPDATE' and old.padre_id is not null then
    -- Una variante que se separa recupera su N.º, o recibe uno nuevo.
    new.numero := coalesce(new.numero_propio, nextval('skus_maestros_numero_seq'));
    new.numero_propio := null;
  end if;
  return new;
end;
$$;
drop trigger if exists skus_maestros_numero_de_variante on skus_maestros;
create trigger skus_maestros_numero_de_variante before insert or update of padre_id, numero on skus_maestros
  for each row execute function skus_maestros_numero_de_variante();

update skus_maestros h set numero_propio = h.numero, numero = p.numero
from skus_maestros p where p.id = h.padre_id and h.numero <> p.numero and h.numero_propio is null;

-- El producto de una línea por su N.º: el principal; si es el N.º viejo de una variante, esa variante (0992).
create or replace function fin_producto_de_linea(p_sku_id uuid, p_sku text)
returns uuid
language sql
stable
set search_path = public
as $$
  select coalesce(
    p_sku_id,
    (select s.id from skus_maestros s
      where btrim(coalesce(p_sku, '')) ~ '^#?[0-9]{1,6}$' and s.padre_id is null and s.numero = nullif(regexp_replace(p_sku, '[^0-9]', '', 'g'), '')::bigint
      limit 1),
    (select s.id from skus_maestros s
      where btrim(coalesce(p_sku, '')) ~ '^#?[0-9]{1,6}$' and s.numero_propio = nullif(regexp_replace(p_sku, '[^0-9]', '', 'g'), '')::bigint
      limit 1),
    (select s.id from skus_maestros s where upper(btrim(s.codigo)) = upper(btrim(p_sku)) and btrim(coalesce(p_sku, '')) <> '' limit 1)
  );
$$;

-- La misma regla para muchos SKU a la vez (1233).
create or replace function fin_productos_de_skus(p_skus text[])
returns table (sku text, pid uuid)
language sql
stable
rows 3000
set search_path = public
as $$
  select d.sku, coalesce(n.id, c.id)
  from (select distinct t.sku from unnest(p_skus) as t(sku) where btrim(t.sku) <> '') d
  left join (
    select distinct on (x.numero) x.numero, x.id
    from (
      select s.numero, s.id, 0 as orden from skus_maestros s where s.padre_id is null and s.numero is not null
      union all
      select s.numero_propio, s.id, 1 from skus_maestros s where s.numero_propio is not null
    ) x
    order by x.numero, x.orden, x.id
  ) n
    on n.numero = case when btrim(d.sku) ~ '^#?[0-9]{1,6}$' then nullif(regexp_replace(d.sku, '[^0-9]', '', 'g'), '')::bigint end
  left join (select distinct on (upper(btrim(s.codigo))) upper(btrim(s.codigo)) as codigo, s.id from skus_maestros s order by upper(btrim(s.codigo)), s.id) c
    on c.codigo = upper(btrim(d.sku))
$$;

notify pgrst, 'reload schema';

select case when count(*) filter (where h.numero is distinct from p.numero) = 0 then 'sí, quedó' else 'revisar' end as quedo_1247,
  count(*) as variantes, count(h.numero_propio) as con_su_numero_anterior_guardado, count(distinct h.padre_id) as productos
from skus_maestros h join skus_maestros p on p.id = h.padre_id;
