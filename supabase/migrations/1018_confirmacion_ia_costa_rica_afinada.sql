-- Confirmación con IA › Costa Rica afinada con los pedidos reales de Nuvo (14 dic 2026, pedido de Jhokser: «analiza los pedidos que ya tenemos y completa la confirmación con IA»).
-- Se midió con «Probar con pedidos reales» (150 pedidos de los últimos 90 días de Nuvo Costa Rica): la IA acertaba el 94 % de lo que decidía, pero solo decidía el 12 %: casi todo salía «Falta un dato: el distrito».
-- Causa: las instrucciones (reglas 5 y 6, sembradas en la 0330) y la geografía decían que una dirección completa lleva provincia, cantón y distrito. En los pedidos reales el cliente casi nunca escribe el distrito: Shopify trae
-- el cantón en la ciudad y las señas en la dirección, y las asesoras despachan igual (mediana de 102 caracteres de señas; lo cancelado por vago: «llamar para coordinar», solo un barrio, un condominio sin casa).
--   * Instrucciones de la IA de Costa Rica: las reemplaza por una versión que no pide distrito y define «completa» (cantón + señas con lugar de referencia). Solo si siguen siendo las de la 0330 (no pisa lo que el equipo editó).
--   * Direcciones de ejemplo: quita las 17 de la 0330 (todas con «Provincia…, cantón…, distrito…», que enseñaban lo contrario) y deja 18 nuevas, **inventadas** (nada de clientes), con la forma de los pedidos reales.
--   * Palabras de zona: suma los cantones lejanos que faltaban y no se confunden con otra cosa (Carrillo, Santa Cruz, Montes de Oro, Osa, Poás, Valverde Vega, San Mateo, Santa Bárbara, Ciudad Colón). No se agregan Mora, Jiménez, Flores, Aguirre ni La Cruz: se repiten como apellidos o frases.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1018_rollback.sql

update confirmacion_ia_config c
set instrucciones = 'REGLAS DE ZONA DE COSTA RICA (confirmadas por el equipo y comprobadas con los pedidos reales de Nuvo):
1) Hay dos etiquetas: CIUDAD-GAM (la Gran Área Metropolitana) e INTERIOR-ZONAS-ALEJADAS. Se envían con la misma transportadora: solo cambia la etiqueta. No hay pago por adelantado: nunca respondas «adelantado».
2) CIUDAD-GAM es SOLO esto: los 11 cantones de San José (San José, Escazú, Desamparados, Goicoechea, Santa Ana, Alajuelita, Vásquez de Coronado, Tibás, Moravia, Montes de Oca y Curridabat) en todos sus distritos; y, en el cantón de Alajuela, los distritos Alajuela, San José, Carrizal, San Antonio, Guácima, Río Segundo, Desamparados, Tambor, Garita y Turrúcares (en el distrito San José, el barrio Santa Rita es interior).
3) Todo lo demás es INTERIOR-ZONAS-ALEJADAS: el resto de San José (Puriscal, Tarrazú, Aserrí, Mora, Acosta, Turrubares, Dota, Pérez Zeledón, León Cortés Castro), los distritos San Isidro, Sabanilla, San Rafael y Sarapiquí del cantón de Alajuela, los demás cantones de Alajuela, y toda Cartago (también La Unión), Heredia (también Belén y Santo Domingo), Guanacaste, Puntarenas y Limón.
4) El cantón manda y casi siempre viene en «Ciudad o corregimiento». El distrito NO hace falta: no lo pidas. Si ese campo trae un distrito o barrio (San Sebastián, Guadalupe, Pavas), deduce su cantón. Los nombres se repiten (San Rafael, San Antonio, San Isidro): decide con el cantón.
5) Cantón de Alajuela sin pista de San Rafael, Sabanilla, San Isidro ni Sarapiquí: CIUDAD-GAM. Responde «no_se» solo si no hay cantón o no sabes a cuál de dos cantones se refiere.
6) COMPLETA = cantón + señas exactas: un negocio o lugar conocido con su distancia («200 norte del súper»), calle y avenida, o condominio, residencial o edificio con número de casa o apartamento. NO pidas provincia ni distrito. INCOMPLETA: solo un barrio o distrito, un condominio o residencial sin casa, «llamar para coordinar», o señas sin lugar de referencia. En «falta» pide solo eso.',
    actualizado_en = now()
where c.pais_id = (select id from paises where codigo = 'CR')
  and position('Completa: provincia, cantón, distrito y señas exactas' in coalesce(c.instrucciones, '')) > 0;

delete from confirmacion_ia_ejemplos e
using paises p
where e.pais_id = p.id and p.codigo = 'CR'
  and e.creado_por_nombre = 'Sistema' and e.origen = 'manual' and e.direccion like 'Provincia%';

insert into confirmacion_ia_ejemplos (pais_id, direccion, ciudad, completa, falta, zona, origen, creado_por_nombre)
select p.id, v.direccion, v.ciudad, v.completa, v.falta, v.zona, 'manual', 'Sistema'
from paises p
cross join (values
  ('Condominio Monte Verde casa 14, 100 metros oeste del Súper Más, portón negro', 'Escazú', true, null, 'ciudad'),
  ('Avenida 6 calle 4, edificio Las Palmas apartamento 3B, Guadalupe', 'Goicoechea', true, null, 'ciudad'),
  ('Frente a la Municipalidad, local de repuestos, portón rojo', 'Tibás', true, null, 'ciudad'),
  ('San Sebastián, Residencial Monte Carlo casa 24, Avenida 44 calle 20', 'San José', true, null, 'ciudad'),
  ('Urbanización Los Cedros casa 9, del Banco Nacional 200 norte y 50 este', 'Alajuela', true, null, 'ciudad'),
  ('Río Segundo, 150 metros sur de la Escuela, casa blanca con tapia', 'Alajuela', true, null, 'ciudad'),
  ('San Rafael de Alajuela, 300 metros norte de la iglesia católica, casa azul', 'Alajuela', true, null, 'interior'),
  ('75 metros sur del Walmart, casa esquinera color blanco, portón café', 'Heredia', true, null, 'interior'),
  ('Costado norte del parque de Florencia, 100 oeste de la cooperativa', 'San Carlos', true, null, 'interior'),
  ('Frente al Mini Súper La Esperanza, barrio San Andrés, casa verde', 'Pérez Zeledón', true, null, 'interior'),
  ('Del Banco Popular 150 sur, Urbanización Los Pinos casa 22', 'Cartago', true, null, 'interior'),
  ('Barrio Cieneguita, 200 este de la escuela, casa de dos pisos color celeste', 'Limón', true, null, 'interior'),
  ('Residencial Los Laureles', 'Escazú', false, 'el número de casa y un punto de referencia', null),
  ('La Alondra Condominio', 'Moravia', false, 'el número de casa o apartamento', null),
  ('Barrio Brasil', 'Alajuela', false, 'una seña exacta: calle, casa o un negocio de referencia', null),
  ('Heredia centro', 'Heredia', false, 'una seña exacta: calle, casa o un negocio de referencia', null),
  ('Llamar para coordinar', 'San Carlos', false, 'la dirección exacta con una referencia', null),
  ('Frente al parque', 'Cartago', false, 'de qué parque es y una referencia más exacta (distancia o negocio)', null)
) as v (direccion, ciudad, completa, falta, zona)
where p.codigo = 'CR'
  and not exists (select 1 from confirmacion_ia_ejemplos e where e.pais_id = p.id and e.direccion = v.direccion and e.ciudad = v.ciudad);

insert into confirmacion_ia_zonas (pais_id, texto, clave, resultado, creado_por_nombre)
select p.id, v.texto, v.clave, v.resultado, 'Sistema'
from paises p
cross join (values
  ('Carrillo', 'carrillo', 'interior'),
  ('Santa Cruz', 'santa cruz', 'interior'),
  ('Montes de Oro', 'montes de oro', 'interior'),
  ('Osa', 'osa', 'interior'),
  ('Poás', 'poas', 'interior'),
  ('Valverde Vega', 'valverde vega', 'interior'),
  ('San Mateo', 'san mateo', 'interior'),
  ('Santa Bárbara', 'santa barbara', 'interior'),
  ('Ciudad Colón', 'ciudad colon', 'interior')
) as v (texto, clave, resultado)
where p.codigo = 'CR'
on conflict (pais_id, clave) do nothing;

notify pgrst, 'reload schema';

-- Revisión: instrucciones nuevas (sí), ejemplos de Costa Rica (18) y palabras de zona (72).
select 'instrucciones nuevas' as que,
  case when exists (select 1 from confirmacion_ia_config c join paises p on p.id = c.pais_id where p.codigo = 'CR' and c.instrucciones like '%El distrito NO hace falta%') then 'sí' else 'NO (el equipo las había editado)' end as quedo
union all
select 'ejemplos de Costa Rica', (select count(*)::text from confirmacion_ia_ejemplos e join paises p on p.id = e.pais_id where p.codigo = 'CR')
union all
select 'palabras de zona de Costa Rica', (select count(*)::text from confirmacion_ia_zonas z join paises p on p.id = z.pais_id where p.codigo = 'CR');
