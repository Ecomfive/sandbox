// Qué productos de las campañas son suplementos (7 dic 2026, regla del equipo: un suplemento no se vende por debajo de $29.99, cueste lo que cueste). Se reconoce por el nombre con que sale en las campañas
// («EO SHILAJIT 8EN1»), así que la lista se armó con los productos que han tenido campaña. Un suplemento nuevo con otro nombre se agrega aquí; la calculadora los marca para poder ver si falta o sobra alguno.
// Lógica pura, con prueba.

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Lo que se aplica en la piel, el pelo o la casa no es suplemento aunque nombre un ingrediente («aceite de colágeno», «crema de retinol», «parches de berberina»). */
const NO_ES =
  /\b(crema|cream|serum|shampoo|champu|balsamo|exfoliante|jabon|perfume|mascarilla|gel|spray|tiras|parches|lentes|limpiador|locion|tonico|labial|base|delineador|removedor|banda|faja|dispositivo|inhalador|espuma|truly|medicube|batana|magic|veganic|depilatorio|reafirmante)\b|aceite (de )?(colageno|biotina)|gotas (para|dental)/;

const ES =
  /suplement|\bvit(amina)?s?\b|capsul|gomita|gumm|tablet|softgel|colageno|magnesi|potassium|omega|biotina|ashwagandha|creatina|probiotic|melatonina|\bzinc\b|resveratrol|espirulina|moringa|\bmaca\b|fenogreco|berberina|curcuma|turmeric|cucurbita|saw palmetto|\bdht\b|\bketo\b|quemador|\bnad\b|\bnmn\b|sh[ie]lajit|cleanse|15 ?day|turkesterone|rhodiola|complejo b|clorofila|nitric oxide|oregano|calabaza|extracto de ajo|supercalm|superbalance|cutting mix|king maker|lemme|\buro\b|fenbendazol|oxyenergy|hair growth|hair skin nails|skin hair nails|\bdeos\b|\bliver\b|astaxantina|lullabites|\bemma\b|ethiopian|remolacha|gaba sleep|true fem/;

export function esSuplementoDeCampana(nombre: string | null | undefined): boolean {
  const t = sinTildes(String(nombre ?? ""));
  return !NO_ES.test(t) && ES.test(t);
}
