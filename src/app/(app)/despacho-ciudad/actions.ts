"use server";

import { devolverSalida } from "@/lib/wms/salidas-venta-servidor";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { SIN_ACCESO_TIENDA } from "@/lib/finanzas/acceso-tienda";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getUsuarioActual, requireAlgunModulo, requireModulo, requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { actualizarMondayAhora } from "@/lib/monday/actualizar-ahora";
import { elegibles, esColumnaEtiqueta, ETIQUETAS, etiquetasDe, GRUPOS_DEVOLUCION, grupoPorAsesores, type Columna } from "@/lib/despacho/etiquetas";
import { enlazarOrden, esDesintegrado, grupoDeEstado, leerReglasEstado, unidadDeTexto, variantesPedido, type OrdenCandidata } from "@/lib/monday/columnas";
import { sincronizarCambioEnMonday } from "@/lib/monday/escribir";
import { archivosVisibles, copiarPendientes, type ArchivoVisible } from "@/lib/monday/comprobantes";
import { hechoDesdeDespacho } from "@/lib/postventa/servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { actualizarEntregas } from "@/lib/tienda/actualizar-entregas";
import { unidadDeTienda } from "@/lib/ventas/matriz";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { hoyPanama } from "@/lib/af4/fecha";
import { nombreEstado } from "@/lib/despacho/etiquetas";
import { leerCambioEstado } from "@/lib/despacho/fichas-despacho";
import { tipoReparto } from "@/lib/despacho/panel-repartidor";

type Resultado = { error?: string };
type Supabase = ReturnType<typeof createServiceClient>;

const BUCKET = "despacho-comprobantes";
const RUTAS = ["/despacho-ciudad", "/despacho-ciudad/devoluciones"];
const esItem = (v: unknown): v is string => typeof v === "string" && /^([0-9]{1,20}|S[0-9a-f]{32})$/.test(v);
const esDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const modulo = (clase: string) => (clase === "devolucion" ? "despacho-devoluciones" : "despacho-ciudad");

/** Columna del sistema para cada dato que se edita en el tablero. */
const ETIQUETA_A_COLUMNA: Record<Columna, string> = {
  tienda: "tienda_texto",
  courier: "courier",
  estado: "estado",
  edo_pago: "edo_pago",
  forma_pago: "forma_pago",
  turno: "turno",
  estado_asesores: "estado_asesores",
};
const NUMEROS: Record<string, { columna: string; titulo: string }> = {
  por_cobrar: { columna: "por_cobrar", titulo: "$ Por cobrar" },
  cobrado: { columna: "monto_cobrado", titulo: "$ Cobrado" },
  coste_envio: { columna: "coste_envio", titulo: "Coste envío" },
};
const TEXTOS: Record<string, { columna: string; titulo: string; max: number }> = {
  numero: { columna: "numero_pedido", titulo: "Pedido", max: 60 },
  comentario: { columna: "comentario", titulo: "Comentario", max: 1000 },
  obs_asesores: { columna: "observaciones_asesores", titulo: "Observaciones asesores", max: 500 },
};

const MODULO_ESTADO_ASESORES = "despacho-devoluciones-asesores";

/** La fila, con permiso de escritura en el módulo de su tablero (o el permiso exclusivo de «Estado asesores» en devoluciones). */
async function filaConPermiso(itemId: string, esArchivo = false, soloEstadoAsesores = false): Promise<{ supabase: Supabase; usuario: UsuarioActual; fila: Record<string, unknown> } | { error: string }> {
  if (!esItem(itemId)) return { error: "Fila no válida." };
  const supabase = createServiceClient();
  const { data: fila, error } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).maybeSingle();
  if (error || !fila) return { error: "Esa fila ya no existe." };
  const usuarioSesion = soloEstadoAsesores && fila.clase === "devolucion" ? await getUsuarioActual() : null;
  const tienePermisoAsesores =
    !!usuarioSesion &&
    usuarioSesion.modulos.includes(MODULO_ESTADO_ASESORES) &&
    !usuarioSesion.modulosSoloLectura.includes(MODULO_ESTADO_ASESORES);
  const usuario = tienePermisoAsesores ? usuarioSesion : await requireModuloEscritura(modulo(String(fila.clase)));
  // Solo filas de las tiendas de la persona (17 nov 2026: la gente de Nuvo, solo lo de Nuvo).
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (fila.unidad_id as string | null) ?? null)) return { error: SIN_ACCESO_TIENDA };
  if (fila.archivado_en && !esArchivo) return { error: "Esa fila está archivada: restáurala para cambiarla." };
  return { supabase, usuario, fila };
}

const quien = (u: UsuarioActual) => u.nombre ?? u.email;

async function registrar(supabase: Supabase, itemId: string, usuario: UsuarioActual, texto: string) {
  await supabase.from("despacho_actividad").insert({ item_id: itemId, texto: texto.slice(0, 500), autor_id: usuario.id, autor_nombre: quien(usuario) });
}

/** Busca otra vez la orden de la fila (cambió el número o la tienda). */
async function enlazar(supabase: Supabase, numero: string | null, tienda: string | null): Promise<{ orden_id: string | null; unidad_id: string | null; periodo?: string }> {
  const { data: unidades } = await supabase.from("fin_unidades").select("id, nombre");
  const unidad = unidadDeTexto(tienda, (unidades ?? []) as { id: string; nombre: string }[], unidadDeTienda);
  const variantes = variantesPedido(numero);
  if (!variantes.length) return { orden_id: null, unidad_id: unidad };
  const { data } = await supabase.from("ven_ordenes").select("id, unidad_id, numero, periodo").in("numero", variantes);
  const candidatas: OrdenCandidata[] = (data ?? []).map((o) => ({ id: o.id as string, unidad_id: o.unidad_id as string, numero: o.numero as string, periodo: String(o.periodo).slice(0, 10) }));
  const orden = enlazarOrden(numero, unidad, candidatas);
  return { orden_id: orden?.id ?? null, unidad_id: unidad ?? orden?.unidad_id ?? null, ...(orden ? { periodo: orden.periodo } : {}) };
}

/** Tras un cambio que toca la entrega del pedido (estado, asesores, pago), se actualizan los pedidos después de responder. */
function actualizarPedidosDespues(usuario: UsuarioActual) {
  after(async () => {
    await actualizarEntregas(createServiceClient(), `${quien(usuario)} (Envíos Delivery)`, Date.now() + 25_000).catch(() => null);
  });
}

const sello = (usuario: UsuarioActual) => {
  const ahora = new Date().toISOString();
  return { editado_en: ahora, editado_por: usuario.id, actualizado_monday: ahora };
};

/**
 * Cambia una celda: una etiqueta (con su lista de Monday), un monto o un texto. Lo que cambia la entrega del pedido (estado, estado de los asesores, forma
 * de pago, cobrado) actualiza el pedido al terminar. En devoluciones, «Estado asesores» en DESINTEGRADO pasa la fila a Rechazados / cancelados.
 */
async function aplicarCambioCelda(itemId: string, campo: string, valor: string, revalidar = true, actualizarPedidos = true): Promise<Resultado> {
  const r = await filaConPermiso(itemId, false, campo === "estado_asesores" || campo === "obs_asesores");
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  const set: Record<string, unknown> = sello(usuario);
  let antes: unknown;
  let titulo: string;
  let nuevo: string | number | null;
  if (esColumnaEtiqueta(campo)) {
    const v = valor.trim();
    if (v && !elegibles(etiquetasDe(await listasDelEspacio())[campo].opciones).some((o) => o.nombre === v)) return { error: "Esa etiqueta no está en la lista." };
    const columna = ETIQUETA_A_COLUMNA[campo];
    titulo = ETIQUETAS[campo].titulo;
    antes = fila[columna];
    nuevo = v || null;
    set[columna] = nuevo;
    if (campo === "estado" || campo === "estado_asesores") {
      const { data: cfg } = await supabase.from("mon_config").select("estados").eq("id", 1).maybeSingle();
      const estado = campo === "estado" ? nuevo : (fila.estado as string | null);
      const asesores = campo === "estado_asesores" ? nuevo : (fila.estado_asesores as string | null);
      set.estado_grupo = esDesintegrado(asesores) ? "rechazado" : grupoDeEstado(estado as string | null, leerReglasEstado(cfg?.estados));
      const mover = campo === "estado_asesores" && fila.clase === "devolucion" ? grupoPorAsesores(nuevo as string | null) : null;
      if (mover) set.grupo = mover;
    }
  } else if (NUMEROS[campo]) {
    const t = valor.trim().replace(/[$\s]/g, "").replace(",", ".");
    const n = t ? Number(t) : null;
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100_000)) return { error: "Escribe un monto válido." };
    titulo = NUMEROS[campo].titulo;
    antes = fila[NUMEROS[campo].columna];
    nuevo = n === null ? null : Math.round(n * 100) / 100;
    set[NUMEROS[campo].columna] = nuevo;
  } else if (TEXTOS[campo]) {
    const t = valor.replace(/\s+/g, " ").trim().slice(0, TEXTOS[campo].max);
    titulo = TEXTOS[campo].titulo;
    antes = fila[TEXTOS[campo].columna];
    nuevo = t || null;
    set[TEXTOS[campo].columna] = nuevo;
    if (campo === "numero") set.nombre = nuevo;
  } else return { error: "Esa columna no se edita." };
  const igual = antes === null || antes === undefined ? nuevo === null : nuevo !== null && (typeof nuevo === "number" ? Number(antes) === nuevo : String(antes) === nuevo);
  if (igual) return {};
  if (campo === "numero" || campo === "tienda") Object.assign(set, await enlazar(supabase, (set.numero_pedido ?? fila.numero_pedido) as string | null, (set.tienda_texto ?? fila.tienda_texto) as string | null));
  // Con tiendas limitadas no se puede pasar la fila a otra tienda (ni dejarla sin tienda). También al cambiar el número: sin tienda
  // reconocida, el número enlaza la orden de cualquier tienda y la fila pasaría a esa (auditoría de seguridad, 18 nov 2026).
  const permitidas = await cargarTiendasPermitidas();
  // Un número que no enlaza ninguna orden (aún sin sincronizar, con un error) no cambia la tienda de la fila.
  if (campo === "numero" && permitidas && !set.unidad_id) set.unidad_id = (fila.unidad_id as string | null) ?? null;
  if ((campo === "tienda" || campo === "numero") && !puedeVerUnidad(permitidas, (set.unidad_id as string | null) ?? null)) return { error: SIN_ACCESO_TIENDA };
  const { error } = await supabase.from("mon_despachos").update(set).eq("item_id", itemId);
  if (error) return { error: "No se pudo guardar." };
  await registrar(supabase, itemId, usuario, `${titulo}: ${antes ?? "vacío"} → ${nuevo ?? "vacío"}${set.grupo ? ` (pasa a ${set.grupo})` : ""}`);
  const sync = await sincronizarCambioEnMonday(supabase, {
    itemId,
    tableroId: fila.tablero_id as string | null | undefined,
    campo,
    valor: nuevo,
    grupoDestino: (set.grupo as string | undefined) ?? null,
  });
  // Un reparto de Cambios y reembolsos (migración 0972) entregado pasa su solicitud a Hecho.
  if (campo === "estado" && nuevo === "ENTREGADO") await hechoDesdeDespacho(supabase, itemId, { id: usuario.id, nombre: quien(usuario) }).catch(() => null);
  // En un cambio en lote los pedidos se actualizan una sola vez al final (no una por fila: eran decenas de lecturas a la vez).
  if (actualizarPedidos && (["estado", "estado_asesores", "forma_pago", "cobrado"].includes(campo) || set.orden_id)) actualizarPedidosDespues(usuario);
  if (revalidar) for (const p of RUTAS) revalidatePath(p);
  if ("error" in sync) return { error: `Se guardó en Ecomfive, pero Monday no respondió: ${sync.error}` };
  return {};
}

/**
 * Ficha B (29 dic 2026, pedido de María José): Despacho cambia el estado a mano. Lo normal es que lo marque el delivery en su app; aquí se cambia solo si
 * se equivocó o no pudo usarla, y por eso siempre pide el porqué. Entregado pide forma de pago y monto; Fallido, el motivo; Por devolver a bodega, el
 * motivo y la fecha si reprogramó. Queda el antes, el después, quién y a qué hora. Con las cuentas del día ya validadas, solo lo cambia Administración.
 */
export async function cambiarEstadoDespacho(
  itemId: string,
  datos: { estado: string; forma?: string; cobrado?: string; motivo?: string; fecha?: string; porQue: string; otro?: string },
): Promise<Resultado> {
  const r = await filaConPermiso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (fila.clase !== "ciudad") return { error: "Esto es para los repartos de ciudad." };
  const reparto = !!tipoReparto(fila.forma_pago as string | null);
  const c = leerCambioEstado(datos, (fila.tienda_texto as string | null) ?? null, hoyPanama(), reparto);
  if ("error" in c) return c;
  if (c.estado === fila.estado && c.estado !== "ENTREGADO") return { error: "Ya está en ese estado." };
  if (fila.courier && fila.fecha_despacho) {
    const { data: cierre } = await supabase.from("despacho_cierres").select("estado").eq("courier", fila.courier as string).eq("dia", fila.fecha_despacho as string).maybeSingle();
    const admin = usuario.modulos.includes("usuarios") && !usuario.modulosSoloLectura.includes("usuarios");
    if (cierre?.estado === "validado" && !admin) return { error: "Las cuentas de ese día ya están cerradas: solo Administración puede cambiar el estado." };
  }
  const antes = nombreEstado(fila.estado as string | null, fila.forma_pago as string | null) || "vacío";
  const e1 = await aplicarCambioCelda(itemId, "estado", c.estado, false, false);
  if (e1.error) return e1;
  const avisos: string[] = [];
  if (c.forma) {
    const e2 = await aplicarCambioCelda(itemId, "forma_pago", c.forma, false, false);
    if (e2.error) {
      // «MiPOS» o «PREVIO PAGO» pueden no estar en la lista de Monday: se guarda igual, como lo hace la app del delivery.
      const { error } = await supabase.from("mon_despachos").update({ forma_pago: c.forma }).eq("item_id", itemId);
      if (error) avisos.push("No se guardó la forma de pago.");
    }
  }
  if (c.estado === "ENTREGADO") {
    const e3 = await aplicarCambioCelda(itemId, "cobrado", String(c.cobrado ?? 0), false, false);
    if (e3.error) avisos.push(e3.error);
  }
  if (c.motivo) {
    const extra: Record<string, unknown> = { motivo_devolver: c.motivo, ...(c.estado === "POSPUESTO" ? { reprogramado_para: c.fecha } : {}) };
    const { error } = await supabase.from("mon_despachos").update(extra).eq("item_id", itemId);
    if (error) await supabase.from("mon_despachos").update({ comentario: `${c.motivo}${c.fecha ? ` · para el ${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)}` : ""}` }).eq("item_id", itemId);
  }
  const despuesTexto = nombreEstado(c.estado, c.forma ?? (fila.forma_pago as string | null));
  const detalle = [c.forma ? `${c.forma} $${(c.cobrado ?? 0).toFixed(2)}` : c.estado === "ENTREGADO" && c.cobrado ? `cobró $${c.cobrado.toFixed(2)}` : null, c.motivo, c.fecha ? `para el ${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)}` : null].filter(Boolean).join(" · ");
  await registrar(supabase, itemId, usuario, `Despacho cambió el estado a mano: ${antes} → ${despuesTexto}${detalle ? ` (${detalle})` : ""}. Por qué: ${c.porQue}`);
  await registrarAuditoria({ accion: "despacho_estado_a_mano", entidad: "mon_despachos", entidadId: itemId, detalle: `${antes} → ${despuesTexto} · ${c.porQue}`.slice(0, 500) });
  actualizarPedidosDespues(usuario);
  for (const p of RUTAS) revalidatePath(p);
  revalidatePath("/repartidor");
  return avisos.length ? { error: `Se cambió el estado. ${avisos.join(" ")}` } : {};
}

export async function cambiarCelda(itemId: string, campo: string, valor: string): Promise<Resultado> {
  return aplicarCambioCelda(itemId, campo, valor, true);
}

/** Aplica el mismo cambio de columna a varios pedidos seleccionados (en lotes de 5 para sincronizar rápido con Monday). */
export async function cambiarCeldaMasivo(
  itemIds: string[],
  campo: string,
  valor: string,
): Promise<{ error?: string; actualizadas?: number; fallidas?: number; primerError?: string; exitosos?: string[] }> {
  const unicos = Array.isArray(itemIds) ? [...new Set(itemIds.filter(esItem))].slice(0, 100) : [];
  if (!unicos.length) return { error: "Selecciona al menos un pedido." };
  let actualizadas = 0;
  let fallidas = 0;
  let primerError: string | undefined;
  const exitosos: string[] = [];
  for (let i = 0; i < unicos.length; i += 5) {
    const lote = unicos.slice(i, i + 5);
    const res = await Promise.all(lote.map((id) => aplicarCambioCelda(id, campo, valor, false, false)));
    res.forEach((r, k) => {
      if (r.error) {
        fallidas++;
        if (!primerError) primerError = r.error;
      } else {
        actualizadas++;
        exitosos.push(lote[k]);
      }
    });
  }
  for (const p of RUTAS) revalidatePath(p);
  if (actualizadas > 0 && ["estado", "estado_asesores", "forma_pago", "cobrado"].includes(campo)) {
    const usuario = await getUsuarioActual();
    if (usuario) actualizarPedidosDespues(usuario);
  }
  if (actualizadas === 0 && primerError) return { error: primerError };
  return { actualizadas, fallidas, primerError, exitosos };
}

/** Mueve una fila a otro día (ciudad) o a otro grupo (devoluciones), como arrastrarla en Monday. */
export async function moverFila(itemId: string, destino: string): Promise<Resultado> {
  const r = await filaConPermiso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  // Un paquete perdido (ficha C) no existe: no pasa a otro día. El reemplazo es una fila nueva (así lo reconoce el WMS). Si apareció y se recibió, sí.
  if (fila.falta_paquete === "perdido" && !fila.recibido_bodega_en) return { error: "Ese paquete está marcado como perdido: no se pasa a otro día. Para mandarle otro al cliente, crea una fila nueva." };
  const set: Record<string, unknown> = sello(usuario);
  let texto: string;
  if (fila.clase === "devolucion") {
    if (!GRUPOS_DEVOLUCION.some((g) => g.nombre === destino)) return { error: "Ese grupo no existe." };
    if (fila.grupo === destino) return {};
    set.grupo = destino;
    texto = `Movida a ${destino}`;
  } else {
    if (!esDia(destino)) return { error: "Día no válido." };
    if (fila.fecha_despacho === destino) return {};
    set.fecha_despacho = destino;
    if (!fila.orden_id) set.periodo = `${destino.slice(0, 7)}-01`;
    texto = `Movida del ${fila.fecha_despacho ?? "sin día"} al ${destino}`;
  }
  const { error } = await supabase.from("mon_despachos").update(set).eq("item_id", itemId);
  if (error) return { error: "No se pudo mover." };
  await registrar(supabase, itemId, usuario, texto);
  const sync = await sincronizarCambioEnMonday(supabase, {
    itemId,
    tableroId: fila.tablero_id as string | null | undefined,
    grupoDestino: destino,
  });
  for (const p of RUTAS) revalidatePath(p);
  if ("error" in sync) return { error: `Se movió en Ecomfive, pero Monday no respondió: ${sync.error}` };
  return {};
}

/** Una fila nueva en un día (ciudad) o en un grupo (devoluciones), con el repartidor y la tienda que se están mirando. */
export async function crearFila(clase: "ciudad" | "devolucion", destino: string, datos: { courier?: string | null; tienda?: string | null }): Promise<Resultado & { itemId?: string }> {
  const usuario = await requireModuloEscritura(modulo(clase));
  if (clase === "ciudad" ? !esDia(destino) : !GRUPOS_DEVOLUCION.some((g) => g.nombre === destino)) return { error: "Destino no válido." };
  const etiquetas = etiquetasDe(await listasDelEspacio());
  const courier = datos.courier && elegibles(etiquetas.courier.opciones).some((o) => o.nombre === datos.courier) ? datos.courier : null;
  const tienda = datos.tienda && etiquetas.tienda.opciones.some((o) => o.nombre === datos.tienda) ? datos.tienda : null;
  const supabase = createServiceClient();
  // Con tiendas limitadas (17 nov 2026), la fila nueva tiene que ser de una de sus tiendas: se le pone su tienda para que la siga viendo.
  const permitidas = await cargarTiendasPermitidas();
  const unidadNueva = permitidas ? (await enlazar(supabase, null, tienda)).unidad_id : null;
  if (permitidas && !puedeVerUnidad(permitidas, unidadNueva)) return { error: "Elige primero una de tus tiendas arriba para agregar la fila." };
  const itemId = `S${crypto.randomUUID().replace(/-/g, "")}`;
  const ahora = new Date().toISOString();
  const hoy = ahora.slice(0, 10);
  const { error } = await supabase.from("mon_despachos").insert({
    item_id: itemId,
    tablero_id: "sistema",
    clase,
    origen: "sistema",
    nombre: null,
    courier,
    tienda_texto: tienda,
    ...(unidadNueva ? { unidad_id: unidadNueva } : {}),
    estado_grupo: "sin_estado",
    edo_pago: clase === "ciudad" ? "PENDIENTE" : null,
    estado_asesores: clase === "devolucion" ? "PENDIENTE" : null,
    fecha_despacho: clase === "ciudad" ? destino : null,
    grupo: clase === "devolucion" ? destino : null,
    periodo: `${(clase === "ciudad" ? destino : hoy).slice(0, 7)}-01`,
    editado_en: ahora,
    editado_por: usuario.id,
    actualizado_monday: ahora,
    leido_en: ahora,
  });
  if (error) return { error: "No se pudo crear la fila." };
  await registrar(supabase, itemId, usuario, "Creada en el sistema");
  for (const p of RUTAS) revalidatePath(p);
  return { itemId };
}

/**
 * Archiva una fila (creada por error o que sobra): sale del tablero y se suelta del pedido, para que no cuente en sus entregas ni en Cobros. No se borra:
 * se ve en «Archivados» y se puede restaurar. La lectura de Monday no la vuelve a traer (queda editada en el sistema).
 */
export async function archivarFila(itemId: string): Promise<Resultado> {
  const r = await filaConPermiso(itemId, true);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (fila.archivado_en) return {};
  const { error } = await supabase
    .from("mon_despachos")
    .update({ ...sello(usuario), archivado_en: new Date().toISOString(), archivado_por: usuario.id, orden_id: null })
    .eq("item_id", itemId);
  if (error) return { error: /archivado/.test(error.message) ? "Falta correr en Supabase la migración 0971." : "No se pudo archivar." };
  await registrar(supabase, itemId, usuario, "Archivada");
  // Quitar un paquete de la carga lo devuelve al físico, apartado para su pedido (María José, 29 dic 2026).
  let errorInventario: string | null = null;
  for (const id of [fila.orden_id as string | null, ...((fila.otras_ordenes as string[] | null) ?? [])]) if (id) errorInventario = (await devolverSalida(supabase, id, itemId)) ?? errorInventario;
  for (const p of RUTAS) revalidatePath(p);
  return errorInventario ? { error: `La fila se archivó, pero ${errorInventario}` } : {};
}

/** Devuelve una fila archivada a su tablero y la vuelve a enlazar con su pedido. */
export async function restaurarFila(itemId: string): Promise<Resultado> {
  const r = await filaConPermiso(itemId, true);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!fila.archivado_en) return {};
  const enlace = await enlazar(supabase, fila.numero_pedido as string | null, fila.tienda_texto as string | null);
  // Lo mismo al restaurar: el enlace nuevo no puede llevar la fila a otra tienda (auditoría de seguridad, 18 nov 2026). Sin orden
  // enlazada, la fila se queda en su tienda.
  const permitidas = await cargarTiendasPermitidas();
  if (permitidas && !enlace.unidad_id) enlace.unidad_id = (fila.unidad_id as string | null) ?? null;
  if (!puedeVerUnidad(permitidas, enlace.unidad_id)) return { error: SIN_ACCESO_TIENDA };
  const { error } = await supabase.from("mon_despachos").update({ ...sello(usuario), archivado_en: null, archivado_por: null, ...enlace }).eq("item_id", itemId);
  if (error) return { error: "No se pudo restaurar." };
  await registrar(supabase, itemId, usuario, "Restaurada desde Archivados");
  if (enlace.orden_id) actualizarPedidosDespues(usuario);
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

/** Una actualización (comentario) en la fila, como los de Monday. */
export async function comentarFila(itemId: string, texto: string): Promise<Resultado> {
  const r = await filaConPermiso(itemId);
  if ("error" in r) return r;
  const t = String(texto ?? "").trim().slice(0, 2000);
  if (!t) return { error: "Escribe la actualización." };
  const { error } = await r.supabase.from("despacho_notas").insert({ item_id: itemId, texto: t, autor_id: r.usuario.id, autor_nombre: quien(r.usuario) });
  return error ? { error: "No se pudo guardar." } : {};
}

const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** Sube la foto o el PDF del comprobante de pago (hasta 10 MB) al almacenamiento privado del sistema. */
export async function subirComprobante(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaConPermiso(itemId);
  if ("error" in r) return r;
  const archivo = datos.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige una foto o un PDF." };
  const ext = TIPOS[archivo.type];
  if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
  if (archivo.size > 10 * 1024 * 1024) return { error: "El archivo pasa de 10 MB." };
  const ruta = `${itemId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await r.supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
  if (error) return { error: "No se pudo subir el archivo." };
  const lista = [...((r.fila.comprobantes as string[] | null) ?? []), `storage:${ruta}`].slice(-10);
  await r.supabase.from("mon_despachos").update({ comprobantes: lista, ...sello(r.usuario) }).eq("item_id", itemId);
  await registrar(r.supabase, itemId, r.usuario, "Subió un comprobante");
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

export interface DetalleFila {
  notas: { id: string; texto: string; autor: string; cuando: string }[];
  actividad: { id: string; texto: string; autor: string; cuando: string }[];
  comprobantes: ArchivoVisible[];
}

/**
 * Lo que muestra el panel de una fila: actualizaciones, actividad y comprobantes, listos para verse en el sistema (los de Monday, con su copia o con
 * el enlace temporal de Monday; los que aún no tienen copia se copian después de responder).
 */
export async function detalleFila(itemId: string): Promise<DetalleFila | { error: string }> {
  if (!esItem(itemId)) return { error: "Fila no válida." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("clase, comprobantes, unidad_id").eq("item_id", itemId).maybeSingle();
  if (!fila) return { error: "Esa fila ya no existe." };
  await requireModulo(modulo(String(fila.clase)));
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (fila.unidad_id as string | null) ?? null)) return { error: SIN_ACCESO_TIENDA };
  const [{ data: notas }, { data: actividad }] = await Promise.all([
    supabase.from("despacho_notas").select("id, texto, autor_nombre, creado_en").eq("item_id", itemId).order("creado_en", { ascending: false }).limit(100),
    supabase.from("despacho_actividad").select("id, texto, autor_nombre, creado_en").eq("item_id", itemId).order("creado_en", { ascending: false }).limit(100),
  ]);
  const { archivos: comprobantes, porCopiar } = await archivosVisibles(supabase, (fila.comprobantes as string[] | null) ?? [], BUCKET);
  if (porCopiar.length) after(() => copiarPendientes(createServiceClient(), porCopiar));
  const fmt = (x: { id: string; texto: string; autor_nombre: string | null; creado_en: string }) => ({ id: x.id, texto: x.texto, autor: x.autor_nombre ?? "Alguien del equipo", cuando: x.creado_en });
  return { notas: (notas ?? []).map(fmt), actividad: (actividad ?? []).map(fmt), comprobantes };
}

/**
 * «Actualizar Monday» en Envíos Delivery y Devoluciones (17 dic 2026, pedido de Jhokser: los asesores preguntaban cada cuánto se actualiza y querían forzarlo). Lee Monday ahora
 * (con enfriamiento de 2 minutos) sin esperar la lectura programada de cada 30 minutos. Basta poder abrir alguna de las dos pantallas, también con solo lectura (17 dic 2026, pedido
 * de Jhokser: los asesores ven el tablero sin poder modificarlo y necesitan traer lo último): leer Monday no cambia nada que la persona escriba, hace lo mismo que la lectura programada.
 */
export async function actualizarMondayDespacho(): Promise<{ ok: true; texto: string } | { error: string }> {
  try {
    const usuario = await requireAlgunModulo(["despacho-ciudad", "despacho-devoluciones", "despacho-devoluciones-asesores"]);
    const r = await actualizarMondayAhora(createServiceClient());
    if ("error" in r) return r;
    if (r.leido) {
      await registrarAuditoria({ accion: "actualizar_monday_pedidos", entidad: "tiendas", entidadId: "monday", detalle: `Actualizó Monday desde Envíos Delivery (${usuario.nombre || usuario.email})` });
    }
    for (const ruta of RUTAS) revalidatePath(ruta);
    return { ok: true, texto: r.texto };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo actualizar Monday." };
  }
}
