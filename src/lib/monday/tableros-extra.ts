// Monday › los tableros de cada repartidor (migración 0282, 12 nov 2026, pedido de Hernán). El consolidado «DELIVERY REPORTES DIARIOS» (`mon_config`)
// llega hasta el 31/10; lo de noviembre está en el tablero de cada repartidor, con las mismas columnas. La tarea `monday`, después del consolidado,
// lee estos tableros completos (cada uno con su propio avance) y guarda sus ítems en `mon_despachos` igual que los del consolidado. Las columnas se
// reconocen por el título de las del consolidado (`mapeoPorTitulos`, pura y con prueba) y quedan guardadas en el tablero. Si un tablero no termina en
// el tiempo de la ejecución, sigue entero en la próxima.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "../finanzas/clasificacion";
import { COLUMNA_GRUPO, COLUMNA_NOMBRE, completarMapeo, CONSULTA_COLUMNAS, CONSULTA_PRIMERA, CONSULTA_SIGUIENTE, consultaPrimeraDesde, ITEMS_POR_PAGINA, cambioDesde, despachoDeItem, faltaCompletar, leerColumnas, leerMapeo, leerPagina, leerReglasEstado, sugerirMapeo, type ColumnaTablero, type MapeoColumnas } from "./columnas";
import { consultarMonday, guardarDespachos, mondayConfigurado } from "./sincronizar";
import { buscarMovidos, moverDeDia, traerItems } from "./movidos";
import { MENSAJE_SIN_TABLERO, tableroEntregado } from "./conexion";
import { CONSULTA_ESPACIOS, CONSULTA_TABLEROS_DEL_ESPACIO, PAGINAS_MAXIMAS, espaciosDe, nuevosDeRepartidor, tablerosDe, type TableroDeMonday } from "./descubrir-tableros";

/**
 * El mapeo de un tablero de repartidor a partir del del consolidado: cada dato toma la columna con el mismo título (sin tildes ni mayúsculas).
 * El nombre del ítem y el grupo valen igual en todos los tableros. Sin la columna de pedido o de estado no se puede leer: null.
 */
export function mapeoPorTitulos(mapeo: MapeoColumnas, principal: ColumnaTablero[], extra: ColumnaTablero[]): MapeoColumnas | null {
  const tituloDe = new Map(principal.map((c) => [c.id, normalizar(c.titulo)]));
  const porTitulo = new Map<string, string>();
  for (const c of extra) if (!porTitulo.has(normalizar(c.titulo))) porTitulo.set(normalizar(c.titulo), c.id);
  const salida: MapeoColumnas = {};
  for (const [campo, id] of Object.entries(mapeo) as [keyof MapeoColumnas, string][]) {
    if (id === COLUMNA_NOMBRE || id === COLUMNA_GRUPO) {
      salida[campo] = id;
      continue;
    }
    const titulo = tituloDe.get(id);
    const otro = titulo ? porTitulo.get(titulo) : undefined;
    if (otro) salida[campo] = otro;
  }
  return salida.pedido && salida.estado ? salida : null;
}

/** ¿Es un tablero de devoluciones? («Devoluciones Kenku», «Devoluciones Oferfy»…): sus ítems se guardan con la clase «devolucion». */
export const esTableroDeDevoluciones = (nombre: string) => /^devoluc/i.test(nombre);

/**
 * Agrega solos los tableros de los repartidores nuevos (28 dic 2026): busca en los espacios de trabajo donde ya hay tableros leídos y registra los que tienen las columnas del consolidado y
 * un nombre que no es de devoluciones, cambios ni pruebas. Hasta `NUEVOS_POR_VUELTA` por ejecución. Nunca lanza: si Monday no responde, no cambia nada.
 */
export async function descubrirTablerosNuevos(supabase: SupabaseClient, tableroPrincipal: string, mapeoPrincipal: MapeoColumnas): Promise<string> {
  try {
    const { data: filas } = await supabase.from("mon_tableros_extra").select("tablero_id");
    const conocidos = new Set<string>([tableroPrincipal, ...((filas ?? []) as { tablero_id: string }[]).map((f) => String(f.tablero_id))]);
    const espacios = espaciosDe(await consultarMonday(CONSULTA_ESPACIOS, { ids: [...conocidos] }));
    if (!espacios.length) return "";
    const columnasPrincipal = leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [tableroPrincipal] }))?.columnas;
    if (!columnasPrincipal?.length) return "";
    const todos: TableroDeMonday[] = [];
    for (let pagina = 1; pagina <= PAGINAS_MAXIMAS; pagina++) {
      const lote = tablerosDe(await consultarMonday(CONSULTA_TABLEROS_DEL_ESPACIO, { ws: espacios, pagina }));
      todos.push(...lote);
      if (lote.length < 100) break;
    }
    const nuevos = nuevosDeRepartidor(todos, conocidos, Object.keys(mapeoPrincipal).length, (columnas) => mapeoPorTitulos(mapeoPrincipal, columnasPrincipal, columnas));
    if (!nuevos.length) return "";
    const agregados: string[] = [];
    for (const n of nuevos) {
      const { error } = await supabase.from("mon_tableros_extra").insert({ tablero_id: n.tablero.id, nombre: n.tablero.nombre, columnas: n.mapeo, activo: true });
      if (error) {
        console.info(`[monday] no se pudo agregar el tablero «${n.tablero.nombre}»: ${error.message}`);
        continue;
      }
      agregados.push(n.tablero.nombre);
    }
    if (agregados.length) console.info(`[monday] tableros de repartidores agregados solos: ${agregados.join(", ")}`);
    return agregados.length ? `Tableros nuevos de repartidores: ${agregados.join(", ")}. ` : "";
  } catch (e) {
    console.info(`[monday] no se pudieron buscar tableros nuevos: ${e instanceof Error ? e.message : String(e)}`);
    return "";
  }
}

/**
 * Lee los tableros de los repartidores que alcancen antes de `limite`. Sin la migración 0282 o sin tableros, no hace nada. Con `solo`, lee nada más esos
 * tableros y no busca nuevos (30 dic 2026: el botón «Actualizar» de la app del delivery lee el suyo, `leer-repartidor.ts`).
 */
export async function sincronizarTablerosExtra(supabase: SupabaseClient, limite: number, solo?: readonly string[]): Promise<string> {
  if (!(await mondayConfigurado())) return "";
  // Solo los de despachos: el de cambios y reembolsos (clase «postventa», migración 0290) lo lee `postventa.ts`. Sin la 0290 no hay columna `clase`.
  // `prueba` (migración 0363): el tablero de prueba del panel del repartidor. Sin la 0363, sin esa columna.
  const consulta = (conClase: boolean, conPrueba: boolean) => {
    const q = supabase.from("mon_tableros_extra").select(`tablero_id, nombre, columnas, cursor_actualizado${conPrueba ? ", prueba" : ""}`).eq("activo", true);
    if (solo) q.in("tablero_id", [...solo]);
    return (conClase ? q.eq("clase", "despachos") : q).order("ultima_lectura", { ascending: true, nullsFirst: true });
  };
  let { data: tableros, error } = (await consulta(true, true)) as unknown as { data: Record<string, unknown>[] | null; error: { message: string } | null };
  if (error && /prueba/.test(error.message)) ({ data: tableros, error } = (await consulta(true, false)) as unknown as { data: Record<string, unknown>[] | null; error: { message: string } | null });
  if (error && /clase/.test(error.message)) ({ data: tableros, error } = (await consulta(false, false)) as unknown as { data: Record<string, unknown>[] | null; error: { message: string } | null });
  if (error || !tableros?.length) return "";
  const { data: cfg } = await supabase.from("mon_config").select("tablero_id, columnas, estados").eq("id", 1).maybeSingle();
  const mapeoPrincipal = leerMapeo(cfg?.columnas);
  if (!cfg?.tablero_id || !mapeoPrincipal.pedido || !mapeoPrincipal.estado) return "";
  // Los tableros de repartidores nuevos se agregan solos (28 dic 2026); su primera lectura es en la vuelta siguiente.
  const nuevosTableros = solo ? "" : await descubrirTablerosNuevos(supabase, String(cfg.tablero_id), mapeoPrincipal);
  const reglas = leerReglasEstado(cfg.estados);
  const { data: unidadesData } = await supabase.from("fin_unidades").select("id, nombre");
  const unidades = (unidadesData ?? []) as { id: string; nombre: string }[];
  let columnasPrincipal: ColumnaTablero[] | null = null;

  const hechos: string[] = [];
  for (const t of tableros as unknown as { tablero_id: string; nombre: string; columnas: unknown; cursor_actualizado: string | null; prueba?: boolean }[]) {
    if (Date.now() > limite) break;
    try {
      let mapeo = t.columnas ? leerMapeo(t.columnas) : null;
      if (!mapeo?.pedido || !mapeo.estado) {
        columnasPrincipal ??= leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [String(cfg.tablero_id)] }))?.columnas ?? [];
        const propias = leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [t.tablero_id] }));
        if (!propias) throw new Error("El tablero no existe o el token de Monday no tiene acceso a él.");
        mapeo = mapeoPorTitulos(mapeoPrincipal, columnasPrincipal, propias.columnas);
        if (!mapeo) throw new Error("No tiene columnas con el mismo título que las de pedido y estado del consolidado.");
        // Las de los asesores (solo las tiene el tablero de devoluciones; migración 0288), por su título.
        const sugeridas = sugerirMapeo(propias.columnas);
        if (sugeridas.estado_asesores) mapeo.estado_asesores = sugeridas.estado_asesores;
        if (sugeridas.observaciones_asesores) mapeo.observaciones_asesores = sugeridas.observaciones_asesores;
        await supabase.from("mon_tableros_extra").update({ columnas: mapeo }).eq("tablero_id", t.tablero_id);
      }
      // La forma de pago y el monto cobrado (14 nov 2026), por su título, en los tableros que ya tenían su mapeo guardado.
      if (faltaCompletar(mapeo)) {
        const propias = leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [t.tablero_id] }));
        const completo = propias ? completarMapeo(mapeo, propias.columnas) : null;
        if (completo) {
          mapeo = completo;
          await supabase.from("mon_tableros_extra").update({ columnas: completo }).eq("tablero_id", t.tablero_id);
        }
      }
      let cursor: string | null = null;
      let primera = true;
      let maximo: string | null = null;
      let leidos = 0;
      let guardados = 0;
      while (primera || cursor) {
        if (!primera && Date.now() > limite) break;
        // Un tablero de devoluciones se lee ENTERO en cada vuelta (18 dic 2026, asesor de Kenku: los pedidos 2542 y 2571 estaban en Monday y no salían en el sistema, y 2305 y 2363, ya cancelados, seguían en
        // «Devolución ciudad»): un ítem que se mueve de tablero o de grupo no siempre cambia su «última actualización» en Monday, y la lectura de solo lo actualizado no lo ve. Son pocos ítems (decenas o
        // un centenar por tablero), así que leerlos todos cuesta una página.
        const completa = esTableroDeDevoluciones(t.nombre);
        const json = primera ? await consultarMonday(completa ? CONSULTA_PRIMERA : consultaPrimeraDesde(t.cursor_actualizado), { ids: [t.tablero_id], limit: ITEMS_POR_PAGINA }) : await consultarMonday(CONSULTA_SIGUIENTE, { cursor, limit: ITEMS_POR_PAGINA });
        // Sin acceso a un tablero privado Monday contesta bien pero sin el tablero: antes eso se leía como «0 ítems» y no se veía (28 dic 2026).
        if (primera && !tableroEntregado(json)) throw new Error(MENSAJE_SIN_TABLERO);
        primera = false;
        const pagina = leerPagina(json);
        const cambiados = completa ? pagina.items : pagina.items.filter((i) => cambioDesde(i, t.cursor_actualizado));
        guardados += await guardarDespachos(supabase, t.tablero_id, cambiados.map((i) => despachoDeItem(i, mapeo, reglas)), unidades, esTableroDeDevoluciones(t.nombre) ? "devolucion" : "ciudad", t.prueba === true);
        leidos += pagina.items.length;
        const max = pagina.items.map((i) => i.updated_at ?? "").filter(Boolean).sort().at(-1) ?? null;
        if (max && (!maximo || max > maximo)) maximo = max;
        cursor = pagina.cursor;
      }
      // Sin terminar, el avance no se mueve: la próxima ejecución lo vuelve a leer entero.
      if (cursor) {
        hechos.push(`${t.nombre}: ${guardados} guardados, sigue en la próxima`);
        continue;
      }
      // Los que cambiaron de día en Monday sin quedar «modificados» (30 dic 2026). Los de devoluciones ya se leyeron enteros. Si falla, lo leído vale igual.
      let movidos = "";
      if (!esTableroDeDevoluciones(t.nombre) && mapeo.fecha_despacho === COLUMNA_GRUPO) {
        try {
          const r = await buscarMovidos(supabase, t.tablero_id, limite);
          if (r) {
            const n = await moverDeDia(supabase, r.mover);
            const traidos = r.traer.length ? await guardarDespachos(supabase, t.tablero_id, (await traerItems(r.traer)).map((i) => despachoDeItem(i, mapeo, reglas)), unidades, "ciudad", t.prueba === true) : 0;
            movidos = [n && `${n} cambiados de día`, traidos && `${traidos} que faltaban`, r.cerrados && `${r.cerrados} movidos en semanas ya enviadas o firmadas: revísalos a mano`].filter(Boolean).join(", ");
          }
        } catch (e) {
          console.info(`[monday] ${t.nombre}: no se pudo revisar qué cambió de día: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      const { count } = await supabase.from("mon_despachos").select("item_id", { count: "exact", head: true }).eq("tablero_id", t.tablero_id);
      await supabase
        .from("mon_tableros_extra")
        .update({ cursor_actualizado: maximo ?? t.cursor_actualizado, items: count ?? leidos, ultima_lectura: new Date().toISOString(), ultimo_error: null })
        .eq("tablero_id", t.tablero_id);
      hechos.push(`${t.nombre}: ${guardados} de ${leidos}${movidos ? ` (${movidos})` : ""}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No se pudo leer.";
      await supabase.from("mon_tableros_extra").update({ ultimo_error: msg.slice(0, 1000), ultima_lectura: new Date().toISOString() }).eq("tablero_id", t.tablero_id);
      hechos.push(`${t.nombre}: ${msg}`);
      if (/429/.test(msg)) break;
    }
  }
  return hechos.length || nuevosTableros ? `${nuevosTableros}${hechos.length ? `Tableros de repartidores: ${hechos.join("; ")}.` : ""}`.trim() : "";
}
