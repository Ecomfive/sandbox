// Guardar lo que subió la extensión de SISCORE (la lectura completa de Logística y, desde el 1 dic 2026, «Actualizar este pedido»). Sacado de
// `siscore-actions.ts` para que los dos caminos guarden igual; los permisos de cada uno se revisan en su acción, antes de llamar aquí.

import type { SupabaseClient } from "@supabase/supabase-js";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { cargarTiendas, type Tienda } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { avisarNovedadesServientrega } from "@/lib/tienda/novedades-servientrega-datos";
import { grupoDeEstadoGuia, guiaAntesDelPedido, leerLecturaSiscore, momentoEntrega, pedidoDeFactura, sinLoDelRastreo, tiendaDeClienteSiscore, visitasSinEntregar } from "@/lib/tienda/siscore";

export const BUCKET_SISCORE = "wms-compras";
// La misma carpeta temporal de «Actualizar Dropi»: la extensión solo acepta subir ahí.
export const CARPETA_SISCORE = "tmp-dropi-panel";

/**
 * Las tiendas de todos los países, con el código de su país. La cuenta de SISCORE es de una tienda, no del país elegido arriba: con Costa Rica
 * elegido, desde el 25 nov 2026 las lecturas de Kenku, Oferfy y Nuvo quedaban sin tienda (las guías nuevas sin pedido, nada entraba en Shopify y
 * la tienda de las guías leídas se borraba).
 * Solo los países de la persona (`permitidos` null = todos): alguien limitado a Costa Rica no lee ni carga guías de Kenku (revisión semanal de
 * seguridad, 30 nov 2026).
 */
export async function tiendasDeTodosLosPaises(supabase: SupabaseClient, permitidos: string[] | null): Promise<{ tienda: Tienda; codigoPais: string }[]> {
  const { data: paises } = await supabase.from("paises").select("id, codigo");
  const todas: { tienda: Tienda; codigoPais: string }[] = [];
  for (const p of paises ?? []) {
    if (permitidos !== null && !puedeVerPais(permitidos, String(p.codigo))) continue;
    const { tiendas } = await cargarTiendas(supabase, p.id as string);
    for (const t of tiendas) todas.push({ tienda: t, codigoPais: String(p.codigo) });
  }
  return todas;
}

export interface ResumenLecturaSiscore {
  guias: number;
  conPedido: number;
  rastreadas: number;
  cliente: string;
  shopify: ResultadoGuiasSolas | null;
}

/**
 * Guarda la lectura `id` (cada guía con su tienda —el cliente de SISCORE, «KENKU» = Kenku— y su pedido —la «Factura» es el número de Shopify—, el grupo de
 * su estado, las visitas sin entregar, cuándo se entregó y el rastreo) y borra el archivo temporal. `tiendaEsperada`: la tienda para la que se pidió la
 * lectura; si la cuenta de SISCORE es de otra, no se guarda nada. `rapida` (una sola guía): topes de tiempo más cortos, porque alguien espera.
 */
export async function guardarLecturaSiscore(
  supabase: SupabaseClient,
  id: string,
  persona: { id: string; nombre: string },
  paisesPermitidos: string[] | null,
  opciones: { tiendaEsperada?: string | null; rapida?: boolean } = {},
): Promise<ResumenLecturaSiscore | { error: string }> {
  const ruta = `${CARPETA_SISCORE}/${id}/siscore.json`;
  const fallar = async (msg: string) => {
    await supabase.from("tienda_guias_lecturas").update({ estado: "error", fin: new Date().toISOString(), error: msg.slice(0, 500) }).eq("id", id);
    return { error: msg };
  };
  const { data: archivo, error } = await supabase.storage.from(BUCKET_SISCORE).download(ruta);
  if (error || !archivo) return fallar("No llegó la lectura de SISCORE al sistema.");
  let lectura;
  try {
    lectura = leerLecturaSiscore(JSON.parse(await archivo.text()));
  } catch {
    lectura = null;
  }
  if (!lectura) return fallar("La lectura de SISCORE llegó vacía o con otro formato.");
  try {
    // La tienda del cliente de SISCORE y su unidad de Finanzas (donde están sus órdenes).
    const todas = await tiendasDeTodosLosPaises(supabase, paisesPermitidos);
    // La del cliente de la sesión de SISCORE y, si no se reconoce, la que se eligió al empezar la lectura.
    const { data: inicio } = await supabase.from("tienda_guias_lecturas").select("tienda_id").eq("id", id).maybeSingle();
    const tienda = tiendaDeClienteSiscore(lectura.cliente, todas.map((x) => x.tienda)) ?? todas.find((x) => x.tienda.id === inicio?.tienda_id)?.tienda ?? null;
    // Sin tienda no se guarda nada: guardar borraría la tienda de las guías y dejaría las nuevas sin su pedido.
    if (!tienda) return fallar(`No se reconoció la tienda de la cuenta «${lectura.cliente}» de SISCORE: no se guardó nada. Avísale a Hernán.`);
    if (opciones.tiendaEsperada && tienda.id !== opciones.tiendaEsperada) return fallar(`La cuenta de SISCORE es de ${tienda.nombre}, no de la tienda de este pedido: no se guardó nada.`);
    const codigoPais = todas.find((x) => x.tienda.id === tienda.id)?.codigoPais ?? "PA";
    const unidad = (await fuenteFinanzas(supabase, [tienda], codigoPais)).unidadDe.get(tienda.id) ?? null;
    // Los pedidos de esas guías, por su número en esa unidad.
    const numeros = [...new Set(lectura.guias.map((g) => pedidoDeFactura(g.factura)).filter((n): n is string => !!n))];
    const ordenDe = new Map<string, { id: string; fecha: string | null }>();
    if (unidad)
      for (let i = 0; i < numeros.length; i += 200) {
        const { data } = await supabase.from("ven_ordenes").select("id, numero, fecha").eq("unidad_id", unidad).in("numero", numeros.slice(i, i + 200));
        for (const o of data ?? []) ordenDe.set(String(o.numero).toUpperCase(), { id: o.id as string, fecha: (o.fecha as string | null) ?? null });
      }
    const filas = lectura.guias.map((g) => {
      const numero = pedidoDeFactura(g.factura);
      const { visitas, motivo } = visitasSinEntregar(g.historial);
      // Una guía emitida antes que el pedido es de otro (la factura se escribió mal): queda sin pedido, a la vista en Logística.
      const orden = numero ? (ordenDe.get(numero) ?? null) : null;
      return {
        guia: g.guia,
        tienda_id: tienda?.id ?? null,
        cliente: g.cliente,
        numero_pedido: numero,
        orden_id: orden && !guiaAntesDelPedido(g.fecha_emision, orden.fecha) ? orden.id : null,
        destino: g.destino,
        servicio: g.servicio,
        proceso: g.proceso,
        estado: g.estado,
        estado_grupo: grupoDeEstadoGuia(g.estado),
        fecha_estado: g.fecha_estado,
        fecha_emision: g.fecha_emision,
        recaudo: g.recaudo,
        visitas_sin_entregar: visitas,
        ultimo_motivo: motivo,
        entregada_en: momentoEntrega(g.historial),
        historial: g.historial,
        leida_en: lectura.leido_en,
      };
    });
    // Una guía a la que la lectura no le encuentra pedido conserva el que ya tenía (25 nov 2026): la que se unió a mano porque su factura venía mal
    // escrita (la 7224151768 decía 1916 y era del #1619) no se suelta en la próxima lectura.
    const sinPedido = filas.filter((f) => !f.orden_id).map((f) => f.guia);
    for (let i = 0; i < sinPedido.length; i += 200) {
      const { data } = await supabase.from("tienda_guias").select("guia, orden_id").in("guia", sinPedido.slice(i, i + 200)).not("orden_id", "is", null);
      const ya = new Map((data ?? []).map((x) => [String(x.guia), String(x.orden_id)]));
      for (const f of filas) if (!f.orden_id && ya.has(f.guia)) f.orden_id = ya.get(f.guia)!;
    }
    // Las guías saltadas (ya cerradas, sin abrir su rastreo) se guardan sin lo del rastreo: su historial, visitas y recaudo quedan como estaban.
    const rastreadas = filas.filter((_, i) => !lectura.guias[i].saltada);
    const saltadas = filas.filter((_, i) => lectura.guias[i].saltada).map(sinLoDelRastreo);
    for (const grupo of [rastreadas, saltadas])
      for (let i = 0; i < grupo.length; i += 200) {
        const { error: e } = await supabase.from("tienda_guias").upsert(grupo.slice(i, i + 200), { onConflict: "guia" });
        if (e) return fallar(`No se pudieron guardar las guías: ${e.message}`);
      }
    const resumen = { cliente: lectura.cliente, guias: filas.length, conPedido: filas.filter((f) => f.orden_id).length, rastreadas: rastreadas.length, desde: lectura.desde, hasta: lectura.hasta };
    await supabase.from("tienda_guias_lecturas").update({ estado: "listo", fin: new Date().toISOString(), cliente: lectura.cliente, resumen, error: null, ...(tienda ? { tienda_id: tienda.id, hechos: resumen.guias, total: resumen.guias } : {}) }).eq("id", id);
    await supabase.storage.from(BUCKET_SISCORE).remove([ruta]);
    // Las órdenes despachadas que Servientrega (o Monday) ya dan por entregadas o devueltas pasan a esa fase (12 nov 2026, pedido de Hernán).
    // Con un tope de tiempo (14 nov 2026): con cientos de guías (Oferfy) lo que no alcance lo toma la próxima lectura de Monday o de SISCORE.
    await actualizarEntregas(supabase, "Servientrega (lectura de SISCORE)", Date.now() + (opciones.rapida ? 12_000 : 30_000)).catch(() => null);
    // La fecha de despacho de los que salieron por Servientrega sin la fecha de Shopify (la emisión de la guía), 14 nov 2026.
    if (!opciones.rapida) await completarDatosEntrega(supabase, Date.now() + 10_000).catch(() => 0);
    // Las guías nuevas entran solas en Shopify (24 nov 2026, pedido de Hernán): lo que no entra va a Pedidos de tienda › «Guía sin cargar».
    // Con tope de tiempo: lo que no alcance entra en la próxima lectura.
    const shopify = tienda
      ? await cargarGuiasSolas(supabase, tienda.id, persona, Date.now() + (opciones.rapida ? 20_000 : 60_000)).catch((e: unknown) => ({ cargadas: 0, yaTenian: 0, pendientes: 0, quedan: 0, aviso: e instanceof Error ? e.message : "No se pudieron cargar las guías en Shopify." }))
      : null;
    // Las novedades nuevas de Servientrega se avisan al terminar la lectura (1 dic 2026), sin esperar la carga programada.
    await avisarNovedadesServientrega(supabase).catch(() => null);
    return { guias: resumen.guias, conPedido: resumen.conPedido, rastreadas: resumen.rastreadas, cliente: lectura.cliente, shopify };
  } catch (e) {
    return fallar(e instanceof Error ? e.message : "No se pudo guardar la lectura de SISCORE.");
  }
}
