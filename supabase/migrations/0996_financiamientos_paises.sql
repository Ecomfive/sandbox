-- 0996 · Financiamientos por país y cuentas entre países (pedido de María José, Oceans, 2 dic 2026).
-- Reversa: supabase/rollbacks/0996_rollback.sql. Se puede correr dos veces.
--
-- 1. Cada financiamiento (lo que un financista como Ortoped&Co fondea de una orden de compra) dice para qué país es la
--    compra (`pais_financiado`) y quién lo paga (`pais_paga`): muchas veces Panamá paga los de Costa Rica o México.
--    Los movimientos de un mismo financiamiento (capital, costo y pago) comparten `financiamiento` (la tarea de ClickUp
--    o un id del sistema).
-- 2. Cuando el país que paga no es el del financiamiento, el pago deja solo un préstamo entre los dos países (la cuenta por
--    cobrar del que pagó y la cuenta por pagar del otro): es un movimiento `origen = 'sistema'` con `vinculo_de` = el
--    pago que lo originó (si el pago se borra, se borra con él).
-- 3. `segmento` agrupa lo que se debe (Financiamientos, Entre países, Intertiendas…) en Préstamos del grupo y en Cuentas
--    por cobrar y por pagar, y `pais` dice de qué país es cada documento de la cartera.
-- 4. `fin_grupo_partes.pais`: la empresa del grupo de cada país (así el sistema sabe a quién cargarle cada cosa).
-- 5. `origen = 'excel'`: lo importado de los estados de cuenta entre países que lleva Francis.

alter table fin_grupo_movimientos add column if not exists financiamiento text check (financiamiento is null or char_length(financiamiento) between 1 and 80);
alter table fin_grupo_movimientos add column if not exists pais_financiado text check (pais_financiado is null or pais_financiado ~ '^[A-Z]{2}$');
alter table fin_grupo_movimientos add column if not exists pais_paga text check (pais_paga is null or pais_paga ~ '^[A-Z]{2}$');
alter table fin_grupo_movimientos add column if not exists segmento text check (segmento is null or segmento in ('financiamientos', 'entre_paises', 'intertiendas', 'proveedores', 'clientes', 'socios', 'otros'));
alter table fin_grupo_movimientos add column if not exists vinculo_de uuid references fin_grupo_movimientos(id) on delete cascade;
create index if not exists fin_grupo_mov_financiamiento on fin_grupo_movimientos (financiamiento) where financiamiento is not null;
create index if not exists fin_grupo_mov_vinculo on fin_grupo_movimientos (vinculo_de) where vinculo_de is not null;

do $$
declare
  r record;
begin
  for r in
    select c.conname from pg_constraint c
    where c.conrelid = 'fin_grupo_movimientos'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%origen%'
  loop
    execute format('alter table fin_grupo_movimientos drop constraint %I', r.conname);
  end loop;
  alter table fin_grupo_movimientos add constraint fin_grupo_movimientos_origen_check check (origen in ('manual', 'clickup', 'libro', 'sistema', 'excel'));
end $$;

alter table fin_grupo_partes add column if not exists pais text check (pais is null or pais ~ '^[A-Z]{2}$');
create unique index if not exists fin_grupo_partes_pais on fin_grupo_partes (pais) where pais is not null;
update fin_grupo_partes set pais = v.pais
from (values ('Ecomfive Panamá', 'PA'), ('Ecomfive Costa Rica', 'CR'), ('Ecomfive México', 'MX'), ('Ecomfive Venezuela', 'VE')) as v(nombre, pais)
where lower(btrim(fin_grupo_partes.nombre)) = lower(v.nombre) and fin_grupo_partes.pais is null and fin_grupo_partes.clase = 'empresa'
  and not exists (select 1 from fin_grupo_partes o where o.pais = v.pais);

alter table fin_cartera add column if not exists segmento text check (segmento is null or segmento in ('financiamientos', 'entre_paises', 'intertiendas', 'proveedores', 'clientes', 'socios', 'otros'));
alter table fin_cartera add column if not exists pais text check (pais is null or pais ~ '^[A-Z]{2}$');

notify pgrst, 'reload schema';

-- Revisión: las empresas con su país y cuántos movimientos de financistas hay (los de ClickUp se completan al importar).
select p.nombre, p.clase, p.pais,
       (select count(*) from fin_grupo_movimientos m where m.acreedor_id = p.id or m.deudor_id = p.id) as movimientos
from fin_grupo_partes p
order by p.orden, p.nombre;
