import assert from "node:assert/strict";
import test from "node:test";
import { asumeDe, esBajaTotal, estadoDeCaso, etiquetaMotivo, etiquetaOrigen, leerMerma, leerRegistro, lineasParaLibro, motivoDeOrigen, motivosPara, noMueveInventario, origenesDe, pideFoto, rutasDePruebas, saleDelFisico, soloEnPanama, tratamientoDe } from "./diferencias";

const base = { origen: "recepcion", tienda: "ECOMFIVE", culpaNuestra: false };

test("bajo costo: faltantes desde 50 y dañadas de más de 20 se reclaman", () => {
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: 1.5, unidadesDelCaso: 49 }), "merma");
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: 1.5, unidadesDelCaso: 50 }), "reclamo");
  assert.equal(tratamientoDe({ ...base, motivo: "danado", costo: 9.99, unidadesDelCaso: 20 }), "merma");
  assert.equal(tratamientoDe({ ...base, motivo: "danado", costo: 9.99, unidadesDelCaso: 21 }), "reclamo");
});

test("alto costo: faltantes desde 5 y dañadas desde 3 se reclaman", () => {
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: 10, unidadesDelCaso: 4 }), "merma");
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: 10, unidadesDelCaso: 5 }), "reclamo");
  assert.equal(tratamientoDe({ ...base, motivo: "danado", costo: 25, unidadesDelCaso: 2 }), "merma");
  assert.equal(tratamientoDe({ ...base, motivo: "danado", costo: 25, unidadesDelCaso: 3 }), "reclamo");
});

test("el ejemplo de la regla: FlyCleanse, 15 faltantes a $1.51, es merma", () => {
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: 1.51, unidadesDelCaso: 15 }), "merma");
});

test("lote parcial, de más y cambiado no son pérdida; sin costo no se decide", () => {
  for (const motivo of ["lote_parcial", "de_mas", "cambiado"]) assert.equal(tratamientoDe({ ...base, motivo, costo: 2, unidadesDelCaso: 500 }), "informativo");
  assert.equal(tratamientoDe({ ...base, motivo: "faltante", costo: null, unidadesDelCaso: 60 }), "sin_costo");
});

test("despacho, devolución y muestra son merma; Clicksi se cobra salvo mal empaquetado nuestro", () => {
  assert.equal(tratamientoDe({ origen: "despacho", motivo: "danado", tienda: "Oferfy", culpaNuestra: false, costo: null, unidadesDelCaso: 1 }), "merma");
  assert.equal(tratamientoDe({ origen: "devolucion", motivo: "danado", tienda: "Clicksi", culpaNuestra: false, costo: 3, unidadesDelCaso: 1 }), "cobrar");
  assert.equal(tratamientoDe({ origen: "despacho", motivo: "danado", tienda: "Clicksi", culpaNuestra: true, costo: 3, unidadesDelCaso: 1 }), "merma");
});

test("quién asume cada merma", () => {
  assert.equal(asumeDe({ origen: "recepcion", tienda: "Kenku", culpaNuestra: false }), "ECOMFIVE");
  assert.equal(asumeDe({ origen: "muestra", tienda: "Nuvo", culpaNuestra: false }), "ECOMFIVE");
  assert.equal(asumeDe({ origen: "despacho", tienda: "Oferfy", culpaNuestra: false }), "Oferfy");
  assert.equal(asumeDe({ origen: "devolucion", tienda: "Kenku", culpaNuestra: false }), "Kenku");
  assert.equal(asumeDe({ origen: "devolucion", tienda: "Clicksi", culpaNuestra: false }), "Clicksi");
  assert.equal(asumeDe({ origen: "despacho", tienda: "Clicksi", culpaNuestra: true }), "ECOMFIVE");
});

test("estados: el reclamo sin respuesta pasa a merma, y la merma espera aprobación", () => {
  const g = { reclamoResultado: null, mermaAprobadaEn: null, movimientoId: null, cobradoEn: null };
  assert.equal(estadoDeCaso("reclamo", g), "reclamo_abierto");
  assert.equal(estadoDeCaso("reclamo", { ...g, reclamoResultado: "repuso" }), "reclamo_resuelto");
  assert.equal(estadoDeCaso("reclamo", { ...g, reclamoResultado: "no_respondio" }), "merma_por_aprobar");
  assert.equal(estadoDeCaso("merma", g), "merma_por_aprobar");
  assert.equal(estadoDeCaso("merma", { ...g, mermaAprobadaEn: "2026-12-16" }), "merma_aprobada");
  assert.equal(estadoDeCaso("merma", { ...g, mermaAprobadaEn: "2026-12-16", movimientoId: "m" }), "en_libro");
  assert.equal(estadoDeCaso("cobrar", g), "por_cobrar");
  assert.equal(estadoDeCaso("cobrar", { ...g, cobradoEn: "2026-12-31" }), "cobrado");
});

test("foto obligatoria con dañadas y con 50 faltantes o más", () => {
  assert.ok(pideFoto({ motivo: null, diferencia: 0, danadas: 1 }));
  assert.ok(pideFoto({ motivo: "faltante", diferencia: -50, danadas: 0 }));
  assert.ok(!pideFoto({ motivo: "faltante", diferencia: -49, danadas: 0 }));
  assert.ok(!pideFoto({ motivo: "lote_parcial", diferencia: -246, danadas: 0 }));
  assert.deepEqual(motivosPara(-3), ["lote_parcial", "faltante", "cambiado"]);
  assert.deepEqual(motivosPara(4), ["de_mas", "cambiado"]);
  assert.deepEqual(motivosPara(0), []);
});

test("Clicksi no se guarda sin pruebas", () => {
  const datos: Record<string, string> = { sku_maestro_id: "11111111-1111-4111-8111-111111111111", unidades: "2", origen: "devolucion", tienda: "Clicksi", descripcion: "frasco roto" };
  const r = leerRegistro((k) => datos[k], 0);
  assert.ok("error" in r && /foto o el video/.test(r.error) && /guía/.test(r.error));
  const completo = { ...datos, pedido: "CS19288", guia: "G-1", transportista: "Servientrega", fecha_devolucion: "2026-12-15" };
  const ok = leerRegistro((k) => (completo as Record<string, string>)[k], 1);
  assert.ok(!("error" in ok) && ok.tienda === "Clicksi" && ok.unidades === 2);
  const otra = leerRegistro((k) => ({ ...datos, tienda: "Kenku" })[k], 0);
  assert.ok(!("error" in otra));
});

test("las pruebas solo valen de la carpeta de quien las subió", () => {
  assert.deepEqual(rutasDePruebas(["pruebas/u1/a.jpg", "pruebas/u2/b.jpg", "pruebas/u1/../x.jpg", 7, "pruebas/u1/a.jpg"], "u1"), ["pruebas/u1/a.jpg"]);
});

test("al libro: una línea por mes, tienda y origen; Clicksi no va", () => {
  const lineas = lineasParaLibro([
    { id: "a", numero: 1, fecha: "2026-12-03", origen: "recepcion", asume: "ECOMFIVE", unidades: 15, costo: 1.508 },
    { id: "b", numero: 2, fecha: "2026-12-10", origen: "recepcion", asume: "ECOMFIVE", unidades: 4, costo: 2 },
    { id: "c", numero: 3, fecha: "2026-12-11", origen: "despacho", asume: "Oferfy", unidades: 1, costo: 3.5 },
    { id: "d", numero: 4, fecha: "2026-12-12", origen: "devolucion", asume: "Clicksi", unidades: 1, costo: 3.5 },
  ]);
  assert.equal(lineas.length, 2);
  assert.equal(lineas[0].monto, 30.62);
  assert.equal(lineas[0].fecha, "2026-12-10");
  assert.equal(lineas[0].periodo, "2026-12-01");
  assert.deepEqual(lineas[0].ids, ["a", "b"]);
  assert.match(lineas[0].descripcion, /DIF-0001, DIF-0002/);
  assert.equal(lineas[1].asume, "Oferfy");
});

test("faltante, vencido, uso interno y otro: siempre merma, y la asume la tienda elegida", () => {
  for (const origen of ["perdida", "vencido", "uso_interno", "otro"]) {
    assert.equal(tratamientoDe({ origen, motivo: "faltante", tienda: "Kenku", asume: "Kenku", culpaNuestra: false, costo: 50, unidadesDelCaso: 900 }), "merma");
    assert.equal(asumeDe({ origen, tienda: "Kenku", asume: "Kenku", culpaNuestra: false }), "Kenku");
  }
  // Las dañadas de antes con origen Recepción no van a reclamo: las envió una persona como merma y con su tienda.
  assert.equal(tratamientoDe({ origen: "recepcion", motivo: "danado", tienda: "Nuvo", asume: "Nuvo", culpaNuestra: false, costo: 20, unidadesDelCaso: 30 }), "merma");
  assert.equal(asumeDe({ origen: "recepcion", tienda: "Nuvo", asume: "Nuvo", culpaNuestra: false }), "Nuvo");
});

test("solo lo que ya no está sale del físico, y los orígenes nuevos son de Panamá", () => {
  assert.deepEqual(origenesDe("PA").map((o) => o.id).filter(saleDelFisico), ["perdida", "uso_interno"]);
  assert.deepEqual(origenesDe("CR").map((o) => o.id), ["recepcion", "despacho", "devolucion", "muestra"]);
  assert.equal(motivoDeOrigen("perdida"), "faltante");
  assert.equal(motivoDeOrigen("muestra"), "danado");
});

test("el caso de Depósito Externo se registra; a Clicksi no se le pasa una merma", () => {
  const datos: Record<string, string> = { sku_maestro_id: "11111111-1111-4111-8111-111111111111", unidades: "2", origen: "perdida", tienda: "ECOMFIVE", descripcion: "Confirmó 240 y entregó 238" };
  const r = leerRegistro((k) => datos[k], 0);
  assert.ok(!("error" in r) && r.asume === "ECOMFIVE");
  assert.ok("error" in leerRegistro((k) => ({ ...datos, tienda: "Clicksi" })[k], 1));
  assert.ok("error" in leerRegistro((k) => ({ ...datos, descripcion: "" })[k], 0));
  assert.ok("error" in leerMerma({ origen: "otro", tienda: "Clicksi", nota: "algo" }));
  assert.ok("error" in leerMerma({ origen: "otro", tienda: "Nuvo", nota: " " }));
  assert.ok("error" in leerMerma({ origen: "", tienda: "Nuvo", nota: "algo" }));
  assert.deepEqual(leerMerma({ origen: "muestra", tienda: "Nuvo", nota: " abiertas " }), { origen: "muestra", asume: "Nuvo", motivo: "danado", nota: "abiertas" });
});

// Reembolso sin retiro (23 dic 2026).
const sinRetiro = { sku_maestro_id: "6f1c1c1e-1111-4111-8111-111111111111", unidades: "1", origen: "reembolso_sin_retiro", tienda: "Kenku", descripcion: "llegó dañado, se reembolsó", pedido: "K3317", marcar: "on", bodega_id: "6f1c1c1e-2222-4222-8222-222222222222" };

test("reembolso sin retiro: el pedido es obligatorio y no mueve el inventario aunque se marque", () => {
  assert.match((leerRegistro((k) => ({ ...sinRetiro, pedido: "" })[k as keyof typeof sinRetiro], 0) as { error: string }).error, /número de pedido/);
  const r = leerRegistro((k) => sinRetiro[k as keyof typeof sinRetiro], 0);
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.pedido, "K3317");
  assert.equal(r.marcarEnInventario, false);
  assert.equal(r.bodegaId, null);
  assert.equal(r.asume, null);
  assert.equal(noMueveInventario(r.origen), true);
  assert.equal(saleDelFisico(r.origen), false);
  assert.equal(motivoDeOrigen(r.origen), "sin_retiro");
});

test("reembolso sin retiro: Clicksi solo pide el pedido (no hay devolución) y se le cobra", () => {
  const r = leerRegistro((k) => ({ ...sinRetiro, tienda: "Clicksi" })[k as keyof typeof sinRetiro], 0);
  assert.ok(!("error" in r));
  assert.equal(tratamientoDe({ origen: "reembolso_sin_retiro", motivo: "sin_retiro", tienda: "Clicksi", culpaNuestra: false, costo: 5, unidadesDelCaso: 1 }), "cobrar");
});

test("reembolso sin retiro: de otra tienda es merma a cargo de la tienda del pedido, y solo en Panamá", () => {
  assert.equal(tratamientoDe({ origen: "reembolso_sin_retiro", motivo: "sin_retiro", tienda: "Nuvo", culpaNuestra: false, costo: 5, unidadesDelCaso: 1 }), "merma");
  assert.equal(asumeDe({ origen: "reembolso_sin_retiro", tienda: "Nuvo", culpaNuestra: false }), "Nuvo");
  assert.equal(soloEnPanama("reembolso_sin_retiro"), true);
  assert.ok(origenesDe("PA").some((o) => o.id === "reembolso_sin_retiro"));
  assert.ok(!origenesDe("CR").some((o) => o.id === "reembolso_sin_retiro"));
});

test("baja de stock: se ve en el registro con su nombre, no se puede registrar a mano y no es una pérdida para Finanzas", () => {
  assert.equal(esBajaTotal("baja_total"), true);
  assert.equal(etiquetaOrigen("baja_total"), "Baja de stock");
  assert.equal(etiquetaMotivo("baja_total"), "Baja de stock");
  assert.ok(!origenesDe("PA").some((o) => (o.id as string) === "baja_total"));
  assert.ok(!origenesDe("CR").some((o) => (o.id as string) === "baja_total"));
  assert.equal(soloEnPanama("baja_total"), false);
  assert.equal(tratamientoDe({ origen: "baja_total", motivo: "baja_total", tienda: "ECOMFIVE", culpaNuestra: false, costo: 5, unidadesDelCaso: 100 }), "informativo");
});

test("pasar una baja de stock a Finanzas: lleva el origen y la tienda que la asume, y a Clicksi no se le asigna", () => {
  const ok = leerMerma({ origen: "perdida", tienda: "Kenku", nota: "Baja de stock" });
  assert.ok(!("error" in ok));
  if ("error" in ok) return;
  assert.equal(ok.origen, "perdida");
  assert.equal(ok.asume, "Kenku");
  assert.equal(ok.motivo, "faltante");
  assert.equal(tratamientoDe({ origen: ok.origen, motivo: ok.motivo, tienda: ok.asume, asume: ok.asume, culpaNuestra: false, costo: 5, unidadesDelCaso: 3 }), "merma");
  assert.ok("error" in leerMerma({ origen: "perdida", tienda: "Clicksi", nota: "Baja de stock" }));
  assert.ok("error" in leerMerma({ origen: "", tienda: "Kenku", nota: "Baja de stock" }));
  assert.ok("error" in leerMerma({ origen: "perdida", tienda: "", nota: "Baja de stock" }));
});
