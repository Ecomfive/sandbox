import assert from "node:assert/strict";
import { test } from "node:test";
import { clasificarVenezuela, datosQuePideVenezuela, geografiaDeVenezuela, mensajeLaGuairaVenezuela, mensajeZoomVenezuela, reglasDeVenezuela, ZONA_GUARDADA } from "./zonas-venezuela";
import { nombresDeZona, permiteAdelanto, zonasDePais } from "./zonas";
import { geografiaDe } from "./geografia";
import { textosCiudad } from "./textos-pais";

const zona = (direccion: string, ciudad?: string) => clasificarVenezuela(direccion, ciudad ?? null).zona;

test("las zonas especiales de Zoom ganan aunque diga Caracas o Miranda", () => {
  assert.equal(zona("Calle 3, casa 4", "Los Teques, Miranda"), "zoom");
  assert.equal(zona("Urbanización La Floresta, Guarenas", "Caracas"), "zoom");
  assert.equal(zona("Charallave, Valles del Tuy", "Miranda"), "zoom");
});

test("Catia La Mar, Maiquetía, Caraballeda y Macuto son de La Guaira (sus pedidos reales salieron así); Catia sola es de Caracas", () => {
  assert.equal(zona("Sector Catia La Mar, calle Real", "Distrito Capital"), "la_guaira");
  assert.equal(zona("Maiquetía, urbanización Los Corales", null as unknown as string), "la_guaira");
  assert.equal(zona("Caraballeda, avenida Principal", "Caracas"), "la_guaira");
  assert.equal(zona("Macuto, calle 2", "Caracas"), "la_guaira");
  assert.equal(zona("Calle principal de Catia, casa 7", "Distrito Capital"), "rapida");
});

test("La Guaira y Vargas son del reparto de La Guaira", () => {
  assert.equal(zona("Calle principal de Macuto", "Vargas"), "la_guaira");
  assert.equal(zona("Urbanización Los Corales", "La Guaira"), "la_guaira");
});

test("las palabras de entrega rápida valen en Caracas y Distrito Capital", () => {
  assert.equal(zona("Av. Libertador, torre B, apto 5", "Chacao"), "rapida");
  assert.equal(zona("Edificio Sol, Los Palos Grandes", "Caracas"), "rapida");
  assert.equal(zona("Calle Las Mercedes", "Baruta, Miranda"), "rapida");
});

test("Caracas, Distrito Capital, Miranda o El Hatillo sin zona especial es entrega rápida", () => {
  assert.equal(zona("Avenida principal, casa 3", "Caracas"), "rapida");
  assert.equal(zona("Calle 2", "Distrito Capital"), "rapida");
  assert.equal(zona("Calle 2", "El Hatillo"), "rapida");
});

test("cualquier otro estado va por Zoom", () => {
  assert.equal(zona("Av. Bolívar, edificio Torre, apto 2", "Valencia, Carabobo"), "zoom");
  assert.equal(zona("Calle 5 con avenida 9", "Maracaibo, Zulia"), "zoom");
  assert.equal(zona("Sector Pueblo Nuevo", "San Cristóbal, Táchira"), "zoom");
});

test("una palabra del atajo que también es de otro estado no se toma por Caracas", () => {
  assert.equal(zona("Urbanización San Juan, calle 4", "Valencia, Carabobo"), "zoom");
  assert.equal(zona("Avenida Sucre, Catia", "Caracas"), "rapida", "Avenida Sucre de Catia no es el estado Sucre");
  assert.equal(zona("Calle principal, casa 8", "Cumaná, Sucre"), "zoom");
});

test("la avenida Francisco de Miranda no es el estado Miranda", () => {
  assert.equal(zona("Av. Francisco de Miranda, edificio X", "Valencia, Carabobo"), "zoom");
  assert.equal(zona("Av. Francisco de Miranda, edificio X", "Caracas"), "rapida");
});

test("sin estado ni zona reconocida no se decide", () => {
  assert.equal(zona("Calle 5 casa 3", ""), null);
  assert.equal(zona("", null as unknown as string), null);
});

test("las reglas devueltas llevan la zona que se guarda", () => {
  assert.deepEqual(reglasDeVenezuela("Calle 3", "Los Teques").map((r) => r.resultado), ["adelantado"]);
  assert.deepEqual(reglasDeVenezuela("Calle 3", "Chacao").map((r) => r.resultado), ["ciudad"]);
  assert.deepEqual(reglasDeVenezuela("Calle 3", "La Guaira").map((r) => r.resultado), ["interior"]);
  assert.deepEqual(reglasDeVenezuela("Calle 3", ""), []);
  assert.deepEqual(ZONA_GUARDADA, { rapida: "ciudad", la_guaira: "interior", zoom: "adelantado" });
});

test("Zoom pide la oficina y la cédula; lo demás no", () => {
  assert.deepEqual(datosQuePideVenezuela("zoom"), ["la oficina Zoom más cercana", "tu número de cédula"]);
  assert.deepEqual(datosQuePideVenezuela("rapida"), []);
  assert.match(mensajeZoomVenezuela("Ana", "Valencia, Carabobo"), /Ana, gracias por confirmar tu pedido[\s\S]*Valencia, Carabobo[\s\S]*cédula/);
  assert.match(mensajeLaGuairaVenezuela("Ana", "Macuto, La Guaira"), /5 pedidos[\s\S]*5\$/);
});

test("el país Venezuela se conecta con los textos, los nombres y la geografía", () => {
  assert.equal(permiteAdelanto("VE"), true);
  assert.deepEqual(zonasDePais("VE"), ["ciudad", "interior", "adelantado"]);
  assert.equal(nombresDeZona("ve").ciudad, "CARACAS");
  assert.equal(nombresDeZona("PA").ciudad, "CIUDAD");
  assert.equal(textosCiudad("VE").campo, "Ciudad o estado");
  assert.equal(textosCiudad("PA").campo, "Ciudad o corregimiento");
  assert.equal(geografiaDe("VE"), geografiaDeVenezuela());
  assert.match(geografiaDeVenezuela(), /ZONAS ESPECIALES DE ZOOM[\s\S]*Los Teques/);
});
