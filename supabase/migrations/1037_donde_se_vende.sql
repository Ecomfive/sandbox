-- «Dónde se vende» (17 dic 2026, pedido de Hernán): antes de pedir un producto ganador se mira si la competencia ya lo vende, país por
-- país, y con eso se decide si se pide y cuánto. La competencia sale de los catálogos que ya se leen; aquí se guarda lo que escribe la
-- gente: la palabra clave con que se buscan los parecidos y, por país, quién lo anuncia, la decisión y las unidades del primer pedido.

alter table skus_maestros add column if not exists palabras_clave text;

create table if not exists producto_mercado (
  sku_maestro_id uuid not null references skus_maestros(id) on delete cascade,
  pais_id uuid not null references paises(id),
  anunciantes text,
  anunciantes_fecha date,
  -- null = la propuesta del sistema.
  decision text check (decision in ('pedir_prueba', 'no_pedir')),
  cantidad integer check (cantidad between 1 and 1000000),
  actualizado_por uuid,
  actualizado_en timestamptz not null default now(),
  primary key (sku_maestro_id, pais_id)
);

alter table producto_mercado enable row level security;

-- Los tres suplementos de la prueba: su palabra clave y lo visto en la biblioteca de anuncios de Meta el 17 dic 2026. No pisa lo ya escrito.
update skus_maestros set palabras_clave = 'maca -shampoo -champu -capilar -cabello -mascarilla -keratina -aceite -karseell -karssell -colageno' where codigo = 'MACA/MENS/POWER' and palabras_clave is null;
update skus_maestros set palabras_clave = 'ceylan, ceylon, ceilan' where codigo = 'CEYLON/CINNAMON' and palabras_clave is null;
update skus_maestros set palabras_clave = 'd3 k2' where codigo = 'VITAMINA/D3/K2' and palabras_clave is null;

insert into producto_mercado (sku_maestro_id, pais_id, anunciantes, anunciantes_fecha)
select s.id, p.id, v.anunciantes, date '2026-12-17'
from (values
  ('MACA/MENS/POWER', 'PA', 'Hematros, A Granel Market, Hugo en Línea, Panamarket.store, Botania'),
  ('MACA/MENS/POWER', 'CR', 'Trayendo Costa Rica, Tuproductocr, Longa Vida, Hematros'),
  ('MACA/MENS/POWER', 'MX', 'Natural Remedia, Fitplus Oaxaca, Edwin Vs'),
  ('CEYLON/CINNAMON', 'PA', 'Herbax (gotas), Botania'),
  ('CEYLON/CINNAMON', 'CR', 'Botania'),
  ('CEYLON/CINNAMON', 'MX', 'Aurora Labs, Serelia, Cortisol en Control'),
  ('VITAMINA/D3/K2', 'PA', 'Nujimé, Vegetology'),
  ('VITAMINA/D3/K2', 'CR', 'Longa Vida, Aluna Macrobiótica, NaturaSalud, Eclatant, Vegetology'),
  ('VITAMINA/D3/K2', 'MX', 'Queriva, Distribuidora La Única, Naturelix')
) as v(codigo, pais, anunciantes)
join skus_maestros s on s.codigo = v.codigo
join paises p on p.codigo = v.pais
on conflict (sku_maestro_id, pais_id) do nothing;

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when (select count(*) from skus_maestros where codigo in ('MACA/MENS/POWER', 'CEYLON/CINNAMON', 'VITAMINA/D3/K2') and palabras_clave is not null) = 3
   and (select count(*) from producto_mercado m join skus_maestros s on s.id = m.sku_maestro_id where s.codigo in ('MACA/MENS/POWER', 'CEYLON/CINNAMON', 'VITAMINA/D3/K2')) = 9
  then 'QUEDÓ: 3 palabras clave y 9 anunciantes'
  else 'REVISAR: falta algo'
end as resultado;
