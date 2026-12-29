"use server";

// «Actualizar Dropi» (migración 0154): el panel pide las direcciones de subida, la extensión lee Dropi desde su pestaña y sube los
// archivos, y el panel pide procesar cada parte aquí, una por una (cada llamada tiene los 5 minutos de la página). Por ahora solo
// para quien edita Gestión de IDs Dropi (desde el 11 dic 2026; antes solo Hernán), en sus países. Panamá y, desde el 28 oct 2026, Costa Rica: cada parte sabe de qué país es.

import { montoDePais } from "@/lib/moneda/simbolo";
import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { guardarCompetencia, type LecturaCompetencia } from "@/lib/competencia/guardar-dropi";
import { huellasCatalogo } from "@/lib/competencia/huellas-catalogo";
import { ingerirCartera, type FilaCartera } from "@/lib/dropi-actualizar/ingerir-cartera";
import { ingerirPedidos, textoCrm, type PedidoDropi } from "@/lib/dropi-actualizar/ingerir-pedidos";
import { ingerirRetiros, type FilaRetiro } from "@/lib/dropi-actualizar/ingerir-retiros";
import { ingerirVentas, type MovimientosDropi, type ResumenDropi } from "@/lib/dropi-actualizar/ingerir-ventas";
import { AUTO_DROPI, LECTORES, PARTES, archivoSubido, esParte, lectoresDe, parte as parteDe, puedeActualizarDropi, paisesDropiDe, tocaAutomatica, type ClaveLector, type ClaveParte } from "@/lib/dropi-actualizar/partes";
import { cargarViejasSinTerminar, type OrdenVieja } from "@/lib/dropi-actualizar/viejas";
import { cargarOrdenesSinDetalle, ingerirDetalles, type DetalleOrden } from "@/lib/dropi-actualizar/detalle-ordenes";
import { guardarProductosDroplatam, guardarVentasDroplatam } from "@/lib/droplatam/guardar";
import type { LecturaProductosDroplatam } from "@/lib/droplatam/lectura";
import { guardarPedidosDunamixfy, guardarProductosDunamixfy } from "@/lib/dunamixfy/guardar";
import type { LecturaPedidosDunamixfy, LecturaProductosDunamixfy } from "@/lib/dunamixfy/lectura";
import { textoLecturaEffi } from "@/lib/effi/resumen";
import { sincronizarEffi } from "@/lib/effi/sincronizar";
import { guardarVentasDrop, type LecturaVentasDrop } from "@/lib/publicaciones-drop/ventas";
import { createServiceClient } from "@/lib/supabase/server";
import { guardarDrop, type LecturaDrop } from "../../../../../scripts/drop-guardar";
import { guardarNuestrosProductos, type LecturaNuestros } from "../../../../../scripts/publicaciones-sincronizar-dropi";

const BUCKET = "wms-compras";
const CARPETA = "tmp-dropi-panel";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Fotos que el stock copia por vez (las demás, en la siguiente): así el procesamiento cabe en el tiempo de la página.
const FOTOS_POR_VEZ = 40;

async function usuarioPermitido() {
  const usuario = await requireModuloEscritura("publicaciones-dropi");
  if (!puedeActualizarDropi(usuario)) throw new Error("Para actualizar Dropi hace falta editar Gestión de IDs Dropi.");
  return usuario;
}

/**
 * Las órdenes de Dropi de un país con más de 30 días que el sistema todavía tiene sin terminar (extensión 0.13.0): el panel se las pasa al lector para que las vuelva a leer.
 * Con un error no se pasa ninguna: la lectura sigue como siempre.
 */
export async function ordenesViejasSinTerminar(pais: string): Promise<{ viejas: OrdenVieja[] }> {
  const usuario = await usuarioPermitido();
  const codigo = String(pais ?? "").toLowerCase();
  if (!["pa", "cr", "mx"].includes(codigo) || !paisesDropiDe(usuario.paisesPermitidos).includes(codigo as ReturnType<typeof paisesDropiDe>[number])) return { viejas: [] };
  return { viejas: await cargarViejasSinTerminar(createServiceClient(), codigo) };
}

/**
 * Las órdenes de Dropi de Panamá que todavía no se han leído al detalle (21 dic 2026, extensión 0.15.0): el listado no trae la cantidad de cada producto ni lo que Dropi
 * le paga al proveedor; el detalle de cada orden sí. El lector las pide una por una. Con un error no se pasa ninguna: la lectura sigue como siempre.
 */
export async function ordenesSinDetalle(pais: string): Promise<{ detalles: number[] }> {
  const usuario = await usuarioPermitido();
  const codigo = String(pais ?? "").toLowerCase();
  if (!["pa", "cr", "mx"].includes(codigo) || !paisesDropiDe(usuario.paisesPermitidos).includes(codigo as ReturnType<typeof paisesDropiDe>[number])) return { detalles: [] };
  return { detalles: await cargarOrdenesSinDetalle(createServiceClient(), codigo) };
}

const falta = (m: string) => /does not exist|schema cache/i.test(m);

/**
 * Empieza una actualización: la deja anotada y devuelve las direcciones de subida de cada lector (valen 2 horas). `automatica` (16 dic 2026): la abrió la
 * extensión sola (`?auto=pa`); solo Panamá, y si no toca (fuera de horario o hubo una de Panamá hace menos de 3 horas) no empieza y dice cuándo es la próxima.
 */
export async function empezarActualizacion(
  partes: unknown,
  automatica = false,
): Promise<{ error?: string; id?: string; subidas?: Partial<Record<ClaveLector, Record<string, string>>>; omitida?: boolean; proxima?: string }> {
  const usuario = await usuarioPermitido();
  const pedidas = (Array.isArray(partes) ? partes : []).filter(esParte);
  if (!pedidas.length) return { error: "Elige al menos una parte." };
  if (automatica === true) {
    if (pedidas.some((p) => parteDe(p).pais !== AUTO_DROPI.pais)) return { error: "La actualización automática es solo de Dropi Panamá." };
    const delPais = PARTES.filter((p) => p.pais === AUTO_DROPI.pais).map((p) => p.clave);
    const { data: ultimas } = await createServiceClient()
      .from("dropi_actualizaciones")
      .select("inicio, pedidas")
      .order("inicio", { ascending: false })
      .limit(20);
    const ultima = (ultimas ?? []).find((c) => ((c.pedidas as string[]) ?? []).some((p) => delPais.includes(p as ClaveParte)));
    const t = tocaAutomatica(Date.now(), (ultima?.inicio as string | undefined) ?? null);
    if (!t.toca) return { omitida: true, proxima: t.proxima };
  }
  // Cada país se actualiza por separado (28 oct 2026, Hernán: juntos es mucha carga y tarda mucho más).
  if (new Set(pedidas.map((p) => parteDe(p).pais)).size > 1) return { error: "Cada país se actualiza por separado: elige las partes de un solo país." };
  // Solo las cuentas de sus países (11 dic 2026: ya no es solo Hernán).
  const permitidos = paisesDropiDe(usuario.paisesPermitidos);
  if (pedidas.some((p) => !permitidos.includes(parteDe(p).pais))) return { error: "No tienes acceso a ese país." };
  const supabase = createServiceClient();
  // Una sola a la vez (26 oct 2026: un doble clic arrancó dos y el CRM no alcanzó). Una que quedó «corriendo» hace más de 40
  // minutos (se cerró la pestaña a medias) ya no bloquea.
  const { data: enCurso } = await supabase
    .from("dropi_actualizaciones")
    .select("inicio")
    .eq("estado", "corriendo")
    .gte("inicio", new Date(Date.now() - 40 * 60000).toISOString())
    .limit(1)
    .maybeSingle();
  if (enCurso && automatica === true) return { omitida: true, proxima: new Date(Date.now() + 30 * 60_000).toISOString() };
  if (enCurso)
    return { error: `Ya hay una actualización en curso (empezó a las ${new Date(enCurso.inicio as string).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" })}). Espera a que termine.` };
  const { data, error } = await supabase
    .from("dropi_actualizaciones")
    .insert({ iniciado_por: usuario.id, iniciado_por_nombre: usuario.nombre || usuario.email, origen: automatica === true ? "automatica" : "manual", pedidas })
    .select("id")
    .single();
  if (error || !data) return { error: error && falta(error.message) ? "Falta correr en Supabase la migración 0154." : "No se pudo empezar la actualización." };
  const id = data.id as string;
  const subidas: Partial<Record<ClaveLector, Record<string, string>>> = {};
  for (const lector of lectoresDe(pedidas)) {
    const urls = await firmarSubidas(supabase, id, lector);
    if (typeof urls === "string") return { error: urls };
    subidas[lector] = urls;
  }
  return { id, subidas };
}

/** Las direcciones de subida de un lector (o el error como texto). */
async function firmarSubidas(supabase: ReturnType<typeof createServiceClient>, id: string, lector: ClaveLector): Promise<Record<string, string> | string> {
  const urls: Record<string, string> = {};
  for (const archivo of LECTORES[lector].archivos) {
    const { data: s, error: e } = await supabase.storage.from(BUCKET).createSignedUploadUrl(`${CARPETA}/${id}/${archivoSubido(lector, archivo)}.json`, { upsert: true });
    if (e || !s) return `No se pudo preparar la subida (${e?.message ?? "sin detalle"}).`;
    urls[archivo] = s.signedUrl;
  }
  return urls;
}

type Usuario = Awaited<ReturnType<typeof usuarioPermitido>>;

/**
 * La actualización, solo si todas sus partes son de países de la persona; si no, null (como si no existiera). 19 dic 2026: antes solo
 * `empezarActualizacion` miraba el país, y quien conociera el id de una actualización de otro país podía procesarla o cerrarla.
 */
async function actualizacionDeSusPaises(supabase: ReturnType<typeof createServiceClient>, id: string, usuario: Usuario) {
  if (!UUID.test(id)) return null;
  const { data } = await supabase.from("dropi_actualizaciones").select("estado, pedidas, partes").eq("id", id).maybeSingle();
  if (!data) return null;
  const pedidas = ((data.pedidas as string[] | null) ?? []).filter(esParte);
  const permitidos = paisesDropiDe(usuario.paisesPermitidos);
  if (pedidas.some((p) => !permitidos.includes(parteDe(p).pais))) return null;
  return { estado: data.estado as string, pedidas, partes: (data.partes ?? {}) as Record<string, { estado?: string }> };
}

/** Una actualización de sus países que sigue en curso (para retomarla) o null. */
async function enCurso(supabase: ReturnType<typeof createServiceClient>, id: string, usuario: Usuario) {
  const a = await actualizacionDeSusPaises(supabase, id, usuario);
  return a && a.estado === "corriendo" ? { pedidas: a.pedidas } : null;
}

/**
 * Para retomar una actualización que quedó a medias (27 oct 2026: se recargó la página o la extensión y se perdió el avance):
 * qué archivos ya subió la extensión.
 */
export async function archivosSubidos(id: string): Promise<{ error?: string; archivos?: string[] }> {
  const usuario = await usuarioPermitido();
  const supabase = createServiceClient();
  if (!(await enCurso(supabase, id, usuario))) return { error: "Esa actualización ya terminó." };
  const { data } = await supabase.storage.from(BUCKET).list(`${CARPETA}/${id}`, { limit: 100 });
  return { archivos: (data ?? []).map((a) => a.name.replace(/\.json$/, "")) };
}

/** Direcciones de subida nuevas para volver a leer un lector de una actualización que sigue en curso (las primeras se perdieron al recargar). */
export async function subidasDeLector(id: string, lector: string): Promise<{ error?: string; subida?: Record<string, string> }> {
  const usuario = await usuarioPermitido();
  const supabase = createServiceClient();
  const c = await enCurso(supabase, id, usuario);
  if (!c) return { error: "Esa actualización ya terminó." };
  if (!Object.hasOwn(LECTORES, lector) || !lectoresDe(c.pedidas).includes(lector as ClaveLector)) return { error: "Pedido no válido." };
  const urls = await firmarSubidas(supabase, id, lector as ClaveLector);
  return typeof urls === "string" ? { error: urls } : { subida: urls };
}

async function bajar<T>(supabase: ReturnType<typeof createServiceClient>, id: string, archivo: string): Promise<T> {
  const { data, error } = await supabase.storage.from(BUCKET).download(`${CARPETA}/${id}/${archivo}.json`);
  if (error || !data) throw new Error(`No llegó la lectura «${archivo}» de Dropi.`);
  return JSON.parse(Buffer.from(await data.arrayBuffer()).toString("utf8")) as T;
}

async function guardarParte(supabase: ReturnType<typeof createServiceClient>, id: string, parte: ClaveParte, valor: Record<string, unknown>) {
  const { data } = await supabase.from("dropi_actualizaciones").select("partes").eq("id", id).single();
  const partes = { ...((data?.partes as Record<string, unknown> | null) ?? {}), [parte]: { ...valor, fin: new Date().toISOString() } };
  await supabase.from("dropi_actualizaciones").update({ partes }).eq("id", id);
}

const n = (x: number) => x.toLocaleString("es-PA");

/** Procesa una parte con lo que subió la extensión. Devuelve el resumen para el panel (y lo deja anotado). */
export async function procesarParte(id: string, parte: string): Promise<{ error?: string; resumen?: string; avisos?: string[] }> {
  const usuario = await usuarioPermitido();
  if (!UUID.test(id) || !esParte(parte)) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const fila = await actualizacionDeSusPaises(supabase, id, usuario);
  if (!fila || fila.estado !== "corriendo" || !fila.pedidas.includes(parte)) return { error: "Esa actualización ya terminó." };
  const avisos: string[] = [];
  const log = (t: string) => avisos.push(t);
  // De qué país es la parte y con qué nombre subió la extensión cada archivo («pedidos» de Panamá, «pedidoscr» de Costa Rica).
  const p = parteDe(parte);
  const codigo = p.pais.toUpperCase();
  const archivo = (a: string) => archivoSubido(p.lector, a);
  try {
    let resumen = "";
    let datos: Record<string, unknown> = {};
    if (p.tipo === "pedidos") {
      const l = await bajar<{ desde: string; hasta: string; pedidos: PedidoDropi[]; detalles?: DetalleOrden[] }>(supabase, id, archivo("pedidos"));
      const r = await ingerirPedidos(supabase, codigo, l.pedidos, log);
      // El detalle de cada orden (0.15.0), después de los pedidos: marca las cantidades como leídas para que la lectura diaria no las pise.
      const det = Array.isArray(l.detalles) && l.detalles.length ? await ingerirDetalles(supabase, codigo, l.detalles, log) : null;
      resumen = `${n(r.leidos)} pedidos del ${l.desde} al ${l.hasta}${textoCrm(r.crm)}${det ? ` · ${n(det.montos)} órdenes con su cantidad y pago esperado` : ""}`;
      datos = r;
    } else if (p.tipo === "cartera") {
      const r = await ingerirCartera(supabase, codigo, await bajar<FilaCartera[]>(supabase, id, archivo("cartera")));
      resumen = `${n(r.movimientos)} movimientos`;
      datos = r;
    } else if (p.tipo === "retiros") {
      const r = await ingerirRetiros(supabase, codigo, await bajar<FilaRetiro[]>(supabase, id, archivo("retiros")), log);
      resumen = [`${n(r.vinculadosAhora)} vinculados ahora`, r.sinVincular ? `${n(r.sinVincular)} sin vincular` : "", r.saldo !== null ? `saldo ${montoDePais(r.saldo, codigo)}` : ""].filter(Boolean).join(" · ");
      datos = r;
    } else if (p.tipo === "stock") {
      const r = (await guardarNuestrosProductos(supabase, await bajar<LecturaNuestros>(supabase, id, archivo("stock")), true, FOTOS_POR_VEZ)) as unknown as Record<string, unknown>;
      const creadas = Array.isArray(r.creadasPrimeraCarga) ? r.creadasPrimeraCarga.length : 0;
      resumen = `${n(Number(r.productos ?? 0))} productos (${n(Number(r.activos ?? 0))} activos)${creadas ? ` · ${n(creadas)} publicaciones creadas (primera carga)` : ""}`;
      datos = { productos: r.productos, activos: r.activos, archivados: r.archivados };
      // La sesión de proveedor del país funcionó: lo mismo que marca la tarea diaria.
      await supabase.from("dropi_sesiones").upsert({ pais_codigo: codigo, tipo: "proveedor", renovada_en: new Date().toISOString(), ok: true, mensaje: "Actualizar Dropi" });
    } else if (p.tipo === "drop_productos") {
      // Costa Rica › Drop (7 nov 2026): «Mis productos» de la cuenta de proveedor, como la lectura que antes se hacía a mano.
      const r = await guardarDrop(supabase, await bajar<LecturaDrop>(supabase, id, archivo("drop")));
      resumen = `${n(r.productos)} productos${r.nuevos ? ` · ${n(r.nuevos)} nuevos` : ""}${r.yaNoEstan ? ` · ${n(r.yaNoEstan)} ya no están` : ""}`;
      datos = { productos: r.productos, nuevos: r.nuevos, yaNoEstan: r.yaNoEstan };
    } else if (p.tipo === "drop_ventas") {
      const r = await guardarVentasDrop(supabase, await bajar<LecturaVentasDrop>(supabase, id, archivo("dropventas")), log);
      resumen = `${n(r.pedidos)} pedidos del ${r.desde} al ${r.hasta} · ${n(r.filas)} filas por producto y día${r.sinProducto ? ` · ${n(r.sinProducto)} sin producto reconocido` : ""}`;
      datos = r as unknown as Record<string, unknown>;
    } else if (p.tipo === "dunamixfy_productos") {
      // Costa Rica › Dunamixfy (9 nov 2026): los productos de la cuenta de proveedor, con su stock y precio.
      const r = await guardarProductosDunamixfy(supabase, await bajar<LecturaProductosDunamixfy>(supabase, id, archivo("dunamixfy")));
      resumen = `${n(r.productos)} productos${r.nuevos ? ` · ${n(r.nuevos)} nuevos` : ""}${r.yaNoEstan ? ` · ${n(r.yaNoEstan)} ya no están` : ""}${r.productos - r.vinculados ? ` · ${n(r.productos - r.vinculados)} sin vincular` : ""}`;
      datos = r as unknown as Record<string, unknown>;
    } else if (p.tipo === "dunamixfy_ventas") {
      const r = await guardarPedidosDunamixfy(supabase, await bajar<LecturaPedidosDunamixfy>(supabase, id, archivo("dunamixfyventas")), log);
      resumen = `${n(r.pedidos)} pedidos del ${r.desde} al ${r.hasta} · ${n(r.vendedores)} dropshippers${r.sinProducto ? ` · ${n(r.sinProducto)} productos sin vincular` : ""}`;
      datos = r as unknown as Record<string, unknown>;
    } else if (p.tipo === "competencia") {
      // Todo el catálogo de Dropi del país (1 dic 2026): precio, stock, nuevos y desaparecidos, emparejado con lo nuestro y con sus alertas. Las huellas de
      // las fotos nuevas, hasta 90 s (lo que no alcance, en la próxima lectura).
      const lectura = await bajar<LecturaCompetencia>(supabase, id, archivo("competencia"));
      const r = await guardarCompetencia(supabase, { ...lectura, pais: p.pais }, huellasCatalogo(supabase, Date.now() + 90_000));
      // Con la misma lectura se ponen al día los proveedores referentes de Scraping (29 dic 2026).
      const { actualizados, fallidos } = r.referentes;
      resumen = `${n(r.productos)} productos de ${n(r.proveedores)} proveedores · ${n(r.cambios)} cambios · ${n(r.alertas)} alertas${actualizados ? ` · ${n(actualizados)} proveedores referentes al día` : ""}${fallidos.length ? ` · sin actualizar en Proveedores referentes: ${fallidos.map((f) => f.nombre).join(", ")}` : ""}`;
      datos = { productos: r.productos, proveedores: r.proveedores, nuevos: r.nuevos, desaparecidos: r.desaparecidos, alertas: r.alertas, referentes: actualizados };
    } else if (p.tipo === "droplatam_competencia") {
      // México › Droplatam (27 dic 2026): todo su catálogo, aparte del de Dropi México (tablas propias, migración 1234), para Análisis de competencia y «Se vende en».
      const lectura = await bajar<LecturaCompetencia>(supabase, id, archivo("competencia"));
      const r = await guardarCompetencia(supabase, { ...lectura, pais: p.pais }, huellasCatalogo(supabase, Date.now() + 90_000), "droplatam");
      resumen = `${n(r.productos)} productos de ${n(r.proveedores)} proveedores · ${n(r.cambios)} cambios · ${n(r.alertas)} alertas`;
      datos = { productos: r.productos, proveedores: r.proveedores, nuevos: r.nuevos, desaparecidos: r.desaparecidos, alertas: r.alertas };
    } else if (p.tipo === "droplatam_productos") {
      // México › Droplatam (4 dic 2026): los productos de la cuenta de proveedor de Droplatam (la lista de Dropi), con su stock y sus privatizaciones.
      const r = await guardarProductosDroplatam(supabase, await bajar<LecturaProductosDroplatam>(supabase, id, archivo("stock")));
      resumen = `${n(r.productos)} productos (${n(r.activos)} activos)${r.nuevos ? ` · ${n(r.nuevos)} nuevos` : ""}${r.yaNoEstan ? ` · ${n(r.yaNoEstan)} ya no están` : ""}${r.privatizados ? ` · ${n(r.privatizados)} privatizados` : ""}${r.productos - r.vinculados ? ` · ${n(r.productos - r.vinculados)} sin vincular` : ""}`;
      datos = r as unknown as Record<string, unknown>;
    } else if (p.tipo === "droplatam_pedidos") {
      const l = await bajar<{ desde: string; hasta: string; pedidos: PedidoDropi[] }>(supabase, id, archivo("pedidos"));
      const r = await ingerirPedidos(supabase, codigo, l.pedidos, log, "Droplatam");
      resumen = `${n(r.leidos)} pedidos del ${l.desde} al ${l.hasta}${textoCrm(r.crm)}`;
      datos = r;
    } else if (p.tipo === "droplatam_cartera") {
      const r = await ingerirCartera(supabase, codigo, await bajar<FilaCartera[]>(supabase, id, archivo("cartera")), "Droplatam");
      resumen = `${n(r.movimientos)} movimientos`;
      datos = r;
    } else if (p.tipo === "droplatam_retiros") {
      const r = await ingerirRetiros(supabase, codigo, await bajar<FilaRetiro[]>(supabase, id, archivo("retiros")), log, "Droplatam");
      resumen = [`${n(r.vinculadosAhora)} vinculados ahora`, r.sinVincular ? `${n(r.sinVincular)} sin vincular` : "", r.saldo !== null ? `saldo ${montoDePais(r.saldo, codigo)}` : ""].filter(Boolean).join(" · ");
      datos = r;
    } else if (p.tipo === "droplatam_ventas") {
      const r = await guardarVentasDroplatam(supabase, await bajar<MovimientosDropi>(supabase, id, archivo("movimientos")), await bajar<ResumenDropi>(supabase, id, archivo("resumen")), log);
      resumen = `corte ${r.corte} · ${n(r.productos)} productos con ventas · ${n(r.vendedores)} dropshippers · ${n(r.movimientos)} movimientos`;
      datos = r as unknown as Record<string, unknown>;
    } else if (p.tipo === "effi") {
      // Effi va por su API desde el servidor: artículos (stock), nuestros precios del análisis de competencia y las ventas del cuadro.
      const r = await sincronizarEffi(supabase);
      const t = textoLecturaEffi(r);
      if (t.error) log(t.texto);
      resumen = t.texto.replace(/^Effi leído: /, "");
      datos = { articulos: r.articulos, nuevos: r.nuevos, yaNoEstan: r.yaNoEstan };
    } else {
      const r = await ingerirVentas(supabase, await bajar<MovimientosDropi>(supabase, id, archivo("movimientos")), await bajar<ResumenDropi>(supabase, id, archivo("resumen")), log, codigo);
      resumen = `corte ${r.corte} · ${n(r.productos)} productos · ${n(r.movimientos)} movimientos`;
      datos = r;
    }
    await guardarParte(supabase, id, parte, { estado: "listo", resumen, avisos: avisos.slice(0, 20), datos });
    return { resumen, avisos };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await guardarParte(supabase, id, parte, { estado: "error", error: error.slice(0, 300), avisos: avisos.slice(0, 20) });
    return { error };
  }
}

/** Anota que las partes de un lector no se pudieron leer en Dropi (la sesión venció, Dropi respondió con error…). */
export async function marcarPartesConError(id: string, partes: unknown, error: string): Promise<void> {
  const usuario = await usuarioPermitido();
  const supabase = createServiceClient();
  if (!(await actualizacionDeSusPaises(supabase, id, usuario))) return;
  for (const p of (Array.isArray(partes) ? partes : []).filter(esParte)) await guardarParte(supabase, id, p, { estado: "error", error: String(error).slice(0, 300) });
}

/** Cierra la actualización (lista, con fallos o detenida), borra los archivos temporales y refresca las pantallas. */
export async function terminarActualizacion(id: string, detenida = false): Promise<{ estado?: string }> {
  const usuario = await usuarioPermitido();
  const supabase = createServiceClient();
  const data = await actualizacionDeSusPaises(supabase, id, usuario);
  if (!data) return {};
  const partes = data.partes;
  const todas = data.pedidas.every((p) => partes[p]?.estado === "listo");
  const estado = detenida ? "detenido" : todas ? "listo" : "con_fallos";
  await supabase.from("dropi_actualizaciones").update({ estado, fin: new Date().toISOString() }).eq("id", id);
  const { data: archivos } = await supabase.storage.from(BUCKET).list(`${CARPETA}/${id}`, { limit: 100 });
  if (archivos?.length) await supabase.storage.from(BUCKET).remove(archivos.map((a) => `${CARPETA}/${id}/${a.name}`));
  for (const p of PARTES) revalidatePath(p.ruta);
  revalidatePath("/publicaciones-dropi/actualizar");
  return { estado };
}
