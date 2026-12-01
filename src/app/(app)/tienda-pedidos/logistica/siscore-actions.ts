"use server";

import { soloSinLimite } from "@/lib/tienda/acceso";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { revalidatePath } from "next/cache";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarTiendas, type Tienda } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { tiendaDeClienteSiscore } from "@/lib/tienda/siscore";
import { grupoDeEstadoGuia, guiaAntesDelPedido, leerLecturaSiscore, momentoEntrega, pedidoDeFactura, sinLoDelRastreo, visitasSinEntregar } from "@/lib/tienda/siscore";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { avisarNovedadesServientrega } from "@/lib/tienda/novedades-servientrega-datos";

const RUTA = "/tienda-pedidos/logistica";
const BUCKET = "wms-compras";
// La misma carpeta temporal de «Actualizar Dropi»: la extensión solo acepta subir ahí.
const CARPETA = "tmp-dropi-panel";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALTA = "Falta correr en Supabase la migración 0280 (guías de SISCORE).";

/** Una lectura en curso que no avanzó en este tiempo se da por abandonada (se cerró la pestaña o se cortó) y ya no frena otra. */
const VIVA_MS = 2 * 60_000;
const FALTA_AVANCE = "Falta correr en Supabase la migración 0294 (avance de SISCORE por tienda).";

export interface LecturaEnCurso {
  id: string;
  tiendaId: string | null;
  tienda: string;
  hechos: number;
  total: number;
  inicio: string;
  por: string | null;
}

const porcentaje = (hechos: number, total: number) => (total > 0 ? Math.min(99, Math.floor((hechos / total) * 100)) : 0);

/**
 * Las tiendas de todos los países, con el código de su país. La cuenta de SISCORE es de una tienda, no del país elegido arriba: con Costa Rica
 * elegido, desde el 25 nov 2026 las lecturas de Kenku, Oferfy y Nuvo quedaban sin tienda (las guías nuevas sin pedido, nada entraba en Shopify y
 * la tienda de las guías leídas se borraba).
 * Solo los países de la persona (`permitidos` null = todos): alguien limitado a Costa Rica no lee ni carga guías de Kenku (revisión semanal de
 * seguridad, 30 nov 2026).
 */
async function tiendasDeTodosLosPaises(supabase: ReturnType<typeof createServiceClient>, permitidos: string[] | null): Promise<{ tienda: Tienda; codigoPais: string }[]> {
  const { data: paises } = await supabase.from("paises").select("id, codigo");
  const todas: { tienda: Tienda; codigoPais: string }[] = [];
  for (const p of paises ?? []) {
    if (permitidos !== null && !puedeVerPais(permitidos, String(p.codigo))) continue;
    const { tiendas } = await cargarTiendas(supabase, p.id as string);
    for (const t of tiendas) todas.push({ tienda: t, codigoPais: String(p.codigo) });
  }
  return todas;
}

/** Las lecturas de SISCORE que siguen avanzando (de cualquier tienda), para mostrar su porcentaje. Las que dejaron de avanzar se cierran. */
async function lecturasVivas(supabase: ReturnType<typeof createServiceClient>): Promise<LecturaEnCurso[] | null> {
  const { data, error } = await supabase
    .from("tienda_guias_lecturas")
    .select("id, tienda_id, hechos, total, inicio, avance_en, iniciado_por_nombre, tiendas(nombre)")
    .eq("estado", "corriendo")
    .gte("inicio", new Date(Date.now() - 6 * 60 * 60_000).toISOString());
  if (error) return null;
  const vivas: LecturaEnCurso[] = [];
  const muertas: string[] = [];
  for (const x of (data ?? []) as Record<string, unknown>[]) {
    const ultimo = Date.parse(String(x.avance_en ?? x.inicio));
    if (Date.now() - ultimo > VIVA_MS) {
      muertas.push(String(x.id));
      continue;
    }
    const t = (Array.isArray(x.tiendas) ? x.tiendas[0] : x.tiendas) as { nombre?: string } | null;
    vivas.push({ id: String(x.id), tiendaId: (x.tienda_id as string | null) ?? null, tienda: t?.nombre ?? "la tienda", hechos: Number(x.hechos ?? 0), total: Number(x.total ?? 0), inicio: String(x.inicio), por: (x.iniciado_por_nombre as string | null) ?? null });
  }
  if (muertas.length)
    await supabase.from("tienda_guias_lecturas").update({ estado: "error", fin: new Date().toISOString(), error: "Se dejó de actualizar (se cerró la pestaña o se cortó)." }).in("id", muertas);
  return vivas;
}

/** Lo que se está leyendo ahora en SISCORE, con su avance (lo pide la pantalla cada pocos segundos). */
export async function lecturasSiscoreEnCurso(): Promise<LecturaEnCurso[]> {
  try {
    await requireModulo("tienda-logistica");
  } catch {
    return [];
  }
  // Leer SISCORE es del equipo de Ecomfive (17 nov 2026): quien tiene tiendas limitadas no ve las lecturas de otras tiendas.
  if (await soloSinLimite()) {
    return [];
  }
  return (await lecturasVivas(createServiceClient())) ?? [];
}

/**
 * Empieza una lectura de SISCORE (14 nov 2026: por tienda). `clienteSesion` es la cuenta abierta en SISCORE («KENKU»); `tiendaElegida`, la tienda
 * que se mira en Logística. Si no coinciden, no lee (avisa con qué cuenta entrar). Solo frena una lectura de la **misma** tienda que siga avanzando.
 * Da la dirección firmada donde la extensión sube lo leído y `saltar` (18 nov 2026): las guías de esa tienda que ya están cerradas (entregadas o devueltas)
 * con su rastreo guardado, con su estado; la extensión (0.8.3) no vuelve a abrir el rastreo de las que siguen con ese estado. Solo quien puede modificar
 * Logística de tienda.
 */
export async function empezarLecturaSiscore(
  clienteSesion: string | null,
  tiendaElegida: string | null,
): Promise<{ id: string; tienda: string | null; subida: { siscore: string }; saltar: Record<string, string> } | { error: string }> {
  const limite = await soloSinLimite();
  if (limite) return { error: limite };
  let u;
  try {
    u = await requireModuloEscritura("tienda-logistica");
  } catch {
    return { error: "Tu rol solo puede ver Logística." };
  }
  const supabase = createServiceClient();
  const tiendas = (await tiendasDeTodosLosPaises(supabase, u.paisesPermitidos)).map((x) => x.tienda);
  const deSesion = clienteSesion ? tiendaDeClienteSiscore(clienteSesion, tiendas) : null;
  const elegida = tiendaElegida && UUID.test(tiendaElegida) ? (tiendas.find((t) => t.id === tiendaElegida) ?? null) : null;
  if (elegida && clienteSesion && deSesion?.id !== elegida.id)
    return { error: `La sesión abierta en SISCORE es de ${clienteSesion}. Para ${elegida.nombre}, cierra sesión en SISCORE y entra con la cuenta de ${elegida.nombre}.` };
  const tienda = deSesion ?? elegida;
  const vivas = await lecturasVivas(supabase);
  if (!vivas) return { error: FALTA_AVANCE };
  const misma = vivas.find((v) => v.tiendaId === (tienda?.id ?? null));
  if (misma) return { error: `Ya se está leyendo Servientrega de ${misma.tienda}: ${porcentaje(misma.hechos, misma.total)} %${misma.total ? ` (${misma.hechos} de ${misma.total} guías)` : ""}. Espera a que termine.` };
  const { data, error } = await supabase
    .from("tienda_guias_lecturas")
    .insert({ iniciado_por: u.id, iniciado_por_nombre: u.nombre || u.email, tienda_id: tienda?.id ?? null, avance_en: new Date().toISOString() })
    .select("id")
    .single();
  if (error || !data) return { error: /tienda_id|avance_en/.test(error?.message ?? "") ? FALTA_AVANCE : FALTA };
  const id = data.id as string;
  const { data: s, error: e } = await supabase.storage.from(BUCKET).createSignedUploadUrl(`${CARPETA}/${id}/siscore.json`, { upsert: true });
  if (e || !s) {
    await supabase.from("tienda_guias_lecturas").update({ estado: "error", fin: new Date().toISOString(), error: "No se pudo preparar la subida." }).eq("id", id);
    return { error: "No se pudo preparar la subida." };
  }
  return { id, tienda: tienda?.nombre ?? null, subida: { siscore: s.signedUrl }, saltar: tienda ? await guiasCerradas(supabase, tienda.id) : {} };
}

/** Las guías cerradas de una tienda con su rastreo ya guardado (de los últimos 90 días: la lectura trae 75), con su estado. Si falla, ninguna: se rastrea todo. */
async function guiasCerradas(supabase: ReturnType<typeof createServiceClient>, tiendaId: string): Promise<Record<string, string>> {
  const desde = new Date(Date.now() - 90 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const r = await traerTodasConError<{ guia: string; estado: string | null }>((d, h) =>
    supabase
      .from("tienda_guias")
      .select("guia, estado")
      .eq("tienda_id", tiendaId)
      .in("estado_grupo", ["entregado", "devuelto"])
      .neq("historial", "[]")
      .gte("fecha_emision", desde)
      .order("guia")
      .range(d, h),
  );
  const saltar: Record<string, string> = {};
  for (const g of r.data ?? []) if (g.estado) saltar[g.guia] = g.estado;
  return saltar;
}

/** El avance de una lectura (guías con su rastreo leídas de cuántas): lo manda la pantalla que lee, para que cualquiera vea el porcentaje. */
export async function avanceLecturaSiscore(id: string, hechos: number, total: number): Promise<{ ok: true }> {
  if (await soloSinLimite()) return { ok: true };
  try {
    await requireModuloEscritura("tienda-logistica");
  } catch {
    return { ok: true };
  }
  if (!UUID.test(String(id))) return { ok: true };
  const h = Math.max(0, Math.floor(Number(hechos) || 0));
  const t = Math.max(h, Math.floor(Number(total) || 0));
  await createServiceClient().from("tienda_guias_lecturas").update({ hechos: h, total: t, avance_en: new Date().toISOString() }).eq("id", id).eq("estado", "corriendo");
  return { ok: true };
}

/**
 * Guarda lo que subió la extensión: cada guía con su tienda (el cliente de SISCORE, «KENKU» = Kenku) y su pedido (la «Factura» es el número de Shopify),
 * el grupo de su estado, las visitas sin entregar, cuándo se entregó y el rastreo. Borra el archivo temporal.
 */
export async function procesarLecturaSiscore(
  id: string,
): Promise<{ guias: number; conPedido: number; rastreadas: number; cliente: string; shopify: ResultadoGuiasSolas | null } | { error: string }> {
  const limite = await soloSinLimite();
  if (limite) return { error: limite };
  let u;
  try {
    u = await requireModuloEscritura("tienda-logistica");
  } catch {
    return { error: "Tu rol solo puede ver Logística." };
  }
  if (!UUID.test(String(id))) return { error: "Lectura no válida." };
  const supabase = createServiceClient();
  const ruta = `${CARPETA}/${id}/siscore.json`;
  const fallar = async (msg: string) => {
    await supabase.from("tienda_guias_lecturas").update({ estado: "error", fin: new Date().toISOString(), error: msg.slice(0, 500) }).eq("id", id);
    return { error: msg };
  };
  const { data: archivo, error } = await supabase.storage.from(BUCKET).download(ruta);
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
    const todas = await tiendasDeTodosLosPaises(supabase, u.paisesPermitidos);
    // La del cliente de la sesión de SISCORE y, si no se reconoce, la que se eligió al empezar la lectura.
    const { data: inicio } = await supabase.from("tienda_guias_lecturas").select("tienda_id").eq("id", id).maybeSingle();
    const tienda = tiendaDeClienteSiscore(lectura.cliente, todas.map((x) => x.tienda)) ?? todas.find((x) => x.tienda.id === inicio?.tienda_id)?.tienda ?? null;
    // Sin tienda no se guarda nada: guardar borraría la tienda de las guías y dejaría las nuevas sin su pedido.
    if (!tienda) return fallar(`No se reconoció la tienda de la cuenta «${lectura.cliente}» de SISCORE: no se guardó nada. Avísale a Hernán.`);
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
    await supabase.storage.from(BUCKET).remove([ruta]);
    // Las órdenes despachadas que Servientrega (o Monday) ya dan por entregadas o devueltas pasan a esa fase (12 nov 2026, pedido de Hernán).
    // Con un tope de tiempo (14 nov 2026): con cientos de guías (Oferfy) lo que no alcance lo toma la próxima lectura de Monday o de SISCORE.
    await actualizarEntregas(supabase, "Servientrega (lectura de SISCORE)", Date.now() + 30_000).catch(() => null);
    // La fecha de despacho de los que salieron por Servientrega sin la fecha de Shopify (la emisión de la guía), 14 nov 2026.
    await completarDatosEntrega(supabase, Date.now() + 10_000).catch(() => 0);
    // Las guías nuevas entran solas en Shopify (24 nov 2026, pedido de Hernán): lo que no entra va a Pedidos de tienda › «Guía sin cargar».
    // Con tope de tiempo: lo que no alcance entra en la próxima lectura.
    const persona = { id: u.id, nombre: (u.nombre || u.email || "Alguien").trim() };
    const shopify = tienda
      ? await cargarGuiasSolas(supabase, tienda.id, persona, Date.now() + 60_000).catch((e: unknown) => ({ cargadas: 0, yaTenian: 0, pendientes: 0, quedan: 0, aviso: e instanceof Error ? e.message : "No se pudieron cargar las guías en Shopify." }))
      : null;
    // Las novedades nuevas de Servientrega se avisan al terminar la lectura (1 dic 2026), sin esperar la carga programada.
    await avisarNovedadesServientrega(supabase).catch(() => null);
    revalidatePath(RUTA);
    revalidatePath("/tienda-pedidos");
    return { guias: resumen.guias, conPedido: resumen.conPedido, rastreadas: resumen.rastreadas, cliente: lectura.cliente, shopify };
  } catch (e) {
    return fallar(e instanceof Error ? e.message : "No se pudo guardar la lectura de SISCORE.");
  }
}

/** La lectura falló en la pestaña de SISCORE (sesión vencida, SISCORE no respondió…): queda anotada con el motivo. */
export async function fallarLecturaSiscore(id: string, motivo: string): Promise<{ ok: true }> {
  if (await soloSinLimite()) return { ok: true };
  try {
    await requireModuloEscritura("tienda-logistica");
  } catch {
    return { ok: true };
  }
  if (!UUID.test(String(id))) return { ok: true };
  await createServiceClient()
    .from("tienda_guias_lecturas")
    .update({ estado: "error", fin: new Date().toISOString(), error: String(motivo ?? "").slice(0, 500) || "No se pudo leer SISCORE." })
    .eq("id", id)
    .eq("estado", "corriendo");
  return { ok: true };
}
