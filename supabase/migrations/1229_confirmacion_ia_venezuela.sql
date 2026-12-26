-- Confirmación con IA › Venezuela (28 dic 2026, pedido de Jhokser, con el prompt del bot de Lilibot de la tienda Oferta VE). Todavía no hay tienda conectada: queda montado y apagado.
--   * Configuración de Venezuela: distingue zonas y usa las etiquetas provisionales CARACAS y LA GUAIRA (la de Zoom no lleva etiqueta de envío: queda «En espera de pago»). Se ajustan con las
--     etiquetas reales cuando bajen los pedidos de la tienda. No toca `activa` ni `enviar_mensajes` (apagados de entrada).
--   * Instrucciones de la IA (solo si todavía no hay ninguna) y direcciones de ejemplo INVENTADAS (nombres de lugares reales, señas inventadas): ninguna es de un cliente.
-- Las reglas de zona por palabras (Zoom, La Guaira, entrega rápida) viven en el código (src/lib/confirmacion-ia/zonas-venezuela.ts) y se suman a las palabras de zona del equipo.
-- Sin «on conflict»: desde la 1207 la llave de `confirmacion_ia_config` es (workspace_id, pais_id). Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1229_rollback.sql

update confirmacion_ia_config c
set distingue_zona = true, etiqueta_ciudad = 'CARACAS', etiqueta_interior = 'LA GUAIRA', actualizado_en = now()
where c.pais_id = (select id from paises where codigo = 'VE') and c.etiqueta_ciudad is null;

insert into confirmacion_ia_config (pais_id, distingue_zona, etiqueta_ciudad, etiqueta_interior)
select p.id, true, 'CARACAS', 'LA GUAIRA' from paises p
where p.codigo = 'VE' and not exists (select 1 from confirmacion_ia_config c where c.pais_id = p.id);

update confirmacion_ia_config c
set instrucciones = 'REGLAS DE ENTREGA DE VENEZUELA (tienda Oferta VE, confirmadas por el equipo):
1) Zonas del sistema: «ciudad» = entrega rápida en Caracas con delivery propio (24 a 48 horas); «interior» = La Guaira (delivery propio programado); «adelantado» = Zoom o MRW: el pago es siempre por adelantado.
2) Orden para decidir: (a) Maiquetía, Catia La Mar, Caraballeda, La Guaira Centro, Los Teques, Carrizal, San Antonio de los Altos, Los Salias, Valles del Tuy, Charallave, Ocumare del Tuy, Cúa, Santa Teresa, Guarenas, Guatire, Barlovento, Higuerote y Río Chico son «adelantado» aunque el cliente diga Caracas, Distrito Capital o Miranda; (b) Vargas o La Guaira: «interior»; (c) Caracas, Distrito Capital, Miranda, El Hatillo o un sector de Caracas (Chacao, Altamira, Las Mercedes, Catia, Petare, El Paraíso…): «ciudad»; (d) cualquier otro estado (Carabobo, Zulia, Lara, Aragua, Táchira, Mérida…): «adelantado»; (e) si no se puede ubicar, «no_se».
3) La avenida Francisco de Miranda es una calle, no el estado Miranda. San Juan, San Martín, San José y Sucre también son nombres de otros estados: mira siempre el estado.
4) Completa: sector o urbanización, calle o edificio con su número y un punto de referencia. Por Zoom, además, la oficina Zoom más cercana y la cédula (si faltan, pídelas en «falta»).
5) Si piden MRW es «adelantado» también (el envío cuesta 4$ y se paga por adelantado).'
where c.pais_id = (select id from paises where codigo = 'VE') and c.instrucciones is null;

insert into confirmacion_ia_ejemplos (pais_id, direccion, ciudad, completa, falta, zona, origen, creado_por_nombre)
select p.id, v.direccion, v.ciudad, v.completa, v.falta, v.zona, 'manual', 'Sistema'
from paises p
cross join (values
  ('Av. Francisco de Miranda, edificio Atlántida, piso 4, apto 4-B, frente al Centro Plaza', 'Chacao', true, null, 'ciudad'),
  ('Calle Los Mangos con avenida Principal, quinta Villa Rosa, casa 12, cerca del Farmatodo', 'Las Mercedes', true, null, 'ciudad'),
  ('Urbanización El Paraíso, avenida Principal, edificio Don Pedro, apto 3C, frente a la plaza', 'Caracas', true, null, 'ciudad'),
  ('Calle principal de Catia, casa 7, al lado de la panadería', 'Distrito Capital', true, null, 'ciudad'),
  ('Urbanización Los Corales, calle 4, casa 20, al lado de la bodega', 'La Guaira', true, null, 'interior'),
  ('Avenida Soublette, edificio Mar Azul, piso 2, apto 5, frente al mercado', 'Vargas', true, null, 'interior'),
  ('Urbanización La Floresta, calle 3, casa 8, cerca de la plaza', 'Guarenas, Miranda', true, null, 'adelantado'),
  ('Sector Centro, calle principal, casa 15, cerca de la plaza Bolívar', 'Los Teques, Miranda', true, null, 'adelantado'),
  ('Urbanización Prebo, avenida 3, edificio Torre Sur, apto 6, frente a la panadería', 'Valencia, Carabobo', true, null, 'adelantado'),
  ('Avenida 5 de Julio, sector Pomona, casa 22, cerca de la clínica', 'Maracaibo, Zulia', true, null, 'adelantado'),
  ('Barrio El Centro, calle 7, casa 3, cerca de la iglesia', 'Barquisimeto, Lara', true, null, 'adelantado'),
  ('Urbanización Santa Inés, calle 2, casa 10, diagonal a la panadería', 'San Cristóbal, Táchira', true, null, 'adelantado'),
  ('Chacao', 'Chacao', false, 'la calle o el edificio con su número y un punto de referencia', null),
  ('Caracas', 'Caracas', false, 'el sector o urbanización, la calle o el edificio y un punto de referencia', null),
  ('Calle 5 casa 3', 'Valencia, Carabobo', false, 'la urbanización o el sector y un punto de referencia', null),
  ('Casa verde cerca de la plaza', 'Caracas', false, 'el sector o urbanización y la calle', null)
) as v (direccion, ciudad, completa, falta, zona)
where p.codigo = 'VE'
  and not exists (select 1 from confirmacion_ia_ejemplos e where e.pais_id = p.id and e.direccion = v.direccion and coalesce(e.ciudad, '') = v.ciudad);

notify pgrst, 'reload schema';

-- Revisión: las tres deben decir «sí».
select 'configuración de Venezuela' as que, case when exists (select 1 from confirmacion_ia_config c join paises p on p.id = c.pais_id where p.codigo = 'VE' and c.distingue_zona) then 'sí' else 'NO' end as quedo
union all select 'instrucciones de la IA', case when exists (select 1 from confirmacion_ia_config c join paises p on p.id = c.pais_id where p.codigo = 'VE' and c.instrucciones is not null) then 'sí' else 'NO' end
union all select 'ejemplos (16)', case when (select count(*) from confirmacion_ia_ejemplos e join paises p on p.id = e.pais_id where p.codigo = 'VE' and e.creado_por_nombre = 'Sistema') >= 16 then 'sí' else 'NO' end;
