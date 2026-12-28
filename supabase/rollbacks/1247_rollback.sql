-- Reversa de la 1247: cada variante vuelve a su N.º propio (las creadas después reciben uno nuevo).
drop trigger if exists skus_maestros_numero_de_variante on skus_maestros;
drop function if exists skus_maestros_numero_de_variante();
update skus_maestros set numero = coalesce(numero_propio, nextval('skus_maestros_numero_seq')) where padre_id is not null;
drop index if exists skus_maestros_numero_unico;
create unique index skus_maestros_numero_unico on skus_maestros (workspace_id, numero);
drop index if exists skus_maestros_numero;
create or replace function fin_producto_de_linea(p_sku_id uuid, p_sku text)
returns uuid
language sql
stable
set search_path = public
as $$
  select coalesce(
    p_sku_id,
    (select s.id from skus_maestros s
      where btrim(coalesce(p_sku, '')) ~ '^#?[0-9]{1,6}$' and s.numero = nullif(regexp_replace(p_sku, '[^0-9]', '', 'g'), '')::bigint
      limit 1),
    (select s.id from skus_maestros s where upper(btrim(s.codigo)) = upper(btrim(p_sku)) and btrim(coalesce(p_sku, '')) <> '' limit 1)
  );
$$;
create or replace function fin_productos_de_skus(p_skus text[])
returns table (sku text, pid uuid)
language sql
stable
rows 3000
set search_path = public
as $$
  select d.sku, coalesce(n.id, c.id)
  from (select distinct t.sku from unnest(p_skus) as t(sku) where btrim(t.sku) <> '') d
  left join (select distinct on (s.numero) s.numero, s.id from skus_maestros s where s.numero is not null order by s.numero, s.id) n
    on n.numero = case when btrim(d.sku) ~ '^#?[0-9]{1,6}$' then nullif(regexp_replace(d.sku, '[^0-9]', '', 'g'), '')::bigint end
  left join (select distinct on (upper(btrim(s.codigo))) upper(btrim(s.codigo)) as codigo, s.id from skus_maestros s order by upper(btrim(s.codigo)), s.id) c
    on c.codigo = upper(btrim(d.sku))
$$;
drop index if exists skus_maestros_numero_propio;
alter table skus_maestros drop column if exists numero_propio;
notify pgrst, 'reload schema';
select 'revertida la 1247' as resultado;
