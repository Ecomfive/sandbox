import assert from "node:assert/strict";
import test from "node:test";
import { paginaDeIcomfly, pedidoDeIcomfly, situacionDeDrop } from "./drop-icomfly";

test("lee un pedido de iComfly con sus nombres de campo y descarta lo que no trae número", () => {
  assert.deepEqual(pedidoDeIcomfly({ order_number: "nv1979", status: "Enviado", tracking_status: "EN_TRANSITO", tracking_number: "MLCR1", carrier_name: "Wyn Plataforma Envio" }), {
    numero: "NV1979",
    numeros: ["NV1979"],
    estado: "Enviado",
    guiaEstado: "EN_TRANSITO",
    guia: "MLCR1",
    transportadora: "Wyn Plataforma Envio",
  });
  assert.equal(pedidoDeIcomfly({ status: "Enviado" }), null);
  assert.equal(pedidoDeIcomfly({ order_number: "con espacios raros" }), null);
  assert.equal(pedidoDeIcomfly("x"), null);
});

test("iComfly trae dos números: manda el de Shopify y el propio también encuentra el pedido", () => {
  const p = pedidoDeIcomfly({ order_number: "ORD-55", shopify_display_number: "#NV1979" });
  assert.equal(p?.numero, "NV1979");
  assert.deepEqual(p?.numeros, ["NV1979", "ORD-55"]);
});

test("en qué está la entrega: atención primero, entregado, reparto, tránsito, guía y sin guía", () => {
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "DEVOLUCION", guia: "1" }).clave, "devolucion");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "NOVEDAD_ENTREGA", guia: "1" }).atencion, true);
  // «Modificar Dirección» se dice así aunque la guía ya esté generada.
  const m = situacionDeDrop({ estado: "Modificar Dirección", guiaEstado: "GUIA_GENERADA", guia: null });
  assert.equal(m.texto, "Modificar dirección");
  assert.equal(m.atencion, true);
  assert.equal(situacionDeDrop({ estado: "Modificar Dirección", guiaEstado: null, guia: null }).clave, "novedad");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "EN_REPARTO", guia: "1" }).clave, "reparto");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "EN_TRANSITO", guia: "1" }).texto, "En tránsito");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "GUIA_GENERADA", guia: "1" }).texto, "Guía generada");
  assert.equal(situacionDeDrop({ estado: "Entregado", guiaEstado: null, guia: null }).clave, "entregado");
  assert.equal(situacionDeDrop({ estado: "Confirmada", guiaEstado: null, guia: null }).clave, "sin_guia");
  assert.equal(situacionDeDrop(null).clave, "sin_guia");
  // «No entregado» no es entregado.
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "NO_ENTREGADO", guia: "1" }).clave, "novedad");
});

test("una página de iComfly: pedidos válidos y si hay más", () => {
  const r = paginaDeIcomfly({ pedidos: [{ order_number: "NV1" }, { sin: "numero" }, { order_number: "NV2", status: "Entregado" }], paginacion: { hay_mas: true } });
  assert.deepEqual(r.pedidos.map((p) => p.numero), ["NV1", "NV2"]);
  assert.equal(r.hayMas, true);
  assert.deepEqual(paginaDeIcomfly(null), { pedidos: [], hayMas: false });
});

test("Logística de Costa Rica: une con iComfly, deja fuera lo entregado y pone la atención primero", async () => {
  const { armarFilasDrop, contarSituaciones, indexarPorNumero, buscarEnIcomfly } = await import("./logistica-drop");
  const ahora = Date.parse("2026-12-16T18:00:00Z");
  const p = (numero: string, creado: string) => ({ id: numero, tiendaId: "t1", numero, cliente: null, creado, total: 100, estado: "en_camino" });
  const i = indexarPorNumero([
    { numero: "NV1", numeros: ["NV1", "ORD-1"], estado: "Enviado", guiaEstado: "EN_TRANSITO", guia: "G1", transportadora: "Wyn" },
    { numero: "NV2", numeros: ["NV2"], estado: "Enviado", guiaEstado: "NOVEDAD", guia: "G2", transportadora: "Moovin" },
    { numero: "NV3", numeros: ["NV3"], estado: "Entregado", guiaEstado: null, guia: null, transportadora: null },
  ]);
  const filas = armarFilasDrop([p("NV1", "2026-12-10T12:00:00Z"), p("NV2", "2026-12-14T12:00:00Z"), p("NV3", "2026-12-01T12:00:00Z"), p("NV4", "2026-12-15T12:00:00Z")], i, ahora);
  // NV4 no está en iComfly como pendiente: sale al final como «iComfly no lo lista».
  assert.deepEqual(filas.map((f) => f.numero), ["NV2", "NV1", "NV4"]);
  assert.equal(filas[2].situacion.clave, "sin_datos");
  assert.equal(filas[0].transportadora, "Moovin");
  assert.equal(filas[1].dias, 6);
  assert.deepEqual(contarSituaciones(filas), { total: 3, atencion: 1, enCamino: 1, sinGuia: 0, sinDatos: 1 });
});

test("el cruce acepta el número de iComfly sin el prefijo de la tienda, pero un exacto gana", async () => {
  const { indexarPorNumero, buscarEnIcomfly } = await import("./logistica-drop");
  const exacto = { numero: "NV1985", numeros: ["NV1985"], estado: "Enviado", guiaEstado: null, guia: null, transportadora: null };
  const soloNumero = { numero: "1986", numeros: ["1986", "ORD-9"], estado: "Enviado", guiaEstado: null, guia: "G", transportadora: "Wyn" };
  const i = indexarPorNumero([exacto, soloNumero]);
  assert.equal(buscarEnIcomfly(i, "#nv1985"), exacto);
  assert.equal(buscarEnIcomfly(i, "NV1986"), soloNumero);
  assert.equal(buscarEnIcomfly(i, "NV7777"), null);
});

test("el cruce estricto usa solo el número de Shopify, no el propio de iComfly", async () => {
  const { indexarEstricto, buscarEnIcomfly } = await import("./drop-icomfly");
  const p = { numero: "NV1648", numeros: ["NV1648", "1648", "ORD-9"], estado: "Cancelado", guiaEstado: null, guia: null, transportadora: null };
  const i = indexarEstricto([p]);
  assert.equal(buscarEnIcomfly(i, "NV1648"), p);
  assert.equal(buscarEnIcomfly(i, "#nv1648"), p);
  // El «1648» interno de iComfly no debe cancelar el pedido de otra tienda cuyo número también acaba en 1648 con otro prefijo… ni uno sin relación.
  assert.equal(buscarEnIcomfly(i, "NV1649"), null);
  // Un pedido de iComfly cuyo número interno coincide con los dígitos de otro pedido del sistema no lo cambia.
  const interno = { numero: "NV5000", numeros: ["NV5000", "1700"], estado: "Cancelado", guiaEstado: null, guia: null, transportadora: null };
  assert.equal(buscarEnIcomfly(indexarEstricto([interno]), "NV1700"), null);
});

test("sin guía dice el estado de iComfly", () => {
  assert.equal(situacionDeDrop({ estado: "Pendiente", guiaEstado: null, guia: null }).texto, "Sin guía · iComfly: Pendiente");
});

test("el detalle de iComfly completa la guía, saca lo cerrado y deja lo que no encuentra", async () => {
  const { armarFilasDrop, enriquecerConDetalle, indexarPorNumero } = await import("./logistica-drop");
  const ahora = Date.parse("2026-12-16T18:00:00Z");
  const p = (numero: string, creado: string) => ({ id: numero, tiendaId: "t1", numero, cliente: null, creado, total: 100, estado: "en_camino" });
  const base = armarFilasDrop([p("NV1", "2026-11-10T12:00:00Z"), p("NV2", "2026-11-11T12:00:00Z"), p("NV3", "2026-11-12T12:00:00Z"), p("NV4", "2026-11-13T12:00:00Z"), p("NV5", "2026-11-14T12:00:00Z")], indexarPorNumero([]), ahora);
  const det = (extra: object) => ({ estado: "Enviado", guiaEstado: "En tránsito", transportadora: "Wyn Plataforma Envio", guia: "G1", recaudo: null, valorARecaudar: null, departamento: null, ciudad: null, distrito: null, motivoCancelacion: null, linea: [{ evento: "Enviado", fecha: "2026-11-12T10:00:00Z" }], entregado: false, cancelado: false, ...extra });
  const r = enriquecerConDetalle(base, new Map([["NV1", det({})], ["NV2", det({ cancelado: true })], ["NV3", det({ entregado: true })], ["NV4", null]]));
  assert.deepEqual(r.cancelados, ["NV2"]);
  assert.deepEqual(r.entregados, ["NV3"]);
  const nv1 = r.filas.find((f) => f.numero === "NV1");
  assert.equal(nv1?.transportadora, "Wyn Plataforma Envio");
  assert.equal(nv1?.guia, "G1");
  assert.equal(nv1?.situacion.clave, "transito");
  assert.equal(nv1?.ultimoEvento, "Enviado · 2026-11-12");
  assert.equal(r.filas.find((f) => f.numero === "NV4")?.situacion.texto, "iComfly no lo encuentra");
  // NV5 no se consultó: no cambia.
  assert.equal(r.filas.find((f) => f.numero === "NV5")?.situacion.clave, "sin_datos");
});

test("guardar guías: solo lo que cambia, con cruce estricto", async () => {
  const { guardarGuiasDeIcomfly } = await import("./drop-icomfly");
  const actualizados: { id: string; cambio: Record<string, string> }[] = [];
  const filas = [
    { id: "a", numero: "NV1", congelada: false, guia: null, transportista: null },
    { id: "b", numero: "NV2", congelada: false, guia: "G2", transportista: "Wyn" },
    { id: "c", numero: "NV3", congelada: true, guia: null, transportista: null },
    { id: "d", numero: "NV4", congelada: false, guia: null, transportista: null },
  ];
  const consulta = (resultado: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "range"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => ok({ data: resultado, error: null });
    return q;
  };
  const supabase = {
    from: () => ({
      select: () => consulta(filas),
      update: (cambio: Record<string, string>) => ({ eq: (_c: string, id: string) => (actualizados.push({ id, cambio }), Promise.resolve({ error: null })) }),
    }),
  } as never;
  const p = (numero: string, guia: string | null, transportadora: string | null) => ({ numero, numeros: [numero], estado: null, guiaEstado: null, guia, transportadora });
  const n = await guardarGuiasDeIcomfly(supabase, "u", [p("NV1", "G1", "Wyn"), p("NV2", "G2", "Wyn"), p("NV3", "G3", "Moovin"), p("NV9", "G9", "Wyn")]);
  // NV1 cambia; NV2 ya estaba igual; NV3 está congelada; NV9 no existe; NV4 no vino de iComfly.
  assert.equal(n, 1);
  assert.deepEqual(actualizados, [{ id: "a", cambio: { guia: "G1", transportista: "Wyn" } }]);
});

test("un pedido con guía guardada pero sin lo que diga iComfly se muestra con su guía", async () => {
  const { armarFilasDrop, indexarPorNumero } = await import("./logistica-drop");
  const filas = armarFilasDrop([{ id: "1", tiendaId: "t", numero: "NV9", cliente: null, creado: "2026-11-20T12:00:00Z", total: 1, estado: "en_camino", guia: "MLCR1", transportista: "Wyn" }], indexarPorNumero([]), Date.parse("2026-12-16T12:00:00Z"));
  assert.equal(filas[0].guia, "MLCR1");
  assert.equal(filas[0].transportadora, "Wyn");
  assert.equal(filas[0].situacion.clave, "guia");
});

test("un estado guardado se vuelve a mostrar como el detalle de iComfly", async () => {
  const { estadoDesdeGuardado } = await import("./drop-icomfly");
  const { armarFilasDrop, enriquecerConDetalle, indexarPorNumero } = await import("./logistica-drop");
  const d = estadoDesdeGuardado({ e: "Enviado", g: "En tránsito", u: "Enviado · 2026-12-01", a: 1 });
  assert.equal(d.entregado, false);
  assert.equal(d.cancelado, false);
  const base = armarFilasDrop([{ id: "1", tiendaId: "t", numero: "NV9", cliente: null, creado: "2026-11-20T12:00:00Z", total: 1, estado: "en_camino", guia: "G", transportista: "Wyn" }], indexarPorNumero([]), Date.parse("2026-12-16T12:00:00Z"));
  const r = enriquecerConDetalle(base, new Map([["NV9", d]]));
  assert.equal(r.filas[0].situacion.texto, "En tránsito");
  assert.equal(r.filas[0].ultimoEvento, "Enviado · 2026-12-01");
  // Sin guardar nada nuevo la guía de la fila se conserva.
  assert.equal(r.filas[0].guia, "G");
});

test("una guía generada sin moverse 10 días o más pide atención", async () => {
  const { marcarEstancadas, DIAS_GUIA_ESTANCADA } = await import("./logistica-drop");
  const fila = (numero: string, clave: string, ultimoEvento: string | null, dias = 5) => ({ id: numero, tiendaId: "t", numero, cliente: null, creado: "2026-11-01T00:00:00Z", total: 1, estado: "en_camino", situacion: { clave, texto: clave, atencion: clave === "novedad", orden: clave === "novedad" ? 1 : 4 }, transportadora: null, guia: "G", estadoIcomfly: null, dias, ultimoEvento }) as never;
  const ahora = Date.parse("2026-12-16T12:00:00Z");
  assert.equal(DIAS_GUIA_ESTANCADA, 10);
  const r = marcarEstancadas([fila("A", "guia", "Enviado · 2026-12-06"), fila("B", "guia", "Enviado · 2026-12-07"), fila("C", "transito", "Enviado · 2026-11-01"), fila("D", "guia", null), fila("E", "novedad", "Enviado · 2026-12-01")], ahora);
  const por = (n: string) => r.find((f) => f.numero === n)!;
  // A: 10 días justos → rojo. B: 9 días → no. C: en tránsito no se toca. D: sin fecha no se puede medir.
  assert.equal(por("A").situacion.clave, "estancado");
  assert.equal(por("A").situacion.atencion, true);
  assert.match(por("A").situacion.texto, /10 días/);
  assert.equal(por("B").situacion.clave, "guia");
  assert.equal(por("C").situacion.clave, "transito");
  assert.equal(por("D").situacion.clave, "guia");
  // La novedad sigue antes que la guía estancada.
  assert.deepEqual(r.slice(0, 2).map((f) => f.numero), ["E", "A"]);
});
