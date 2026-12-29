import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOTA_PISTOLA, asignacionesDesde, deshacerDevolucionWms, descontarReemplazos, devolverSalida, recibirDevolucionWms, soltarApartado, type ResumenConciliacion, type TiendaConBodega } from "./salidas-venta-servidor";

// Devoluciones y reemplazos contra una base de mentira en memoria: lo que interesa es cuántas unidades terminan subiendo o bajando.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

function falsa(t: Record<string, Fila[]>, conteo: string | null) {
  const from = (tabla: string) => {
    const filas = () => (t[tabla] ??= []);
    const filtros: ((f: Fila) => boolean)[] = [];
    let op = "select";
    let dato: Fila = {};
    let uno = false;
    let desde = 0;
    const b: any = new Proxy(
      {},
      {
        get(_, k: string) {
          if (k === "then")
            return (ok: any) => {
              let r = filas().filter((f) => filtros.every((x) => x(f)));
              let error: { code: string; message: string } | null = null;
              if (op === "insert") {
                const clave = tabla === "wms_reemplazos" ? ["orden_id", "item_id"] : ["orden_id"];
                if (filas().some((f) => clave.every((c) => f[c] === dato[c]))) error = { code: "23505", message: "repetido" };
                else filas().push({ ...dato });
                r = [];
              }
              if (op === "delete") t[tabla] = filas().filter((f) => !r.includes(f));
              if (op === "update") r.forEach((f) => Object.assign(f, dato));
              return Promise.resolve({ data: uno ? (r[0] ?? null) : r.slice(desde), error }).then(ok);
            };
          return (...a: any[]) => {
            if (k === "eq") filtros.push((f) => f[a[0]] === a[1]);
            else if (k === "neq") filtros.push((f) => f[a[0]] !== a[1]);
            else if (k === "in") filtros.push((f) => a[1].includes(f[a[0]]));
            else if (k === "is") filtros.push((f) => (f[a[0]] ?? null) === a[1]);
            else if (k === "not") filtros.push((f) => (f[a[0]] ?? null) !== a[2]);
            else if (k === "gte") filtros.push((f) => String(f[a[0]]) >= a[1]);
            else if (k === "like") filtros.push((f) => String(f[a[0]]).startsWith(String(a[1]).replace("%", "")));
            // Solo el filtro «este pedido, solo o entre varios» de las filas de reparto.
            else if (k === "or") {
              const id = /^orden_id\.eq\.([^,]+),/.exec(a[0])?.[1];
              if (id) filtros.push((f) => f.orden_id === id || (f.otras_ordenes ?? []).includes(id));
            } else if (k === "range") desde = a[0];
            else if (k === "insert") ((op = "insert"), (dato = a[0]));
            else if (k === "update") ((op = "update"), (dato = a[0]));
            else if (k === "delete") op = "delete";
            else if (k === "maybeSingle") uno = true;
            return b;
          };
        },
      },
    );
    return b;
  };
  const rpc = async (nombre: string, p: any) => {
    if (nombre === "wms_ultimo_conteo") return { data: conteo ? p.p_skus.map((s: string) => ({ sku_maestro_id: s, creado_en: `${conteo}T15:00:00Z` })) : [], error: null };
    const mover = (sku: string, tipo: string, n: number) =>
      t.wms_movimientos.push({ sku_maestro_id: sku, bodega_id: "b1", lote_id: p.p_lote ?? null, tipo, origen: "pedido", referencia: p.p_referencia, cambios: tipo === "entrada" ? { fisico: n } : tipo === "salida" ? { fisico: -n } : { reservado: tipo === "reserva" ? n : -n } });
    if (nombre === "wms_registrar_movimiento") mover(p.p_sku, p.p_tipo, p.p_cantidad);
    if (nombre === "wms_aplicar_venta") {
      if (p.p_fase === "reserva") mover("s1", "reserva", p.p_cantidad);
      else {
        mover("s1", "liberacion", p.p_cantidad);
        if (p.p_fase === "despacho") mover("s1", "salida", p.p_cantidad);
      }
    }
    return { data: null, error: null };
  };
  return { from, rpc } as any;
}

const viaje = (item_id: string, fecha: string, extra: Fila = {}): Fila => ({ item_id, orden_id: "o1", clase: "ciudad", courier: "Juan", estado: "ENTREGADO", forma_pago: null, fecha_despacho: fecha, archivado_en: null, ...extra });

const mundo = (orden: Fila = {}, movimientos: Fila[] = [], reparto: Fila[] = []) => ({
  ven_ordenes: [{ id: "o1", numero: "#1", unidad_id: "u1", fase: "despachada", stock_reservado: false, stock_descontado: false, despachada_en: "2026-12-12T14:00:00Z", ...orden }] as Fila[],
  wms_tienda_bodega: [{ unidad_id: "u1", bodega_id: "b1", desde: "2026-12-01", modo: "sombra" }] as Fila[],
  ven_orden_lineas: [{ orden_id: "o1", producto: "P", sku: "A", sku_maestro_id: "s1", cantidad: 2, es_servicio: false }] as Fila[],
  skus_maestros: [{ id: "s1", codigo: "A", nombre: "P", tipo: "simple" }] as Fila[],
  wms_movimientos: movimientos,
  mon_despachos: reparto,
  despacho_pistoleo: [] as Fila[],
  ven_devoluciones_recepcion: [] as Fila[],
  ven_cambios: [] as Fila[],
  wms_reemplazos: [] as Fila[],
});

const fisico = (t: { wms_movimientos: Fila[] }) => t.wms_movimientos.reduce((s, m) => s + (m.cambios.fisico ?? 0), 0);
const reservado = (t: { wms_movimientos: Fila[] }) => t.wms_movimientos.reduce((s, m) => s + (m.cambios.reservado ?? 0), 0);
const salida = (): Fila => ({ sku_maestro_id: "s1", bodega_id: "b1", lote_id: null, tipo: "salida", origen: "pedido", referencia: "Shopify #1", cambios: { fisico: -2 } });

const ENCENDIDO = "2026-12-05";
const VUELTA = "2026-12-20T18:00:00Z";
const tienda: TiendaConBodega = { unidadId: "u1", nombre: "T", bodegaId: "b1", bodega: "B", desde: "2026-12-01", modo: "sombra" };
const resumen = (): ResumenConciliacion => ({ descontadas: 0, simuladas: 0, reservadas: 0, liberadas: 0, conProblema: 0, errores: [] });
const recibir = (s: any, activo: string | null = ENCENDIDO) => recibirDevolucionWms(s, "o1", "Alicia", VUELTA, NOTA_PISTOLA, activo);

describe("devolución de Servientrega pistoleada", () => {
  it("con el descuento apagado no toca nada", async () => {
    const t = mundo({ stock_descontado: true }, [salida()]);
    assert.deepEqual(await recibir(falsa(t, "2026-12-10"), null), { recibida: false, unidades: 0 });
    assert.equal(t.ven_devoluciones_recepcion.length, 0);
  });

  it("lo restado vuelve una sola vez, y quitar la lectura lo deshace", async () => {
    const t = mundo({ stock_descontado: true }, [salida()]);
    const s = falsa(t, "2026-12-10");
    assert.equal((await recibir(s)).unidades, 2);
    assert.equal((await recibir(s)).recibida, false);
    assert.equal(fisico(t), 0);
    assert.equal(await deshacerDevolucionWms(s, "o1"), null);
    assert.equal(fisico(t), -2);
    assert.equal(t.ven_devoluciones_recepcion.length, 0);
    assert.equal(t.ven_ordenes[0].stock_descontado, true);
  });

  it("lo que salió antes del conteo y nunca se restó, sube", async () => {
    const t = mundo({ despachada_en: "2026-12-08T14:00:00Z", stock_descontado: true });
    assert.equal((await recibir(falsa(t, "2026-12-10"))).unidades, 2);
    assert.equal(fisico(t), 2);
  });

  it("lo que salió después del conteo sin restarse no sube: suelta la reserva", async () => {
    const t = mundo({ stock_reservado: true }, [{ ...salida(), tipo: "reserva", cambios: { reservado: 2 } }]);
    const s = falsa(t, "2026-12-10");
    assert.equal((await recibir(s)).unidades, 0);
    assert.equal(fisico(t), 0);
    assert.equal(reservado(t), 0);
    assert.equal(t.ven_ordenes[0].stock_descontado, true);
    assert.equal(await deshacerDevolucionWms(s, "o1"), null);
    assert.equal(t.ven_ordenes[0].stock_descontado, false);
  });

  it("un entregado con cambio se recibe en el cambio, no aquí", async () => {
    const t = mundo({ fase: "entregada", stock_descontado: true }, [salida()]);
    t.ven_cambios.push({ id: "c", orden_id: "o1", retira: true, estado: "despachado" });
    assert.match((await recibir(falsa(t, "2026-12-10"))).aviso ?? "", /cambio/);
    assert.equal(t.ven_devoluciones_recepcion.length, 0);
  });

  it("la variante que descontó del producto principal vuelve al principal", async () => {
    const t = mundo({ stock_descontado: true }, [{ ...salida(), sku_maestro_id: "padre", referencia: "Shopify #1 · de A" }]);
    assert.equal((await recibir(falsa(t, "2026-12-10"))).unidades, 2);
    assert.equal(t.wms_movimientos.at(-1)!.sku_maestro_id, "padre");
  });

  it("con vencimiento y sin lote conocido queda recibida y avisa", async () => {
    const t = mundo({ despachada_en: "2026-12-08T14:00:00Z", stock_descontado: true });
    const s = falsa(t, "2026-12-10");
    const rpc = s.rpc;
    s.rpc = async (n: string, p: unknown) => (n === "wms_registrar_movimiento" ? { data: null, error: { message: "Este producto maneja vencimiento: indica el lote." } } : rpc(n, p));
    const d = await recibir(s);
    assert.equal(d.recibida, true);
    assert.match(d.aviso ?? "", /vencimiento/);
  });
});

describe("reemplazo de un paquete perdido con el delivery", () => {
  const perdida = viaje("v1", "2026-12-12", { estado: "FALLIDO", falta_paquete: "perdido" });
  const nuevo = () => viaje("v2", "2026-12-15");
  const conciliar = async (t: ReturnType<typeof mundo>, conteo = "2026-12-10", activo: string | null = ENCENDIDO) => {
    const r = resumen();
    await descontarReemplazos(falsa(t, conteo), tienda, r, activo);
    assert.deepEqual(r.errores, []);
    return r;
  };

  it("resta la segunda unidad una sola vez y sin dejar nada apartado", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo()]);
    assert.equal((await conciliar(t)).descontadas, 1);
    assert.equal((await conciliar(t)).descontadas, 0);
    assert.equal(fisico(t), -4);
    assert.equal(reservado(t), 0);
  });

  it("un reemplazo reprogramado en otra fila no se resta dos veces; si también se pierde, el siguiente sí", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo(), viaje("v3", "2026-12-17")]);
    await conciliar(t);
    assert.equal(fisico(t), -4);
    Object.assign(t.mon_despachos[1], { estado: "FALLIDO", falta_paquete: "perdido" });
    await conciliar(t);
    assert.equal(fisico(t), -6);
  });

  it("si mueven la fila perdida a otro día, el reemplazo se sigue reconociendo", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [{ ...perdida, fecha_despacho: "2026-12-28", falta_en: "2026-12-12T23:00:00Z" }, nuevo()]);
    await conciliar(t);
    assert.equal(fisico(t), -4);
  });

  it("apagado, sin reemplazo todavía o con el reemplazo ya contado, no resta", async () => {
    const apagado = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo()]);
    await conciliar(apagado, "2026-12-10", null);
    const solo = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }]);
    await conciliar(solo);
    const contado = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo()]);
    await conciliar(contado, "2026-12-16");
    for (const t of [apagado, solo, contado]) assert.equal(fisico(t), -2);
  });

  it("el viaje del reemplazo no cuenta como la salida del pedido", async () => {
    const t = mundo({}, [], [{ ...perdida }, nuevo()]);
    assert.equal((await asignacionesDesde(falsa(t, null), "2026-12-01")).get("o1")?.salioEn, "2026-12-12");
  });

  it("si el reemplazo se quita de la carga vuelve; el perdido no, ni archivándolo", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo()]);
    await conciliar(t);
    const s = falsa(t, "2026-12-10");
    assert.equal(await devolverSalida(s, "o1", "v1"), null);
    assert.equal(fisico(t), -4);
    assert.equal(await devolverSalida(s, "o1", "v2"), null);
    assert.equal(fisico(t), -2);
    assert.equal(t.wms_reemplazos.length, 0);
    // Vuelve a salir: se resta otra vez.
    await conciliar(t);
    assert.equal(fisico(t), -4);
  });

  it("un reemplazo recibido en bodega vuelve", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [{ ...perdida }, nuevo()]);
    await conciliar(t);
    Object.assign(t.mon_despachos[1], { estado: "FALLIDO", recibido_bodega_en: VUELTA });
    assert.equal(await devolverSalida(falsa(t, "2026-12-10"), "o1"), null);
    assert.equal(fisico(t), -2);
  });

  it("sin ninguna pérdida, quitar de la carga devuelve como siempre", async () => {
    const t = mundo({ stock_descontado: true }, [salida()], [nuevo()]);
    assert.equal(await devolverSalida(falsa(t, "2026-12-10"), "o1", "v2"), null);
    assert.equal(fisico(t), 0);
    assert.equal(reservado(t), 2);
  });
});

describe("paquete desarmado", () => {
  const apartado = (n: number, referencia = "Shopify #1"): Fila => ({ sku_maestro_id: "s1", bodega_id: "b1", lote_id: null, tipo: "reserva", origen: "pedido", referencia, cambios: { reservado: n } });

  it("suelta lo apartado una sola vez, sin tocar el físico", async () => {
    const t = mundo({ fase: "devuelta", stock_reservado: true }, [apartado(2)]);
    const s = falsa(t, null);
    assert.equal((await soltarApartado(s, "o1")).unidades, 2);
    assert.equal((await soltarApartado(s, "o1")).unidades, 0);
    assert.equal(reservado(t), 0);
    assert.equal(fisico(t), 0);
    assert.equal(t.ven_ordenes[0].stock_reservado, false);
  });

  it("suelta solo lo que de verdad está apartado, y no suelta lo que sigue fuera", async () => {
    const parcial = mundo({ fase: "devuelta", stock_reservado: true }, [apartado(1, "Shopify #1 · vuelve"), apartado(5, "Shopify #10")]);
    assert.equal((await soltarApartado(falsa(parcial, null), "o1")).unidades, 1);
    const fuera = mundo({ fase: "devuelta", stock_reservado: true }, [apartado(2)], [viaje("v1", "2026-12-12", { estado: "POSPUESTO" })]);
    assert.match((await soltarApartado(falsa(fuera, null), "o1")).error ?? "", /fuera de bodega/);
    assert.equal(reservado(fuera), 2);
  });

  it("con Servientrega decide el historial de la guía: «Recolectado» no prueba que salió, un ingreso sí", async () => {
    const guia = (estado: string, historial: string[]) => ({ orden_id: "o1", estado, estado_grupo: "en_transito", historial: historial.map((e) => ({ estado: e })) });
    const armado = { ...mundo({ fase: "devuelta", stock_reservado: true }, [apartado(2)]), tienda_guias: [guia("Recolectado", ["Generado Cliente BD", "Recolectado"])] };
    assert.equal((await soltarApartado(falsa(armado, null), "o1")).unidades, 2);
    const enviado = { ...mundo({ fase: "devuelta", stock_reservado: true }, [apartado(2)]), tienda_guias: [guia("Impresion de Manifiesto", ["Recolectado", "Ingresando a Centro Logistico", "Impresion de Manifiesto"])] };
    assert.match((await soltarApartado(falsa(enviado, null), "o1")).error ?? "", /Servientrega/);
    assert.equal(reservado(enviado), 2);
  });
});
