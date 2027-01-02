// Lo que el programa trae escrito del Espacio 1 (tiendas, gente, repartidores) no se ve en otro espacio, y en el Espacio 1 sigue todo igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nombraAlPrincipal, sinNombresDelPrincipal, vecesQueNombra } from "./nombres-principal";
import { SERVICIOS_CONEXION } from "./catalogo-conexiones";
import { LISTAS_PRINCIPAL, listaDeNombres } from "./listas";
import { ayudaSinPrincipal } from "../ayuda/ayuda-sin-principal";
import { GLOSARIO, GUIAS, NOVEDADES } from "../ayuda/contenido";
import { CURSOS } from "../ayuda/cursos";
import { ETIQUETAS, etiquetasDe } from "../despacho/etiquetas";
import { TIENDAS, tiendasDePostventa } from "../postventa/reglas";
import { opcionesQuienPaga, QUIEN_PAGA } from "../compras/pagos-finanzas";
import { tiendasDeDiferencia } from "../wms/diferencias";
import { tiendasDelControl } from "../despacho/control-envios";

test("reconoce los nombres con tildes y mayúsculas, y no las direcciones, las claves ni otras palabras", () => {
  for (const t of ["la tienda Kenku", "KENKU PAN", "María José revisa", "maria jose", "«Clicksi»", "Ortoped&Co", "se lo pide a Yiletsi."]) assert.ok(nombraAlPrincipal(t), t);
  for (const t of ["/compras/tablero-chin", "SHOPIFY_KENKU_DOMINIO", "Droplatam", "China", "Ecomfive", "un cliente francisco", "hernández"]) assert.ok(!nombraAlPrincipal(t), t);
  assert.deepEqual(vecesQueNombra("Kenku y Nuvo").map((v) => v.nombre), ["Kenku", "Nuvo"]);
});

test("Conexiones de un espacio nuevo no nombra a las tiendas del Espacio 1", () => {
  for (const c of SERVICIOS_CONEXION) assert.deepEqual(vecesQueNombra(JSON.stringify(c)).map((v) => v.nombre), [], c.clave);
});

test("quita solo la frase que nombra", () => {
  assert.equal(sinNombresDelPrincipal("Elige el producto. Yiletsi lo cuenta. Luego guarda."), "Elige el producto. Luego guarda.");
  assert.equal(sinNombresDelPrincipal("Sin nombres. Igual."), "Sin nombres. Igual.");
  assert.equal(sinNombresDelPrincipal("Todo es de Kenku."), "");
});

test("la ayuda de otro espacio no nombra al Espacio 1, no trae sus novedades y conserva casi todo", () => {
  const completa = { guias: GUIAS, glosario: GLOSARIO, novedades: NOVEDADES, cursos: CURSOS };
  const a = ayudaSinPrincipal(completa);
  assert.deepEqual(a.novedades, []);
  assert.deepEqual(vecesQueNombra(JSON.stringify(a)).map((v) => v.nombre), []);
  assert.equal(a.guias.length, GUIAS.length);
  assert.ok(a.glosario.length > GLOSARIO.length * 0.9 && a.cursos.length === CURSOS.length && a.cursos.every((c) => c.examen.length > 0 && c.lecciones.length > 0));
  assert.ok(JSON.stringify(a.guias).length > JSON.stringify(GUIAS).length * 0.85, `queda ${Math.round((JSON.stringify(a.guias).length / JSON.stringify(GUIAS).length) * 100)} %`);
  // Lo que se muestra sin filtrar en Equipo › Puestos.
  assert.ok(!CURSOS.some((c) => nombraAlPrincipal(c.titulo)));
});

test("las listas: en el Espacio 1, las de siempre; en otro, solo lo suyo (y al nacer, nada)", () => {
  assert.equal(etiquetasDe(LISTAS_PRINCIPAL), ETIQUETAS);
  assert.equal(tiendasDePostventa(LISTAS_PRINCIPAL), TIENDAS);
  assert.deepEqual(opcionesQuienPaga(true).map((q) => q.etiqueta), QUIEN_PAGA.map((q) => q.etiqueta));
  const nuevo = { principal: false, tiendas: [], repartidores: [] };
  assert.deepEqual([etiquetasDe(nuevo).tienda.opciones, etiquetasDe(nuevo).courier.opciones, tiendasDePostventa(nuevo), tiendasDelControl(nuevo)], [[], [], [], []]);
  assert.deepEqual(etiquetasDe(nuevo).estado, ETIQUETAS.estado);
  assert.ok(!opcionesQuienPaga(false).some((q) => q.etiqueta.includes("(")));
  assert.deepEqual(tiendasDeDiferencia(false, false), ["ECOMFIVE"]);
  const propio = { principal: false, tiendas: listaDeNombres(["Mi  tienda", "mi tienda", null, ""]), repartidores: listaDeNombres(["Moto 1"]) };
  assert.deepEqual([etiquetasDe(propio).tienda.opciones.map((o) => o.nombre), etiquetasDe(propio).courier.opciones.map((o) => o.nombre)], [["MI TIENDA"], ["MOTO 1"]]);
});
