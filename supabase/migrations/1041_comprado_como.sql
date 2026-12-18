-- «Ya se compra como» (17 dic 2026, pedido de Hernán): varios «winners sin comprar» ya se compraban con otra ficha (otro nombre o
-- proveedor). Sin unir las fichas, aquí se anota con cuál se compra cada uno y deja de salir como sin comprar.

create table if not exists producto_comprado_como (
  sku_maestro_id uuid primary key references skus_maestros(id) on delete cascade,
  como_sku_id uuid not null references skus_maestros(id) on delete cascade,
  marcado_por uuid,
  marcado_en timestamptz not null default now()
);

alter table producto_comprado_como enable row level security;

-- Los 12 confirmados con la foto el 17 dic 2026. No pisa lo ya marcado.
insert into producto_comprado_como (sku_maestro_id, como_sku_id)
select w.id, c.id
from (values
  ('ACEITE/DESPUES/AFEITADO', 'TONICO/DEPILACION/TRULY/GLAZED/DONUT'),
  ('AUXILIAR/ENCENDIDO', 'AUXILIAR/PARTIDA'),
  ('COMPLEJO/NATURAL/NAD', 'NAD/RESVERATROL/REUS'),
  ('BOLSO/BANDOLERO', 'BOLSO/BANDOLERO/MULTICHIC/BEIGE'),
  ('TIRAS/BLANQUEADORAS/V34', 'HISMILE/TIRAS/BLANQUEADORAS'),
  ('CAMISA/STRETCH/ELEGANCE', 'CAMISA/STRETCH/CABALLERO'),
  ('KIT/TERAPIA/PASIVA', 'ESTIMULADOR/MUSCULAR/ELECTRICO'),
  ('BOLSO/NAYLA/GRAN', 'BOLSO/NAYLA/GRAN/VERDE'),
  ('SOPORTE/ABDOMINALES', 'RUEDA/ABDOMINAL'),
  ('PETER/THOMAS/ROTH', 'PETER/THOMAS/ROTH/2'),
  ('ACEITE/CYPERUS/ROTUNDUS', 'ACEITE/REMOVEDOR/VELLOS'),
  ('INHALADRO/BEEBREATHE', 'BEEBREATHE/INHALADOR')
) as v(codigo, como)
join skus_maestros w on w.codigo = v.codigo
join skus_maestros c on c.codigo = v.como
on conflict (sku_maestro_id) do nothing;

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when (select count(*) from producto_comprado_como) >= 12 then 'QUEDÓ: ' || (select count(*) from producto_comprado_como) || ' productos marcados como ya comprados'
  else 'REVISAR: solo se marcaron ' || (select count(*) from producto_comprado_como) || ' de 12'
end as resultado;
