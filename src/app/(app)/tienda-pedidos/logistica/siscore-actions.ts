"use server";

import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireAlgunModulo } from "@/lib/auth";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { tiendaDeClienteSiscore } from "@/lib/tienda/siscore";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { puedeVerPaisId, SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { BUCKET_SISCORE as BUCKET, CARPETA_SISCORE as CARPETA, guardarLecturaSiscore, procesarLecturasHuerfanas, tiendasDeTodosLosPaises, type ResumenLecturaSiscore } from "@/lib/tienda/procesar-siscore";
import { diasQueCaben, extensionSinVentanas, VIVA_MS } from "@/lib/tienda/lecturas-siscore";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { avisarNovedadesServientrega } from "@/lib/tienda/novedades-servientrega-datos";

const RUTA = "/tienda-pedidos/logistica";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALTA = "Falta correr en Supabase la migración 0280 (guías de SISCORE).";

// `VIVA_MS` (lecturas-siscore.ts): una lectura en curso que no avanzó en ese tiempo se da por abandonada (se cerró la pestaña o se cortó) y ya no frena otra.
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

/** Quien pide: su id y sus países (`paisesPermitidos` null = todos). */
type Quien = { id: string; paisesPermitidos: string[] | null };

/** Los ids de las tiendas de los países de la persona (null = todas, sin límite de país). */
async function tiendasDeSusPaises(supabase: ReturnType<typeof createServiceClient>, permitidos: string[] | null): Promise<Set<string> | null> {
  if (permitidos === null) return null;
  const { data: paises } = await supabase.from("paises").select("id, codigo");
  const ids = (paises ?? []).filter((p) => puedeVerPais(permitidos, String(p.codigo))).map((p) => p.id as string);
  if (!ids.length) return new Set();
  const { data: tiendas } = await supabase.from("tiendas").select("id").in("pais_id", ids);
  return new Set((tiendas ?? []).map((t) => String(t.id)));
}

/**
 * Las lecturas de SISCORE que siguen avanzando, para mostrar su porcentaje. Las que dejaron de avanzar se cierran. Solo las de tiendas de los países
 * de la persona (o las que ella empezó): alguien limitado a Panamá no ve ni cierra las lecturas de Costa Rica (auditoría de seguridad, 7 dic 2026).
 */
async function lecturasVivas(supabase: ReturnType<typeof createServiceClient>, quien: Quien): Promise<LecturaEnCurso[] | null> {
  const { data, error } = await supabase
    .from("tienda_guias_lecturas")
    .select("id, tienda_id, hechos, total, inicio, avance_en, iniciado_por, iniciado_por_nombre, tiendas(nombre)")
    .eq("estado", "corriendo")
    .gte("inicio", new Date(Date.now() - 6 * 60 * 60_000).toISOString());
  if (error) return null;
  const deSusPaises = await tiendasDeSusPaises(supabase, quien.paisesPermitidos);
  const vivas: LecturaEnCurso[] = [];
  const muertas: string[] = [];
  for (const x of (data ?? []) as Record<string, unknown>[]) {
    if (deSusPaises && x.iniciado_por !== quien.id && !(typeof x.tienda_id === "string" && deSusPaises.has(x.tienda_id))) continue;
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

const MODULOS_SISCORE = ["tienda-logistica", "tienda-pedidos"];

/** Lo que se está leyendo ahora en SISCORE, con su avance (lo pide la pantalla cada pocos segundos). */
export async function lecturasSiscoreEnCurso(): Promise<LecturaEnCurso[]> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, false);
  } catch {
    return [];
  }
  const supabase = createServiceClient();
  const vivas = (await lecturasVivas(supabase, u)) ?? [];
  const visibles: LecturaEnCurso[] = [];
  for (const v of vivas) {
    if (v.tiendaId && !(await sinAccesoATiendas(supabase, [v.tiendaId]))) visibles.push(v);
  }
  return visibles;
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
  versionExtension: string | null = null,
): Promise<{ id: string; tienda: string | null; subida: { siscore: string }; saltar: Record<string, string>; dias: number; limitado: boolean } | { error: string }> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { error: "Tu rol no tiene permiso para actualizar Servientrega." };
  }
  const supabase = createServiceClient();
  const tiendas = (await tiendasDeTodosLosPaises(supabase, u.paisesPermitidos)).map((x) => x.tienda);
  const deSesion = clienteSesion ? tiendaDeClienteSiscore(clienteSesion, tiendas) : null;
  const elegida = tiendaElegida && UUID.test(tiendaElegida) ? (tiendas.find((t) => t.id === tiendaElegida) ?? null) : null;
  if (elegida && clienteSesion && deSesion?.id !== elegida.id)
    return { error: `La sesión abierta en SISCORE es de ${clienteSesion}. Para ${elegida.nombre}, cierra sesión en SISCORE y entra con la cuenta de ${elegida.nombre}.` };
  const tienda = deSesion ?? elegida;
  // De quien la pide: solo lecturas de sus países o las que empezó (auditoría de seguridad, 7 dic 2026).
  if (!tienda) return { error: "Elige una tienda antes de actualizar Servientrega." };
  const sinAcceso = await sinAccesoATiendas(supabase, [tienda.id]);
  if (sinAcceso) return { error: sinAcceso };
  // Lo que una lectura anterior dejó sin guardar (la pestaña se tapó o se cerró) se guarda por detrás: no hay que volver a leer todo para tenerlo.
  after(() => procesarLecturasHuerfanas(createServiceClient(), Date.now() + 40_000).then(() => undefined).catch(() => undefined));
  const vivas = await lecturasVivas(supabase, u);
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
  const [saltar, diasDeseados] = tienda ? await Promise.all([guiasCerradas(supabase, tienda.id), diasALeer(supabase, tienda.id)]) : [{}, DIAS_BASE];
  // SISCORE corta el informe en 3000 guías, las más antiguas primero (31 dic 2026): una extensión anterior a la que lo pide por ventanas solo lee los días que caben en
  // un informe según lo que saca la tienda; si no, se perdían las guías más nuevas (justo las que están en ruta).
  let dias = diasDeseados;
  if (tienda && extensionSinVentanas(versionExtension)) dias = Math.min(diasDeseados, diasQueCaben(await guiasPorDia(supabase, tienda.id)));
  return { id, tienda: tienda?.nombre ?? null, subida: { siscore: s.signedUrl }, saltar, dias, limitado: dias < diasDeseados };
}

/** Los días que lee siempre el informe de SISCORE, y lo más que lee la extensión. */
const DIAS_BASE = 75;
const DIAS_TOPE = 120;

/**
 * Cuántos días atrás leer (28 dic 2026, pedido de Jhokser: que ninguna guía quede sin actualizar): lo de siempre y, si la tienda tiene una guía todavía en ruta o con
 * novedad emitida hace más, hasta ella (con 5 días de margen), con el tope de la extensión. Sin eso, una guía vieja sin cerrar no volvía a leerse nunca.
 */
async function diasALeer(supabase: ReturnType<typeof createServiceClient>, tiendaId: string): Promise<number> {
  const { data } = await supabase
    .from("tienda_guias")
    .select("fecha_emision")
    .eq("tienda_id", tiendaId)
    .not("estado_grupo", "in", "(entregado,devuelto)")
    .not("fecha_emision", "is", null)
    .order("fecha_emision", { ascending: true })
    .limit(1);
  const mas = data?.[0]?.fecha_emision as string | undefined;
  if (!mas) return DIAS_BASE;
  const edad = Math.ceil((Date.now() - Date.parse(mas)) / 86_400_000) + 5;
  return Math.max(DIAS_BASE, Math.min(DIAS_TOPE, edad));
}

/** Cuántas guías saca la tienda por día (las emitidas en los últimos 30 días ÷ 30): con eso se sabe cuántos días caben en un informe de SISCORE. */
async function guiasPorDia(supabase: ReturnType<typeof createServiceClient>, tiendaId: string): Promise<number> {
  const desde = new Date(Date.now() - 30 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const { count } = await supabase.from("tienda_guias").select("guia", { count: "exact", head: true }).eq("tienda_id", tiendaId).gte("fecha_emision", desde);
  return (count ?? 0) / 30;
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
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { ok: true };
  }
  if (!UUID.test(String(id))) return { ok: true };
  const h = Math.max(0, Math.floor(Number(hechos) || 0));
  const t = Math.max(h, Math.floor(Number(total) || 0));
  // Solo la lectura que esta persona empezó (la pantalla que lee manda su propio avance): nadie mantiene viva ni toca la de otro país
  // (auditoría de seguridad, 7 dic 2026).
  await createServiceClient().from("tienda_guias_lecturas").update({ hechos: h, total: t, avance_en: new Date().toISOString() }).eq("id", id).eq("estado", "corriendo").eq("iniciado_por", u.id);
  return { ok: true };
}

/**
 * Guarda lo que subió la extensión: cada guía con su tienda (el cliente de SISCORE, «KENKU» = Kenku) y su pedido (la «Factura» es el número de Shopify),
 * el grupo de su estado, las visitas sin entregar, cuándo se entregó y el rastreo. Borra el archivo temporal.
 */
export async function procesarLecturaSiscore(
  id: string,
): Promise<ResumenLecturaSiscore | { error: string }> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { error: "Tu rol no tiene permiso para actualizar Servientrega." };
  }
  if (!UUID.test(String(id))) return { error: "Lectura no válida." };
  const supabase = createServiceClient();
  // La lectura tiene que existir, seguir en curso y haberla empezado esta persona. Si se empezó para una tienda, tiene que ser de sus países y se guarda
  // solo para esa tienda (`tiendaEsperada`). Antes se guardaba cualquier id con la tienda que dijera el archivo (auditoría de seguridad, 7 dic 2026).
  // Una lectura sin tienda (desde «Datos» o con «todas» en Logística) sigue tomando la tienda del cliente del archivo, solo entre las tiendas de los
  // países de la persona (`tiendasDeTodosLosPaises` en `guardarLecturaSiscore`).
  const { data: l } = await supabase.from("tienda_guias_lecturas").select("id, tienda_id, estado, iniciado_por, resumen, cliente, tiendas(pais_id)").eq("id", id).maybeSingle();
  if (!l || l.iniciado_por !== u.id) return { error: "Esta lectura ya no está en curso." };
  let tiendaEsperada: string | null = null;
  if (l.tienda_id) {
    const deLaTienda = (Array.isArray(l.tiendas) ? l.tiendas[0] : l.tiendas) as { pais_id?: string } | null;
    if (!deLaTienda || !(await puedeVerPaisId(supabase, u.paisesPermitidos, deLaTienda.pais_id ?? null))) return { error: SIN_ACCESO_PAIS };
    tiendaEsperada = l.tienda_id as string;
  }
  // Ya la guardó otra pantalla o la recuperación automática (31 dic 2026): se muestra lo que dejó, sin volver a guardarla.
  const hecho = l.resumen as { guias?: number; conPedido?: number; rastreadas?: number; rechazadas?: number; cliente?: string } | null;
  if (l.estado === "listo" && hecho && l.tienda_id) return { tiendaId: l.tienda_id as string, guias: Number(hecho.guias ?? 0), conPedido: Number(hecho.conPedido ?? 0), rastreadas: Number(hecho.rastreadas ?? 0), rechazadas: Number(hecho.rechazadas ?? 0), cliente: String(hecho.cliente ?? l.cliente ?? ""), shopify: null };
  // Una lectura que se dio por abandonada mientras la pestaña estaba tapada (31 dic 2026) todavía se puede guardar si su archivo llegó: se reclama primero.
  if (l.estado === "error") {
    const { data: mia } = await supabase.from("tienda_guias_lecturas").update({ estado: "corriendo", avance_en: new Date().toISOString(), error: null }).eq("id", id).eq("estado", "error").select("id");
    if (!mia?.length) return { error: "Esta lectura ya no está en curso." };
  } else if (l.estado !== "corriendo") return { error: "Esta lectura ya no está en curso." };
  // Solo guarda las guías y las une a su pedido: poner los pedidos al día y cargar las guías en Shopify son pasos aparte, con su avance en pantalla.
  const r = await guardarLecturaSiscore(supabase, id, { id: u.id, nombre: (u.nombre || u.email || "Alguien").trim() }, u.paisesPermitidos, { tiendaEsperada, soloGuardar: true });
  if ("error" in r) return r;
  revalidatePath(RUTA);
  revalidatePath("/tienda-pedidos");
  return r;
}

/**
 * Los pedidos que Servientrega o Monday ya cerraron pasan a entregados o devueltos (31 dic 2026, pedido de Jhokser). Se llama de a tandas con el avance en pantalla
 * hasta que `pendientes` llegue a 0: una sola pasada de 30 s dejaba cientos para «la próxima lectura» y los pedidos seguían «en camino» aunque ya estaban entregados.
 * `primera`: la primera tanda también completa las fechas de despacho y avisa las novedades nuevas.
 */
export async function ponerAlDiaLogistica(primera: boolean): Promise<{ entregadas: number; devueltas: number; pendientes: number } | { error: string }> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { error: "Tu rol no tiene permiso para actualizar Servientrega." };
  }
  const supabase = createServiceClient();
  try {
    const r = await actualizarEntregas(supabase, `${(u.nombre || u.email || "Alguien").trim()} (lectura de SISCORE)`, Date.now() + 45_000);
    if (primera) {
      await completarDatosEntrega(supabase, Date.now() + 8_000).catch(() => 0);
      await avisarNovedadesServientrega(supabase).catch(() => null);
    }
    if (!r.pendientes) {
      revalidatePath(RUTA);
      revalidatePath("/tienda-pedidos");
    }
    return { entregadas: r.entregadas, devueltas: r.devueltas, pendientes: r.pendientes };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron poner los pedidos al día." };
  }
}

/** Las guías nuevas de la tienda entran en Shopify (con aviso al cliente), de a tandas: `quedan` dice cuántas faltan (31 dic 2026). */
export async function cargarGuiasNuevasSiscore(tiendaId: string): Promise<ResultadoGuiasSolas | { error: string }> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { error: "Tu rol no tiene permiso para actualizar Servientrega." };
  }
  if (!UUID.test(String(tiendaId))) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const sinAcceso = await sinAccesoATiendas(supabase, [tiendaId]);
  if (sinAcceso) return { error: sinAcceso };
  const { data: t } = await supabase.from("tiendas").select("pais_id").eq("id", tiendaId).maybeSingle();
  if (!t || !(await puedeVerPaisId(supabase, u.paisesPermitidos, (t.pais_id as string | null) ?? null))) return { error: SIN_ACCESO_PAIS };
  try {
    return await cargarGuiasSolas(supabase, tiendaId, { id: u.id, nombre: (u.nombre || u.email || "Alguien").trim() }, Date.now() + 50_000);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron cargar las guías en Shopify." };
  }
}

/** La lectura falló en la pestaña de SISCORE (sesión vencida, SISCORE no respondió…): queda anotada con el motivo. */
export async function fallarLecturaSiscore(id: string, motivo: string): Promise<{ ok: true }> {
  let u;
  try {
    u = await requireAlgunModulo(MODULOS_SISCORE, true);
  } catch {
    return { ok: true };
  }
  if (!UUID.test(String(id))) return { ok: true };
  // Solo la lectura que esta persona empezó, como en «Actualizar este pedido» (auditoría de seguridad, 7 dic 2026).
  await createServiceClient()
    .from("tienda_guias_lecturas")
    .update({ estado: "error", fin: new Date().toISOString(), error: String(motivo ?? "").slice(0, 500) || "No se pudo leer SISCORE." })
    .eq("id", id)
    .eq("estado", "corriendo")
    .eq("iniciado_por", u.id);
  return { ok: true };
}
