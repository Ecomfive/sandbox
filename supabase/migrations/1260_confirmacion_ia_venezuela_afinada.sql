-- Confirmación con IA › Venezuela afinada con los pedidos reales de Oferta VE (29 dic 2026, pedido de Jhokser). Se probó con 40 pedidos del historial (2.966 bajados): acertó el 100 % de lo que decidió, pero solo decidió el 37 %.
--   * 15 de los 24 sin decidir eran direcciones cortas («sector + calle», «edificio», un punto de referencia) que salieron igual con su etiqueta de zona: la dirección «completa» pedía número y referencia de más. Ahora basta una zona
--     reconocible y una seña concreta; el repartidor coordina por teléfono.
--   * Maiquetía, Catia La Mar, Caraballeda y Macuto iban por Zoom en las reglas, pero sus pedidos reales salieron con la etiqueta `laguaira` (Catia La Mar 8 de 9 con etiqueta, Caraballeda 6 de 8, Maiquetía 6 de 7): pasan a La Guaira.
--     (El código ya lo hace: src/lib/confirmacion-ia/zonas-venezuela.ts.)
--   * Solo cambia las instrucciones si siguen siendo EXACTAMENTE las de la 1229 (si el equipo las editó, no se tocan) y suma ejemplos INVENTADOS (ninguno es de un cliente).
-- Sin «on conflict». Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1260_rollback.sql

update confirmacion_ia_config c
set instrucciones = 'REGLAS DE ENTREGA DE VENEZUELA (tienda Oferta VE, confirmadas por el equipo):
1) Zonas del sistema: «ciudad» = entrega rápida en Caracas con delivery propio (24 a 48 horas); «interior» = La Guaira (delivery propio programado); «adelantado» = Zoom o MRW: el pago es siempre por adelantado.
2) Orden para decidir: (a) Los Teques, Carrizal, San Antonio de los Altos, Los Salias, Valles del Tuy, Charallave, Ocumare del Tuy, Cúa, Santa Teresa, Guarenas, Guatire, Barlovento, Higuerote y Río Chico son «adelantado» aunque el cliente diga Caracas, Distrito Capital o Miranda; (b) Vargas, La Guaira, Maiquetía, Catia La Mar, Caraballeda o Macuto: «interior» (aunque el cliente diga Caracas; Catia sin «La Mar» sí es de Caracas); (c) Caracas, Distrito Capital, Miranda, El Hatillo o un sector de Caracas (Chacao, Altamira, Las Mercedes, Catia, Petare, El Paraíso…): «ciudad»; (d) cualquier otro estado (Carabobo, Zulia, Lara, Aragua, Táchira, Mérida…): «adelantado»; (e) si no se puede ubicar, «no_se».
3) La avenida Francisco de Miranda es una calle, no el estado Miranda. San Juan, San Martín, San José y Sucre también son nombres de otros estados: mira siempre el estado.
4) Completa: un sector, urbanización, parroquia o municipio y una seña concreta (calle, edificio, quinta, local o punto de referencia). Los pedidos reales de la tienda salen con eso y el repartidor coordina por teléfono: no pidas número de casa ni una segunda referencia si ya trae sector y una seña. Incompleta solo si dice únicamente la ciudad o el estado, solo un número, o un lugar tan general que no se puede ubicar («casa verde cerca de la plaza»). Por Zoom, además, la oficina Zoom más cercana y la cédula (si faltan, pídelas en «falta»).
5) Si piden MRW es «adelantado» también (el envío cuesta 4$ y se paga por adelantado).', actualizado_en = now()
where c.pais_id = (select id from paises where codigo = 'VE') and c.instrucciones = 'REGLAS DE ENTREGA DE VENEZUELA (tienda Oferta VE, confirmadas por el equipo):
1) Zonas del sistema: «ciudad» = entrega rápida en Caracas con delivery propio (24 a 48 horas); «interior» = La Guaira (delivery propio programado); «adelantado» = Zoom o MRW: el pago es siempre por adelantado.
2) Orden para decidir: (a) Maiquetía, Catia La Mar, Caraballeda, La Guaira Centro, Los Teques, Carrizal, San Antonio de los Altos, Los Salias, Valles del Tuy, Charallave, Ocumare del Tuy, Cúa, Santa Teresa, Guarenas, Guatire, Barlovento, Higuerote y Río Chico son «adelantado» aunque el cliente diga Caracas, Distrito Capital o Miranda; (b) Vargas o La Guaira: «interior»; (c) Caracas, Distrito Capital, Miranda, El Hatillo o un sector de Caracas (Chacao, Altamira, Las Mercedes, Catia, Petare, El Paraíso…): «ciudad»; (d) cualquier otro estado (Carabobo, Zulia, Lara, Aragua, Táchira, Mérida…): «adelantado»; (e) si no se puede ubicar, «no_se».
3) La avenida Francisco de Miranda es una calle, no el estado Miranda. San Juan, San Martín, San José y Sucre también son nombres de otros estados: mira siempre el estado.
4) Completa: sector o urbanización, calle o edificio con su número y un punto de referencia. Por Zoom, además, la oficina Zoom más cercana y la cédula (si faltan, pídelas en «falta»).
5) Si piden MRW es «adelantado» también (el envío cuesta 4$ y se paga por adelantado).';

insert into confirmacion_ia_ejemplos (pais_id, direccion, ciudad, completa, falta, zona, origen, creado_por_nombre)
select p.id, v.direccion, v.ciudad, v.completa, v.falta, v.zona, 'manual', 'Sistema'
from paises p
cross join (values
  ('Urbanización Los Chorros, quinta Mirador', 'Caracas', true, null, 'ciudad'),
  ('Calle Mozart, edificio Brisas del Ávila', 'Caracas', true, null, 'ciudad'),
  ('Sector Playa Grande, calle Real, Catia La Mar', 'La Guaira', true, null, 'interior'),
  ('Maiquetía, urbanización Los Corales, calle 2', 'Vargas', true, null, 'interior'),
  ('Macuto, avenida Principal, edificio Mar', 'La Guaira', true, null, 'interior'),
  ('Caracas 500', 'Caracas', false, 'el sector o urbanización y una seña (calle, edificio o punto de referencia)', null)
) as v (direccion, ciudad, completa, falta, zona)
where p.codigo = 'VE'
  and not exists (select 1 from confirmacion_ia_ejemplos e where e.pais_id = p.id and e.direccion = v.direccion and coalesce(e.ciudad, '') = v.ciudad);

notify pgrst, 'reload schema';

-- Revisión: la primera debe decir «sí» (o «no se tocó» si el equipo había editado las instrucciones); la segunda, «sí».
select 'instrucciones de la IA' as que, case when exists (select 1 from confirmacion_ia_config c join paises p on p.id = c.pais_id where p.codigo = 'VE' and c.instrucciones = 'REGLAS DE ENTREGA DE VENEZUELA (tienda Oferta VE, confirmadas por el equipo):
1) Zonas del sistema: «ciudad» = entrega rápida en Caracas con delivery propio (24 a 48 horas); «interior» = La Guaira (delivery propio programado); «adelantado» = Zoom o MRW: el pago es siempre por adelantado.
2) Orden para decidir: (a) Los Teques, Carrizal, San Antonio de los Altos, Los Salias, Valles del Tuy, Charallave, Ocumare del Tuy, Cúa, Santa Teresa, Guarenas, Guatire, Barlovento, Higuerote y Río Chico son «adelantado» aunque el cliente diga Caracas, Distrito Capital o Miranda; (b) Vargas, La Guaira, Maiquetía, Catia La Mar, Caraballeda o Macuto: «interior» (aunque el cliente diga Caracas; Catia sin «La Mar» sí es de Caracas); (c) Caracas, Distrito Capital, Miranda, El Hatillo o un sector de Caracas (Chacao, Altamira, Las Mercedes, Catia, Petare, El Paraíso…): «ciudad»; (d) cualquier otro estado (Carabobo, Zulia, Lara, Aragua, Táchira, Mérida…): «adelantado»; (e) si no se puede ubicar, «no_se».
3) La avenida Francisco de Miranda es una calle, no el estado Miranda. San Juan, San Martín, San José y Sucre también son nombres de otros estados: mira siempre el estado.
4) Completa: un sector, urbanización, parroquia o municipio y una seña concreta (calle, edificio, quinta, local o punto de referencia). Los pedidos reales de la tienda salen con eso y el repartidor coordina por teléfono: no pidas número de casa ni una segunda referencia si ya trae sector y una seña. Incompleta solo si dice únicamente la ciudad o el estado, solo un número, o un lugar tan general que no se puede ubicar («casa verde cerca de la plaza»). Por Zoom, además, la oficina Zoom más cercana y la cédula (si faltan, pídelas en «falta»).
5) Si piden MRW es «adelantado» también (el envío cuesta 4$ y se paga por adelantado).') then 'sí' else 'no se tocó (las editó el equipo)' end as quedo
union all select 'ejemplos nuevos (6)', case when (select count(*) from confirmacion_ia_ejemplos e join paises p on p.id = e.pais_id where p.codigo = 'VE' and e.creado_por_nombre = 'Sistema' and e.direccion in ('Urbanización Los Chorros, quinta Mirador', 'Calle Mozart, edificio Brisas del Ávila', 'Sector Playa Grande, calle Real, Catia La Mar', 'Maiquetía, urbanización Los Corales, calle 2', 'Macuto, avenida Principal, edificio Mar', 'Caracas 500')) >= 6 then 'sí' else 'NO' end;
