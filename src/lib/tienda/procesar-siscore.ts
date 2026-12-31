// Guardar lo que subió la extensión de SISCORE (la lectura completa de Logística y, desde el 1 dic 2026, «Actualizar este pedido»). Sacado de
// `siscore-actions.ts` para que los dos caminos guarden igual; los permisos de cada uno se revisan en su acción, antes de llamar aquí.

import type { SupabaseClient } from "@supabase/supabase-js";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { cargarTiendas, type Tienda } from "@/lib/tienda/datos";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { unirGuiasPorFactura } from "@/lib/tienda/guias-por-factura-datos";
import { avisarNovedadesServientrega } from "@/lib/tienda/novedades-servientrega-datos";
import { guiaDeOtraTienda, soloLasDelPedido, type GuiaGuardada } from "@/lib/tienda/siscore-guias-ajenas";
import { grupoDeEstadoGuia, guiaAntesDelPedido, leerLecturaSiscore, momentoEntrega, pedidoDeFactura, sinLoDelRastreo, tiendaDeClienteSiscore, visitasSinEntregar } from "@/lib/tienda/siscore";
import { informeCortado, lecturaPorRecuperar } from "@/lib/tienda/lecturas-siscore";
import { prefijoDelEspacio } from "@/lib/espacios/registro";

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
    const { tiendas } = await cargarTiendas(supabase, p.id as string, true);
    for (const t of tiendas) todas.push({ tienda: t, codigoPais: String(p.codigo) });
  }
  return todas;
}

export interface ResumenLecturaSiscore {
  /** La tienda de la cuenta de SISCORE que se guardó (para seguir con ella: guías a Shopify). */
  tiendaId: string;
  guias: number;
  conPedido: number;
  rastreadas: number;
  /** Guías del archivo que ya son de pedidos de otra tienda (o de una tienda de otro país): no se guardaron (auditoría de seguridad, 7 dic 2026). */
  rechazadas: number;
  cliente: string;
  shopify: ResultadoGuiasSolas | null;
  /** SISCORE cortó el informe en 3000 guías y la extensión no lo pidió por ventanas: faltan las más nuevas (31 dic 2026). */
  cortada?: boolean;
}

/**
 * Guarda la lectura `id` (cada guía con su tienda —el cliente de SISCORE, «KENKU» = Kenku— y su pedido —la «Factura» es el número de Shopify—, el grupo de
 * su estado, las visitas sin entregar, cuándo se entregó y el rastreo) y borra el archivo temporal. `tiendaEsperada`: la tienda para la que se pidió la
 * lectura; si la cuenta de SISCORE es de otra, no se guarda nada. `rapida` (una sola guía): topes de tiempo más cortos, porque alguien espera.
 * `soloGuias` («Actualizar este pedido»): solo se guardan esas guías (las del pedido); el resto del archivo se ignora.
 * `soloGuardar` (31 dic 2026): guarda las guías y las une a su pedido y nada más. Poner los pedidos al día, cargar las guías en Shopify y avisar las novedades
 * son pasos aparte, cada uno con su propio tiempo y su avance en pantalla (`ponerAlDiaLogistica`, `cargarGuiasNuevasSiscore`): todo junto en una sola llamada
 * pasaba de los 120 s con una tienda grande y la lectura parecía fallar aunque las guías ya estaban guardadas.
 * Auditoría de seguridad, 7 dic 2026: el archivo lo sube el navegador. Una guía que ya es de otra tienda (guardada con otra tienda, o sin tienda pero
 * unida a un pedido de otra unidad) no se pisa ni cambia de tienda: se salta y se cuenta en `rechazadas` (`guiaDeOtraTienda`).
 */
export async function guardarLecturaSiscore(
  supabase: SupabaseClient,
  id: string,
  persona: { id: string; nombre: string },
  paisesPermitidos: string[] | null,
  opciones: { tiendaEsperada?: string | null; rapida?: boolean; soloGuias?: ReadonlySet<string> | null; soloGuardar?: boolean } = {},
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
    // Las unidades de Finanzas activas de la tienda (puede coincidir con dos). Si la consulta falla, no se guarda nada: sin saber la unidad no se
    // puede ubicar el pedido de cada guía (revisión de la auditoría de seguridad, 7 dic 2026).
    const { data: filasUnidad, error: eUnidad } = await supabase.from("fin_unidades").select("id, nombre").eq("pais", codigoPais).eq("clase", "tienda").eq("activo", true);
    if (eUnidad) return fallar(`No se pudo revisar la unidad de Finanzas de ${tienda.nombre}: ${eUnidad.message}. No se guardó nada; vuelve a leer en un momento.`);
    const unidades = new Set((filasUnidad ?? []).filter((x) => mismaTiendaUnidad(tienda.nombre, String(x.nombre))).map((x) => String(x.id)));
    // Lo que ya está guardado de cada guía del archivo (su tienda, su pedido y la unidad de ese pedido), para no pisar las de otra tienda
    // (auditoría de seguridad, 7 dic 2026).
    const delArchivo = soloLasDelPedido(lectura.guias, opciones.soloGuias);
    const guardadas = new Map<string, GuiaGuardada>();
    const nombresGuias = [...new Set(delArchivo.map((g) => g.guia))];
    for (let i = 0; i < nombresGuias.length; i += 200) {
      const { data, error: e } = await supabase.from("tienda_guias").select("guia, tienda_id, orden_id").in("guia", nombresGuias.slice(i, i + 200));
      if (e) return fallar(`No se pudieron revisar las guías guardadas: ${e.message}`);
      for (const x of data ?? []) guardadas.set(String(x.guia), { tiendaId: (x.tienda_id as string | null) ?? null, ordenId: (x.orden_id as string | null) ?? null, unidadOrden: null });
    }
    const ordenesGuardadas = [...new Set([...guardadas.values()].map((x) => x.ordenId).filter((x): x is string => !!x))];
    const unidadDeOrden = new Map<string, string | null>();
    for (let i = 0; i < ordenesGuardadas.length; i += 200) {
      const { data, error: e } = await supabase.from("ven_ordenes").select("id, unidad_id").in("id", ordenesGuardadas.slice(i, i + 200));
      if (e) return fallar(`No se pudieron revisar los pedidos de las guías: ${e.message}`);
      for (const o of data ?? []) unidadDeOrden.set(String(o.id), (o.unidad_id as string | null) ?? null);
    }
    for (const g of guardadas.values()) g.unidadOrden = g.ordenId ? (unidadDeOrden.get(g.ordenId) ?? null) : null;
    const guias = delArchivo.filter((g) => !guiaDeOtraTienda(guardadas.get(g.guia), tienda.id, unidades));
    const rechazadas = delArchivo.length - guias.length;
    // Los pedidos de esas guías, por su número en esa unidad.
    const numeros = [...new Set(guias.map((g) => pedidoDeFactura(g.factura)).filter((n): n is string => !!n))];
    // Con dos unidades, un número que aparece en las dos no se sabe de cuál es: queda sin pedido.
    const ordenDe = new Map<string, { id: string; fecha: string | null } | null>();
    if (unidades.size)
      for (let i = 0; i < numeros.length; i += 200) {
        const { data } = await supabase.from("ven_ordenes").select("id, numero, fecha").in("unidad_id", [...unidades]).in("numero", numeros.slice(i, i + 200));
        for (const o of data ?? []) {
          const k = String(o.numero).toUpperCase();
          ordenDe.set(k, ordenDe.has(k) && ordenDe.get(k)?.id !== o.id ? null : { id: o.id as string, fecha: (o.fecha as string | null) ?? null });
        }
      }
    const filas = guias.map((g) => {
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
    // Las que quedan aquí ya pasaron `guiaDeOtraTienda`: no es claro que el pedido que conservan sea de otra tienda.
    for (const f of filas) {
      const ya = f.orden_id ? null : (guardadas.get(f.guia)?.ordenId ?? null);
      if (ya) f.orden_id = ya;
    }
    // Las guías saltadas (ya cerradas, sin abrir su rastreo) se guardan sin lo del rastreo: su historial, visitas y recaudo quedan como estaban.
    const rastreadas = filas.filter((_, i) => !guias[i].saltada);
    const saltadas = filas.filter((_, i) => guias[i].saltada).map(sinLoDelRastreo);
    for (const grupo of [rastreadas, saltadas])
      for (let i = 0; i < grupo.length; i += 200) {
        const { error: e } = await supabase.from("tienda_guias").upsert(grupo.slice(i, i + 200), { onConflict: "guia" });
        if (e) return fallar(`No se pudieron guardar las guías: ${e.message}`);
      }
    const resumen = { cliente: lectura.cliente, guias: filas.length, conPedido: filas.filter((f) => f.orden_id).length, rastreadas: rastreadas.length, rechazadas, desde: lectura.desde, hasta: lectura.hasta };
    await supabase.from("tienda_guias_lecturas").update({ estado: "listo", fin: new Date().toISOString(), cliente: lectura.cliente, resumen, error: null, ...(tienda ? { tienda_id: tienda.id, hechos: resumen.guias, total: resumen.guias } : {}) }).eq("id", id);
    await supabase.storage.from(BUCKET_SISCORE).remove([ruta]);
    // Las guías que quedaron sueltas pero cuya factura nombra el pedido (dos pedidos juntos, o una guía que despacho sacó por la cuenta de otra tienda) se unen solas (28 dic 2026).
    await unirGuiasPorFactura(supabase, { limite: 300 }).catch(() => null);
    if (opciones.soloGuardar) return { tiendaId: tienda.id, guias: resumen.guias, conPedido: resumen.conPedido, rastreadas: resumen.rastreadas, rechazadas, cliente: lectura.cliente, shopify: null, cortada: informeCortado(lectura.guias.length, lectura.ventanas) };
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
    return { tiendaId: tienda.id, guias: resumen.guias, conPedido: resumen.conPedido, rastreadas: resumen.rastreadas, rechazadas, cliente: lectura.cliente, shopify };
  } catch (e) {
    return fallar(e instanceof Error ? e.message : "No se pudo guardar la lectura de SISCORE.");
  }
}

/** Una vez por minuto como mucho por servidor y espacio: la miran el cron, Logística y «Actualizar Servientrega», y no hace falta más. */
const ultimaRevision = new Map<string, number>();

/**
 * Guarda las lecturas de SISCORE que dejaron su archivo sin guardar (31 dic 2026, pedido de Jhokser): la extensión sube lo que leyó aunque la pestaña de
 * Logística ya no esté, pero guardarlo lo hacía solo esa pestaña (y con una tienda grande se tapaba, se daba por abandonada y el archivo se quedaba ahí).
 * Mira las lecturas recientes sin resumen que se cerraron como error o dejaron de avanzar y, si su archivo está en el almacén, lo guarda como lo haría la
 * pantalla (solo guardar las guías y unirlas a su pedido; poner los pedidos al día lo hace la carga programada). Cada una se reclama antes, así dos pantallas
 * o el cron no la guardan dos veces. Nunca lanza.
 */
export async function procesarLecturasHuerfanas(supabase: SupabaseClient, hasta: number): Promise<{ guardadas: number; detalle: string[] }> {
  const salida = { guardadas: 0, detalle: [] as string[] };
  const ahora = Date.now();
  const espacio = await prefijoDelEspacio();
  if (ahora - (ultimaRevision.get(espacio) ?? 0) < 60_000) return salida;
  ultimaRevision.set(espacio, ahora);
  try {
    const desde = new Date(ahora - 36 * 3_600_000).toISOString();
    const { data } = await supabase
      .from("tienda_guias_lecturas")
      .select("id, estado, resumen, inicio, avance_en, tienda_id, iniciado_por, iniciado_por_nombre")
      .in("estado", ["corriendo", "error"])
      .gte("inicio", desde)
      .order("inicio", { ascending: false })
      .limit(12);
    for (const l of (data ?? []) as Record<string, unknown>[]) {
      if (Date.now() > hasta) break;
      if (!lecturaPorRecuperar({ estado: String(l.estado), resumen: l.resumen, inicio: String(l.inicio), avance_en: (l.avance_en as string | null) ?? null }, Date.now())) continue;
      const id = String(l.id);
      const { data: archivos } = await supabase.storage.from(BUCKET_SISCORE).list(`${CARPETA_SISCORE}/${id}`, { limit: 5 });
      if (!(archivos ?? []).some((a) => a.name === "siscore.json")) continue;
      // La reclama: pasa a «corriendo» con el avance de ahora, solo si nadie la movió desde que se leyó.
      let reclamo = supabase.from("tienda_guias_lecturas").update({ estado: "corriendo", avance_en: new Date().toISOString(), error: null }).eq("id", id).eq("estado", String(l.estado));
      reclamo = l.avance_en ? reclamo.eq("avance_en", String(l.avance_en)) : reclamo.is("avance_en", null);
      const { data: mia } = await reclamo.select("id");
      if (!mia?.length) continue;
      const r = await guardarLecturaSiscore(supabase, id, { id: (l.iniciado_por as string | null) ?? "", nombre: String(l.iniciado_por_nombre ?? "Sistema (lectura recuperada)") }, null, { tiendaEsperada: (l.tienda_id as string | null) ?? null, soloGuardar: true });
      if ("error" in r) salida.detalle.push(`${id}: ${r.error}`);
      else {
        salida.guardadas++;
        salida.detalle.push(`${id}: ${r.guias} guías de ${r.cliente} guardadas (la pestaña que la leyó ya no estaba)`);
      }
    }
  } catch (e) {
    salida.detalle.push(e instanceof Error ? e.message : "No se pudieron revisar las lecturas sin guardar.");
  }
  return salida;
}
