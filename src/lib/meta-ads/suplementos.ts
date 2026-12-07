// Qué productos de las campañas son suplementos (7 dic 2026, regla del equipo: un suplemento no se vende por debajo de $29.99, cueste lo que cueste). Se reconoce por el nombre con que sale en las campañas.
// **Se compara sin espacios ni signos** (`claveDeTexto`), porque el sistema guarda cada producto así («EO COMPLEJO B» → «EOCOMPLEJOB»): el nombre y la llave dan lo mismo. Un suplemento nuevo con otro nombre se agrega aquí;
// el piso por rango de precio (`pisoPorPrecio`) cubre igual a los que se venden a $29.99 o más. Lógica pura, con prueba.

import { claveDeTexto } from "./nombre";

/** Lo que se aplica en la piel, el pelo o la casa no es suplemento aunque nombre un ingrediente («aceite de colágeno», «crema de retinol», «parches de berberina»). */
const NO_ES =
  /crema|cream|serum|shampoo|champu|balsamo|exfoliante|jabon|perfume|mascarilla|spray|tiras|parches|lentes|limpiador|locion|tonico|labial|delineador|removedor|banda|faja|dispositivo|inhalador|espuma|truly|medicube|batana|aceitemagic|veganic|depilatorio|reafirmante|baseinteligente|aceite(de)?(colageno|biotina)|gotas(para|dental)|^(ra)?(eo)?gel|gel(antihpv|articular|cicatri)/;

const ES =
  /suplement|vitamin|vitc|capsul|gomita|gumm|tablet|softgel|colageno|magnesi|potassium|omega|biotina|ashwagandha|creatina|probiotic|melatonina|zinc|resveratrol|espirulina|moringa|fenogreco|berberina|curcuma|turmeric|cucurbita|sawpalmetto|dht|keto|quemador|nad|nmn|sh[ie]lajit|cleanse|15day|turkesterone|rhodiola|complejob|clorofila|nitricoxide|oregano|calabaza|extractodeajo|supercalm|superbalance|cuttingmix|kingmaker|lemme|^(ra)?(eo)?uro|fenbendazol|oxyenergy|hairgrowth|hairskinnails|skinhairnails|deos|liver|astaxantina|lullabites|emma|ethiopian|remolacha|gabasleep|truefem|ryze|yerbamagic|drenajelinfatico|spicycubes|rosabella|flexa|perfectx/;

export function esSuplementoDeCampana(nombre: string | null | undefined): boolean {
  const t = claveDeTexto(String(nombre ?? "")).toLowerCase();
  return !NO_ES.test(t) && ES.test(t);
}
