import assert from "node:assert/strict";
import { test } from "node:test";
import { cambioDeEntrega, correccionPorServientrega, entregaDeshecha, type OrdenParaCorregir, type EntregaPorRevisar, type DatoGuia, type DatoMonday, type OrdenParaEntrega } from "./actualizar-entregas";

const orden = (o: Partial<OrdenParaEntrega> = {}): OrdenParaEntrega => ({ id: "o1", numero: "#1006", fase: "despachada", fecha: "2026-10-15", congelada: false, cod_esperado: 32.9, transportista: null, guia: null, ...o });
const monday = (m: Partial<DatoMonday> = {}): DatoMonday => ({ estado_grupo: "entregado", estado: "ENTREGADO", courier: "Aníbal Pérez", causa_rechazo: null, fecha: "2026-10-16", ...m });
const guia = (g: Partial<DatoGuia> = {}): DatoGuia => ({ guia: "2400123", estado_grupo: "entregado", estado: "ENTREGADA", fecha_estado: "2026-10-20", recaudo: 32.9, ultimo_motivo: null, ...g });
const nada = new Set<string>();

test("Monday entregado: la orden de ciudad pasa a entregada con el día del reparto y su repartidor", () => {
  const c = cambioDeEntrega(orden(), monday(), null, nada);
  assert.equal(c?.fase, "entregada");
  assert.equal(c?.fuente, "monday");
  assert.equal(c?.set.entregada_en, "2026-10-16T17:00:00.000Z");
  assert.equal(c?.set.transportista, "Aníbal Pérez");
  assert.equal(c?.set.cod_cobrado, undefined, "el contra entrega queda por remitir con lo esperado");
});

test("Monday rechazado: devuelta, con la causa y sin contra entrega por cobrar", () => {
  const c = cambioDeEntrega(orden(), monday({ estado_grupo: "rechazado", estado: "RECHAZADO", causa_rechazo: "No contesta" }), null, nada);
  assert.equal(c?.fase, "devuelta");
  assert.equal(c?.set.cod_esperado, null);
  assert.match(String(c?.set.motivo_cancelacion), /RECHAZADO \(No contesta\)/);
});

test("Servientrega manda sobre Monday y deja la guía y lo recaudado", () => {
  const c = cambioDeEntrega(orden(), monday({ estado_grupo: "rechazado" }), guia({ recaudo: 30 }), nada);
  assert.equal(c?.fuente, "servientrega");
  assert.equal(c?.fase, "entregada");
  assert.equal(c?.set.guia, "2400123");
  assert.equal(c?.set.transportista, "Servientrega");
  assert.equal(c?.set.cod_cobrado, 30);
  assert.equal(cambioDeEntrega(orden({ cod_esperado: 0 }), null, guia(), nada)?.set.cod_cobrado, undefined, "lo pagado por adelantado no lleva cobro");
});

test("Servientrega devuelta; en ruta o con novedad no cambia nada, aunque Monday diga entregado", () => {
  assert.equal(cambioDeEntrega(orden(), null, guia({ estado_grupo: "devuelto", estado: "DEVUELTA", ultimo_motivo: "Dirección errada" }), nada)?.fase, "devuelta");
  assert.equal(cambioDeEntrega(orden(), monday(), guia({ estado_grupo: "en_ruta" }), nada), null);
  assert.equal(cambioDeEntrega(orden(), null, guia({ estado_grupo: "novedad" }), nada), null);
});

test("solo órdenes despachadas, sin congelar y de un mes abierto", () => {
  assert.equal(cambioDeEntrega(orden({ fase: "entregada" }), monday(), null, nada), null);
  assert.equal(cambioDeEntrega(orden({ congelada: true }), monday(), null, nada), null);
  assert.equal(cambioDeEntrega(orden(), monday(), null, new Set(["2026-10"])), null);
  assert.equal(cambioDeEntrega(orden(), monday({ estado_grupo: "en_ruta" }), null, nada), null);
  assert.equal(cambioDeEntrega(orden(), monday({ estado_grupo: "sin_estado" }), null, nada), null);
  assert.equal(cambioDeEntrega(orden(), null, null, nada), null);
});

test("sin fecha en Monday, el momento de ahora; el transportista que ya tenía no se pisa", () => {
  const c = cambioDeEntrega(orden({ transportista: "Kenku ciudad" }), monday({ fecha: null }), null, nada);
  assert.ok(typeof c?.set.entregada_en === "string");
  assert.equal(c?.set.transportista, undefined);
});

test("DESINTEGRADO de los asesores (13 nov 2026): devuelta, con lo que anotaron los asesores y lo del repartidor como evidencia", () => {
  const c = cambioDeEntrega(
    orden(),
    monday({ estado_grupo: "rechazado", estado: "POSPUESTO", causa_rechazo: "no contesta", estado_asesores: "DESINTEGRADO", observaciones_asesores: "3er msj sin respuesta", fecha: "2026-11-09" }),
    null,
    nada,
  );
  assert.equal(c?.fase, "devuelta");
  assert.equal(c?.set.motivo_cancelacion, "Monday · asesores: DESINTEGRADO (3er msj sin respuesta) · repartidor: POSPUESTO (no contesta)");
  assert.equal(c?.set.fecha_devolucion, "2026-11-09");
});

test("sin despachar en el sistema (13 nov 2026, «si en Monday dice algo, lo asignamos»): ENTREGADO pasa a entregada; DESINTEGRADO o RECHAZADO, cancelada", () => {
  const e = cambioDeEntrega(orden({ fase: "por_confirmar" }), monday(), null, nada);
  assert.equal(e?.fase, "entregada");
  assert.match(String(e?.detalle), /estaba por confirmar/);
  assert.equal(cambioDeEntrega(orden({ fase: "confirmada" }), monday(), null, nada)?.fase, "entregada");
  const c = cambioDeEntrega(orden({ fase: "por_confirmar" }), monday({ estado_grupo: "rechazado", estado: "POSPUESTO", estado_asesores: "DESINTEGRADO", observaciones_asesores: "sin respuesta" }), null, nada);
  assert.equal(c?.fase, "cancelada");
  assert.equal(c?.set.fase, "cancelada");
  assert.match(String(c?.set.motivo_cancelacion), /asesores: DESINTEGRADO \(sin respuesta\)/);
  assert.equal(c?.set.fecha_devolucion, undefined);
  assert.equal(cambioDeEntrega(orden({ fase: "por_confirmar" }), monday({ estado_grupo: "en_ruta" }), null, nada), null, "en ruta no cambia nada");
  assert.equal(cambioDeEntrega(orden({ fase: "cancelada" }), monday(), null, nada), null, "lo cancelado no se toca");
  assert.equal(cambioDeEntrega(orden({ fase: "devuelta" }), monday(), null, nada), null, "lo devuelto no se toca (va a «A verificar»)");
});

test("un ENTREGADO de Monday entrega la orden aunque todavía no tenga el pago: entregado y pagado van por separado", () => {
  const c = cambioDeEntrega(orden(), monday({ forma_pago: null }), null, nada);
  assert.equal(c?.fase, "entregada");
  assert.equal(c?.set.cod_cobrado, undefined);
});

test("la entrega que Monday quita se deshace, salvo que haya dinero, guía, otra fila entregada o ninguna fila", () => {
  const o: EntregaPorRevisar = { fase: "entregada", fecha: "2026-11-20", congelada: false, etiquetas: "CIUDAD, no acreditado", faseAntes: "despachada", filas: [{ estado: "POSPUESTO", estado_grupo: "en_ruta", estado_asesores: "PENDIENTE" }], guiaEntregada: false, tieneRemesa: false };
  const c = entregaDeshecha(o, nada)!;
  assert.equal(c.fase, "despachada");
  assert.equal(c.set.estado_entrega, "en_transito");
  assert.equal(c.set.entregada_en, null);
  assert.equal(c.set.cod_cobrado, null);
  assert.match(c.detalle, /POSPUESTO · asesores: PENDIENTE/);
  assert.equal(entregaDeshecha({ ...o, filas: [] }, nada), null);
  assert.equal(entregaDeshecha({ ...o, filas: [...o.filas, { estado: "ENTREGADO", estado_grupo: "entregado" }] }, nada), null);
  assert.equal(entregaDeshecha({ ...o, guiaEntregada: true }, nada), null);
  assert.equal(entregaDeshecha({ ...o, tieneRemesa: true }, nada), null);
  assert.equal(entregaDeshecha({ ...o, etiquetas: "acreditado" }, nada), null);
  assert.equal(entregaDeshecha({ ...o, etiquetas: "acreditado", acreditadoAntes: true }, nada)?.fase, "despachada", "pagado por adelantado: el pago no prueba la entrega");
  assert.equal(entregaDeshecha({ ...o, faseAntes: null }, nada), null);
  assert.equal(entregaDeshecha({ ...o, congelada: true }, nada), null);
  assert.equal(entregaDeshecha(o, new Set(["2026-11"])), null);
});

// ── Servientrega corrige lo ya cerrado (14 dic 2026) ──
const corregir = (o: Partial<OrdenParaCorregir> = {}): OrdenParaCorregir => ({ fase: "devuelta", fecha: "2026-12-01", congelada: false, etiquetas: "INTERIOR/SERVIENTREGA", faseAntes: "despachada", tieneRemesa: false, ...o });

test("una devuelta que Servientrega sacó otra vez a ruta o a confirmación se reabre a despachada (#2194)", () => {
  for (const estado_grupo of ["en_ruta", "novedad"]) {
    const c = correccionPorServientrega(corregir(), guia({ estado_grupo, estado: "Ingreso a Confirmacion CPL DAVID", recaudo: 32.9 }), nada);
    assert.equal(c?.fase, "despachada");
    assert.equal(c?.set.estado_entrega, "en_transito");
    assert.equal(c?.set.motivo_cancelacion, null);
    assert.equal(c?.set.fecha_devolucion, null);
    assert.equal(c?.set.cod_esperado, 32.9);
  }
});

test("no se reabre si la guía sigue devuelta, si otra cosa movió la orden después, si está congelada o su mes cerró", () => {
  assert.equal(correccionPorServientrega(corregir(), guia({ estado_grupo: "devuelto" }), nada), null);
  assert.equal(correccionPorServientrega(corregir({ faseAntes: null }), guia({ estado_grupo: "novedad" }), nada), null);
  assert.equal(correccionPorServientrega(corregir({ congelada: true }), guia({ estado_grupo: "novedad" }), nada), null);
  assert.equal(correccionPorServientrega(corregir(), guia({ estado_grupo: "novedad" }), new Set(["2026-12"])), null);
  assert.equal(correccionPorServientrega(corregir(), null, nada), null);
});

test("una entregada cuya guía dice «DEVOLUCION ENTREGADA» pasa a devuelta (#2157)", () => {
  const c = correccionPorServientrega(corregir({ fase: "entregada", faseAntes: null }), guia({ estado_grupo: "devuelto", estado: "DEVOLUCION ENTREGADA", ultimo_motivo: "NO HAY QUIEN RECIBA EN DOMICILIO", fecha_estado: "2026-12-11" }), nada);
  assert.equal(c?.fase, "devuelta");
  assert.equal(c?.set.estado_entrega, "devuelta");
  assert.equal(c?.set.cod_esperado, null);
  assert.equal(c?.set.entregada_en, null);
  assert.equal(c?.set.fecha_devolucion, "2026-12-11");
  assert.match(String(c?.set.motivo_cancelacion), /DEVOLUCION ENTREGADA/);
});

test("una entregada no pasa a devuelta si ya hay remesa o Finanzas confirmó el pago", () => {
  const g = guia({ estado_grupo: "devuelto", estado: "DEVOLUCION ENTREGADA" });
  assert.equal(correccionPorServientrega(corregir({ fase: "entregada", tieneRemesa: true }), g, nada), null);
  assert.equal(correccionPorServientrega(corregir({ fase: "entregada", etiquetas: "INTERIOR/SERVIENTREGA, acreditado" }), g, nada), null);
  assert.equal(correccionPorServientrega(corregir({ fase: "entregada" }), guia({ estado_grupo: "entregado" }), nada), null);
});
