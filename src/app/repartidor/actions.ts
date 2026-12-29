"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioSesion } from "@/lib/auth";
import { cargarRuta, pagoDeLaFila } from "@/lib/despacho/datos-repartidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { FORMAS_PAGO, MOTIVOS, MOTIVOS_DEVOLVER, MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO, PREVIO_PAGO, SIN_FECHA, TIENDAS_DEPOSITO_JUNTO, bloqueoPorPago, esFormaPago, formasDelPedido, puedeMarcar, sumarDias, tipoReparto } from "@/lib/despacho/panel-repartidor";
import { grupoDeTienda } from "@/lib/despacho/como-pagar";
import { etiquetaLimpia } from "@/lib/despacho/etiquetas";
import { cargarCuentasPago, usaMiposDe } from "@/lib/despacho/como-pagar-servidor";
import { VOLVER_A_LLAMAR_MIN, esFranja, esHora, esResultado, textoLlamada } from "@/lib/despacho/llamadas";
import { cuentaRepartidorActual, cuentaRepartidorParaCambiarClave } from "@/lib/despacho/sesion-repartidor";
import { esDeLaCuenta, type CuentaRepartidor } from "@/lib/despacho/cuenta-repartidor";
import { grupoDeEstado, leerReglasEstado } from "@/lib/monday/columnas";
import { sincronizarCambioEnMonday } from "@/lib/monday/escribir";
import { hechoDesdeDespacho } from "@/lib/postventa/servidor";
import { ipDeLaPeticion, limitar } from "@/lib/seguridad/limite";
import { cerrarIntento, revisarIngreso } from "@/lib/seguridad/limite-ingreso";
import { claveLimite, DEMASIADAS_ACCIONES, DEMASIADOS_INTENTOS, LIMITES } from "@/lib/seguridad/limite-reglas";
import { createAnonClient, createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { actualizarEntregas } from "@/lib/tienda/actualizar-entregas";

// Panel del repartidor (24 nov 2026, prototipo aprobado https://claude.ai/artifact/TyFwhvTgvLJjsN6cM5GyEc). Lo que marca escribe en la misma fila de
// Envíos Delivery (`mon_despachos`), con las mismas reglas que el tablero: ENTREGADO actualiza el pedido, el cobro y su solicitud de Cambios. Cada acción
// vuelve a comprobar que la fila es suya (por su nombre de repartidor) y de hoy o de los dos días anteriores; nada se toma del navegador.

type Resultado = { error?: string };
type Supabase = ReturnType<typeof createServiceClient>;

const SIN_SESION = { error: "Tu sesión terminó. Vuelve a entrar." };
const BUCKET = "despacho-comprobantes";
const RUTAS = ["/repartidor", "/despacho-ciudad"];
const esItem = (v: unknown): v is string => typeof v === "string" && /^([0-9]{1,20}|S[0-9a-f]{32})$/.test(v);
const esDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };
const quien = (c: CuentaRepartidor) => `${c.nombre} (su panel)`;

/** Hoy en Panamá. Se marca hoy y los dos días anteriores, sin salir de la semana en curso (`puedeMarcar`). */
function hoyPanama(): string {
  return rangoDespacho(1).hoy;
}

async function conCuenta(): Promise<CuentaRepartidor | null> {
  const cuenta = await cuentaRepartidorActual();
  if (!cuenta) return null;
  return cuenta;
}

/** Tope de acciones por cuenta e IP, como el del mensajero. */
async function frenado(cuenta: CuentaRepartidor): Promise<boolean> {
  return !(await limitar(claveLimite("repartidor", cuenta.id, (await ipDeLaPeticion()) ?? "sin-ip"), LIMITES.mensajero));
}

/** La fila, solo si es del repartidor de la sesión, de Envíos Delivery, sin archivar y de un día permitido. */
async function filaDelRepartidor(itemId: string): Promise<{ supabase: Supabase; cuenta: CuentaRepartidor; fila: Record<string, unknown> } | { error: string }> {
  const cuenta = await conCuenta();
  if (!cuenta) return SIN_SESION as { error: string };
  if (await frenado(cuenta)) return { error: DEMASIADAS_ACCIONES };
  if (!esItem(itemId)) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || fila.archivado_en || !esDeLaCuenta(cuenta, fila.courier as string | null)) return { error: "Ese pedido no está en tu ruta." };
  const dia = (fila.fecha_despacho as string | null) ?? "";
  if (!puedeMarcar(dia, hoyPanama())) return { error: "Ese día ya no se puede marcar desde el panel: pídele a Soporte que lo cambie." };
  // Con el cierre del día ya validado por Soporte, nada cambia desde el panel: si no, el efectivo validado y el pago dejan de cuadrar (revisión de
  // seguridad, 30 nov 2026). Si falla la lectura, tampoco (falla cerrado).
  const { data: cierre, error: eCierre } = await supabase.from("despacho_cierres").select("estado").eq("courier", cuenta.courier).eq("dia", dia).maybeSingle();
  if (eCierre) return { error: "No se pudo revisar el cierre de ese día. Intenta de nuevo." };
  if (cierre?.estado === "validado") return { error: "Soporte ya validó el cierre de ese día: pídele a Soporte que lo cambie." };
  return { supabase, cuenta, fila };
}

/** Sube las fotos (comprobante o evidencia) y devuelve la lista de la fila con las nuevas, o el error. */
async function subirFotos(supabase: Supabase, itemId: string, actuales: string[], datos: FormData): Promise<{ lista: string[]; nuevas: number } | { error: string }> {
  const archivos = datos.getAll("foto").filter((a): a is File => a instanceof File && a.size > 0).slice(0, 4);
  const lista = [...actuales];
  for (const archivo of archivos) {
    const ext = TIPOS[archivo.type];
    if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
    if (archivo.size > 10 * 1024 * 1024) return { error: "Una foto pasa de 10 MB." };
    const ruta = `${itemId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
    if (error) return { error: "No se pudo subir la foto. Revisa la señal y vuelve a probar." };
    lista.push(`storage:${ruta}`);
  }
  return { lista: lista.slice(-10), nuevas: archivos.length };
}

/** La ubicación del celular al marcar (si la dio). */
function ubicacion(datos: FormData): { marcado_lat: number | null; marcado_lng: number | null } {
  const lat = Number(datos.get("lat"));
  const lng = Number(datos.get("lng"));
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) && datos.get("lat") !== null;
  return ok ? { marcado_lat: Math.round(lat * 1e6) / 1e6, marcado_lng: Math.round(lng * 1e6) / 1e6 } : { marcado_lat: null, marcado_lng: null };
}

async function estadoGrupo(supabase: Supabase, estado: string): Promise<string> {
  const { data: cfg } = await supabase.from("mon_config").select("estados").eq("id", 1).maybeSingle();
  return grupoDeEstado(estado, leerReglasEstado(cfg?.estados));
}

async function registrar(supabase: Supabase, itemId: string, cuenta: CuentaRepartidor, texto: string) {
  await supabase.from("despacho_actividad").insert({ item_id: itemId, texto: texto.slice(0, 500), autor_id: null, autor_nombre: quien(cuenta) });
}

const sello = () => {
  const ahora = new Date().toISOString();
  return { editado_en: ahora, editado_por: null, actualizado_monday: ahora, marcado_desde: "panel", marcado_en: ahora };
};

/**
 * Lo que marca el delivery se copia también a su fila de Monday (11 dic 2026, Hernán: mientras el equipo siga usando Monday, que no quede atrasado; como
 * Envíos Delivery desde el 8 dic). Va por detrás, sin hacer esperar al delivery; si Monday no responde, queda en la actividad del pedido para Soporte.
 * Las filas creadas por el sistema (un pospuesto al día nuevo) no están en Monday y no se copian.
 */
function copiarAMonday(fila: Record<string, unknown>, cuenta: CuentaRepartidor, cambios: [campo: string, valor: string | number | null][]) {
  const itemId = String(fila.item_id ?? "");
  const tableroId = (fila.tablero_id as string | null | undefined) ?? null;
  after(async () => {
    const supabase = createServiceClient();
    for (const [campo, valor] of cambios) {
      const r = await sincronizarCambioEnMonday(supabase, { itemId, tableroId, campo, valor }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "sin respuesta" }));
      if ("error" in r) {
        await registrar(supabase, itemId, cuenta, `No se pudo copiar a Monday (${campo}): ${r.error}`).catch(() => null);
        return;
      }
    }
  });
}

function actualizarPedidosDespues(cuenta: CuentaRepartidor) {
  after(async () => {
    await actualizarEntregas(createServiceClient(), `${quien(cuenta)} (Envíos Delivery)`, Date.now() + 25_000).catch(() => null);
  });
}

/**
 * «Confirmar entrega»: ENTREGADO, PAGADO, la forma de pago y lo cobrado, con la foto del comprobante (obligatoria si no es efectivo) y su número; la
 * hora y la ubicación se guardan solas. Un pedido que el cliente ya pagó («Pagado por adelantado» y acreditado) se entrega sin cobrar: PREVIO PAGO y $0, y la
 * foto es opcional; el servidor vuelve a comprobar que está pagado.
 */
export async function entregarPedido(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  const forma = datos.get("forma");
  const pagado = forma === "previo";
  // Un cambio, retiro o complemento (28 dic 2026): su forma de pago en Envíos Delivery es el tipo de reparto y se queda así (con ella se le paga al
  // repartidor la tarifa de cambio y Cambios y reembolsos sabe qué fue); antes se pisaba con EFECTIVO y se pagaba como entrega. Sin nada que cobrar,
  // se entrega «sin cobro»; si cobra (el envío), cómo pagó va en el comentario.
  const tipo = tipoReparto(fila.forma_pago as string | null);
  const sinCobro = forma === "sin_cobro";
  if (sinCobro && (!tipo || Number(fila.por_cobrar ?? 0) > 0)) return { error: "Este pedido tiene cobro: elige cómo pagó el cliente." };
  // Siempre, no solo con «previo pago» (28 dic 2026): con «efectivo» y $0 se entregaba un pedido que todavía espera a Conciliación.
  const bloqueo = bloqueoPorPago(await pagoDeLaFila(supabase, fila), pagado);
  if (bloqueo) return { error: bloqueo };
  if (!pagado && !sinCobro && !esFormaPago(forma)) return { error: "Elige cómo pagó el cliente." };
  // La forma tiene que ser de las que le salen en ese pedido (28 dic 2026): Nuvo no cobra por Yappy; MiPOS solo con punto de venta y nunca en ClickSi.
  if (!pagado && !sinCobro && esFormaPago(forma)) {
    const tienda = etiquetaLimpia("tienda", fila.tienda_texto as string | null);
    const [{ cuentas }, usaMipos] = await Promise.all([cargarCuentasPago(supabase), usaMiposDe(supabase, cuenta.courier)]);
    if (!formasDelPedido(tienda, { yappy: cuentas[grupoDeTienda(tienda)].yappy, usaMipos }).includes(forma)) {
      return { error: forma === "yappy" ? "Esta tienda no cobra por Yappy: efectivo o transferencia." : forma === "mipos" ? "En este pedido no se cobra con MiPOS." : "Elige cómo pagó el cliente." };
    }
  }
  const t = pagado || sinCobro ? "0" : String(datos.get("monto") ?? "").trim().replace(/[$\s,]/g, "");
  const monto = t ? Number(t) : NaN;
  if (!Number.isFinite(monto) || monto < 0 || monto > 100_000) return { error: "Escribe el monto cobrado." };
  // El comentario del repartidor (25 nov 2026: en lugar del número de comprobante, y también en efectivo).
  const escritoRepartidor = String(datos.get("comentario") ?? "").replace(/\s+/g, " ").trim().slice(0, 480);
  // La propina (28 dic 2026, pedido de María José): va al comentario como «$2 PROPINA», como la anotan hoy en Monday; Control de envíos la suma sola.
  const propinaCruda = String(datos.get("propina") ?? "").trim().replace(/[$\s]/g, "").replace(",", ".");
  const propina = propinaCruda ? Number(propinaCruda) : 0;
  if (!Number.isFinite(propina) || propina < 0 || propina > 100) return { error: "Revisa la propina (de $0 a $100)." };
  const escrito = [escritoRepartidor, propina > 0 ? `$${(Math.round(propina * 100) / 100).toFixed(2).replace(/\.00$/, "")} PROPINA` : ""].filter(Boolean).join(" · ") || null;
  const fotos = await subirFotos(supabase, itemId, (fila.comprobantes as string[] | null) ?? [], datos);
  if ("error" in fotos) return fotos;
  if (!pagado && !sinCobro && forma !== "efectivo" && fotos.lista.length === 0) return { error: "Toma la foto del comprobante." };
  const comoPago = pagado ? PREVIO_PAGO : sinCobro ? null : FORMAS_PAGO.find((f) => f.id === forma)!.etiqueta;
  const etiqueta = tipo ?? comoPago ?? PREVIO_PAGO;
  // En un cambio o retiro, lo que escribe se suma a lo que ya decía la fila («CAMBIO: Retirar: … · Entregar: …»), sin borrarlo.
  const nuevo = tipo && comoPago && comoPago !== PREVIO_PAGO ? [`Cobró $${monto.toFixed(2)} por ${comoPago}`, escrito].filter(Boolean).join(" · ") : escrito;
  const comentario = tipo && nuevo ? [(fila.comentario as string | null)?.trim() || null, nuevo].filter(Boolean).join(" · ").slice(0, 1000) : nuevo;
  const { error } = await supabase
    .from("mon_despachos")
    .update({
      ...sello(),
      ...ubicacion(datos),
      estado: "ENTREGADO",
      estado_grupo: await estadoGrupo(supabase, "ENTREGADO"),
      edo_pago: "PAGADO",
      forma_pago: etiqueta,
      monto_cobrado: Math.round(monto * 100) / 100,
      comprobantes: fotos.lista,
      ...(comentario ? { comentario } : {}),
    })
    .eq("item_id", itemId);
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  copiarAMonday(fila, cuenta, [
    ["estado", "ENTREGADO"],
    ["edo_pago", "PAGADO"],
    ["forma_pago", etiqueta],
    ["cobrado", Math.round(monto * 100) / 100],
    ...(comentario ? ([["comentario", comentario]] as [string, string][]) : []),
  ]);
  await registrar(supabase, itemId, cuenta, `Entregado · ${etiqueta} · $${monto.toFixed(2)}${comentario ? ` · ${comentario}` : ""}${fotos.nuevas ? ` · ${fotos.nuevas} foto${fotos.nuevas === 1 ? "" : "s"}` : ""}`);
  // Un reparto de Cambios y reembolsos entregado pasa su solicitud a Hecho (como en el tablero).
  await hechoDesdeDespacho(supabase, itemId, { id: null, nombre: quien(cuenta) }).catch(() => null);
  actualizarPedidosDespues(cuenta);
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

/**
 * «Pospuesto» o «Fallido»: el motivo (de la lista) y el comentario; un fallido lleva evidencia (sin ella no se paga el envío). Un pospuesto pasa al día
 * elegido: la fila de hoy queda POSPUESTO (cuenta en el cierre de hoy) y se crea la del día nuevo, para el mismo repartidor y el mismo pedido.
 */
export async function noEntregarPedido(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  const tipo = datos.get("tipo") === "FALLIDO" ? "FALLIDO" : "POSPUESTO";
  const motivo = String(datos.get("motivo") ?? "");
  // «Por devolver a bodega» (POSPUESTO por dentro, 29 dic 2026) tiene sus motivos; se aceptan también los de antes (una app sin actualizar).
  if (!(MOTIVOS as readonly string[]).includes(motivo) && !(tipo === "POSPUESTO" && (MOTIVOS_DEVOLVER as readonly string[]).includes(motivo))) return { error: "Elige el motivo." };
  const donde = tipo === "POSPUESTO" && motivo === MOTIVO_FUERA_RUTA ? String(datos.get("donde") ?? "").replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (tipo === "POSPUESTO" && motivo === MOTIVO_FUERA_RUTA && !donde) return { error: "Escribe dónde es." };
  const comentarioCrudo = String(datos.get("comentario") ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  const comentario = [donde ? `Es en ${donde}` : "", comentarioCrudo].filter(Boolean).join(" · ").slice(0, 500);
  // Solo «Reprogramó» lleva fecha nueva; con los demás motivos de «Por devolver» el pedido vuelve a bodega.
  const fechaCruda = tipo === "POSPUESTO" ? ((MOTIVOS_DEVOLVER as readonly string[]).includes(motivo) && motivo !== MOTIVO_REPROGRAMO ? SIN_FECHA : String(datos.get("fecha") ?? "")) : "";
  // «Ninguna»: no se reprograma; el pedido vuelve como devolución.
  const sinFecha = tipo === "POSPUESTO" && fechaCruda === SIN_FECHA;
  const fecha = sinFecha ? "" : fechaCruda;
  const hoy = hoyPanama();
  if (tipo === "POSPUESTO" && !sinFecha && (!esDia(fecha) || fecha <= (fila.fecha_despacho as string) || fecha > sumarDias(hoy, 60))) return { error: "Elige para cuándo queda." };
  // Desde el 28 dic 2026 (pedido de María José): foto en el lugar, captura de Google Maps y del chat (y la de la llamada si hablaron). Se revisa antes de subir nada.
  const nuevasFotos = datos.getAll("foto").filter((a) => a instanceof File && a.size > 0).length;
  if (tipo === "FALLIDO" && ((fila.comprobantes as string[] | null) ?? []).length + nuevasFotos < 3)
    return { error: "Un fallido lleva tres fotos: en el lugar, la captura de Google Maps y la del chat." };
  const fotos = await subirFotos(supabase, itemId, (fila.comprobantes as string[] | null) ?? [], datos);
  if ("error" in fotos) return fotos;
  // Si lo había marcado Entregado y se corrige (29 dic 2026): sin cobro. Lo cobrado, «PAGADO» y la forma de pago se quitan para que no cuenten en su
  // cierre; un cambio, retiro o complemento conserva su forma (es el tipo de viaje), y lo pagado por adelantado sigue pagado.
  const corrige = fila.estado === "ENTREGADO";
  const formaViaje = ["CAMBIO", "RETIRO", "COMPLEMENTO"].includes(String(fila.forma_pago ?? "").toUpperCase());
  const sinCobro = corrige
    ? { monto_cobrado: null, edo_pago: Number(fila.por_cobrar ?? 0) > 0 ? "PENDIENTE" : (fila.edo_pago ?? null), ...(formaViaje ? {} : { forma_pago: null }) }
    : {};
  const texto =
    [motivo, comentario && comentario !== motivo ? comentario : ""].filter(Boolean).join(" · ") +
    (tipo !== "POSPUESTO" ? "" : sinFecha ? " · sin fecha nueva: vuelve como devolución" : ` · pasa al ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`);
  const { error } = await supabase
    .from("mon_despachos")
    .update({
      ...sello(),
      ...ubicacion(datos),
      estado: tipo,
      estado_grupo: await estadoGrupo(supabase, tipo),
      comentario: texto.slice(0, 1000),
      comprobantes: fotos.lista,
      reprogramado_para: tipo === "POSPUESTO" && !sinFecha ? fecha : null,
      ...sinCobro,
    })
    .eq("item_id", itemId);
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  copiarAMonday(fila, cuenta, [
    ["estado", tipo],
    ["comentario", texto.slice(0, 1000)],
    ...(corrige
      ? ([["cobrado", null], ["edo_pago", (sinCobro as { edo_pago?: string | null }).edo_pago ?? null], ...(formaViaje ? [] : [["forma_pago", null]])] as [string, string | number | null][])
      : []),
  ]);
  await registrar(supabase, itemId, cuenta, `${tipo === "POSPUESTO" ? "Por devolver a bodega" : "Fallido"}: ${texto}${fotos.nuevas ? ` · ${fotos.nuevas} foto${fotos.nuevas === 1 ? "" : "s"}` : ""}`);
  if (tipo === "POSPUESTO" && !sinFecha) {
    // El pedido sigue en la ruta del día nuevo (mismo repartidor y pedido), salvo que ya esté ahí.
    const { data: ya } = await supabase.from("mon_despachos").select("item_id").eq("clase", "ciudad").is("archivado_en", null).eq("fecha_despacho", fecha).eq("numero_pedido", fila.numero_pedido as string).limit(1);
    if (!ya?.length && fila.numero_pedido) {
      const nuevo = `S${crypto.randomUUID().replace(/-/g, "")}`;
      const ahora = new Date().toISOString();
      const { error: e2 } = await supabase.from("mon_despachos").insert({
        item_id: nuevo,
        tablero_id: "sistema",
        clase: "ciudad",
        origen: "sistema",
        nombre: fila.nombre ?? null,
        numero_pedido: fila.numero_pedido,
        orden_id: fila.orden_id ?? null,
        unidad_id: fila.unidad_id ?? null,
        tienda_texto: fila.tienda_texto ?? null,
        courier: fila.courier,
        por_cobrar: fila.por_cobrar ?? null,
        coste_envio: fila.coste_envio ?? null,
        estado_grupo: "sin_estado",
        edo_pago: "PENDIENTE",
        fecha_despacho: fecha,
        periodo: `${fecha.slice(0, 7)}-01`,
        comentario: `Pospuesto del ${String(fila.fecha_despacho).slice(8, 10)}/${String(fila.fecha_despacho).slice(5, 7)}: ${motivo}`,
        editado_en: ahora,
        actualizado_monday: ahora,
        leido_en: ahora,
      });
      if (!e2) await registrar(supabase, nuevo, cuenta, `Creada por un pospuesto del ${fila.fecha_despacho}`);
    }
  }
  actualizarPedidosDespues(cuenta);
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

/**
 * Una llamada al cliente (4 dic 2026, «Planear mi día»): qué dijo. «Me espera» lleva la franja (o la hora exacta); «No contestó» vuelve a salir para
 * llamar en media hora. No cambia el estado del pedido: «Pide otro día» y «No lo pidió» se marcan después como Pospuesto o Fallido, como siempre.
 * Queda también en la actividad del pedido, que ve Soporte en Envíos Delivery.
 */
export async function registrarLlamada(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  const resultado = datos.get("resultado");
  if (!esResultado(resultado)) return { error: "Elige qué dijo el cliente." };
  const franjaCruda = datos.get("franja");
  const horaCruda = String(datos.get("hora") ?? "").trim();
  let franja: string | null = null;
  let hora: string | null = null;
  if (resultado === "espera") {
    if (!esFranja(franjaCruda)) return { error: "Elige a qué hora lo espera." };
    franja = franjaCruda;
    if (franja === "hora") {
      if (!esHora(horaCruda)) return { error: "Escribe la hora (por ejemplo 14:30)." };
      hora = horaCruda;
    }
  }
  const volverA = resultado === "no_contesto" ? new Date(Date.now() + VOLVER_A_LLAMAR_MIN * 60_000).toISOString() : null;
  const { error } = await supabase.from("despacho_llamadas").insert({
    item_id: itemId,
    courier: cuenta.courier,
    repartidor_id: cuenta.id,
    dia: fila.fecha_despacho,
    resultado,
    franja,
    hora,
    volver_a: volverA,
  });
  if (error) return { error: /despacho_llamadas/.test(error.message) ? "Falta correr en Supabase la migración 1003 (llamadas del panel)." : "No se pudo guardar la llamada. Vuelve a probar." };
  await registrar(supabase, itemId, cuenta, `Llamada · ${textoLlamada({ resultado, franja: franja as never, hora, volverA, en: new Date().toISOString(), veces: 1 })}`);
  for (const p of [...RUTAS, "/repartidor/llamadas"]) revalidatePath(p);
  return {};
}

/**
 * «Enviar cierre a Soporte»: el resumen del día lo arma el servidor con las filas (no el navegador). No se envía con pedidos en ruta; cada tienda con
 * efectivo puede llevar la foto de su depósito. Si Soporte lo devolvió, se vuelve a enviar; uno validado ya no se cambia.
 */
export async function enviarCierre(dia: string, datos: FormData): Promise<Resultado> {
  const cuenta = await conCuenta();
  if (!cuenta) return SIN_SESION;
  if (await frenado(cuenta)) return { error: DEMASIADAS_ACCIONES };
  if (!esDia(dia) || !puedeMarcar(dia, hoyPanama())) return { error: "Ese día ya no se puede cerrar desde el panel." };
  const supabase = createServiceClient();
  const ruta = await cargarRuta(supabase, cuenta, dia);
  if (ruta.faltaMigracion) return { error: "Falta correr en Supabase la migración 0362 (panel del repartidor)." };
  if (!ruta.pedidos.length) return { error: "No tienes pedidos ese día." };
  if (ruta.resumen.enRuta > 0) return { error: `Todavía tienes ${ruta.resumen.enRuta} pedido${ruta.resumen.enRuta === 1 ? "" : "s"} en ruta.` };
  if (ruta.cierre?.estado === "validado") return { error: "Soporte ya validó este cierre." };
  const depositos: { tienda: string; monto: number; archivo: string | null; junto?: boolean }[] = [];
  // Oferfy y Kenku en un solo depósito (28 dic 2026, pedido de María José: van a la misma cuenta): una foto, la de Oferfy, vale para las dos.
  const tiendasJunto = TIENDAS_DEPOSITO_JUNTO as readonly string[];
  const junto = datos.get("junto") === "1" && tiendasJunto.every((t) => ruta.resumen.efectivo.some((e) => e.tienda === t));
  const efectivo = [...ruta.resumen.efectivo].sort((a, b) => Number(junto && b.tienda === tiendasJunto[0]) - Number(junto && a.tienda === tiendasJunto[0]));
  for (const e of efectivo) {
    if (junto && e.tienda === tiendasJunto[1]) {
      depositos.push({ tienda: e.tienda, monto: e.monto, archivo: depositos.find((d) => d.tienda === tiendasJunto[0])?.archivo ?? null, junto: true });
      continue;
    }
    const archivo = datos.get(`deposito:${e.tienda}`);
    const anterior = ruta.cierre?.depositos.find((d) => d.tienda === e.tienda)?.archivo ?? null;
    let guardado = anterior;
    if (archivo instanceof File && archivo.size > 0) {
      const ext = TIPOS[archivo.type];
      if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
      if (archivo.size > 10 * 1024 * 1024) return { error: "Una foto pasa de 10 MB." };
      const rutaArchivo = `cierres/${cuenta.id}/${dia}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(rutaArchivo, archivo, { contentType: archivo.type, upsert: false });
      if (error) return { error: "No se pudo subir la foto del depósito." };
      guardado = `storage:${rutaArchivo}`;
    }
    depositos.push({ tienda: e.tienda, monto: e.monto, archivo: guardado, ...(junto && e.tienda === tiendasJunto[0] ? { junto: true } : {}) });
  }
  const fila = {
    courier: cuenta.courier,
    dia,
    repartidor_id: cuenta.id,
    estado: "enviado",
    resumen: { ...ruta.resumen, depositoJunto: junto },
    depositos,
    nota: null,
    enviado_en: new Date().toISOString(),
    revisado_por: null,
    revisado_por_nombre: null,
    revisado_en: null,
  };
  const { error } = await supabase.from("despacho_cierres").upsert(fila, { onConflict: "courier,dia" });
  if (error) return { error: "No se pudo enviar el cierre." };
  for (const p of [...RUTAS, "/repartidor/cierre"]) revalidatePath(p);
  return {};
}

/** El repartidor cambia su clave (la temporal que le dio un administrador, o la suya), como la cuenta del proveedor. */
export async function cambiarClaveRepartidor(actual: string, nueva: string, repetida: string): Promise<Resultado> {
  // Con la clave temporal, `cuentaRepartidorActual` es null (auditoría de seguridad, 7 dic 2026): esta es la única acción que la acepta.
  const cuenta = await cuentaRepartidorParaCambiarClave();
  const usuario = await getUsuarioSesion();
  if (!cuenta || !usuario?.email || usuario.id !== cuenta.usuarioId) return SIN_SESION;
  const claveActual = String(actual ?? "");
  const claveNueva = String(nueva ?? "");
  if (claveNueva.length < 8) return { error: "La clave nueva debe tener al menos 8 caracteres." };
  if (claveNueva.length > 72) return { error: "La clave nueva es muy larga." };
  if (claveNueva !== String(repetida ?? "")) return { error: "Las claves nuevas no coinciden." };
  if (claveNueva === claveActual) return { error: "La clave nueva debe ser distinta de la actual." };
  const { intento, frenado: muchos } = await revisarIngreso(usuario.email);
  if (muchos) return { error: DEMASIADOS_INTENTOS };
  const comprobar = createAnonClient();
  const { error: errorActual } = await comprobar.auth.signInWithPassword({ email: usuario.email, password: claveActual });
  await cerrarIntento(intento, errorActual);
  if (errorActual) return { error: "La clave actual no es correcta." };
  await comprobar.auth.signOut({ scope: "local" });
  const { error } = await createServiceClient().auth.admin.updateUserById(cuenta.usuarioId, { password: claveNueva, app_metadata: { clave_temporal: false } });
  if (error) return { error: "No se pudo cambiar la clave." };
  await (await createSessionClient()).auth.signInWithPassword({ email: usuario.email, password: claveNueva });
  await registrarAuditoria({ accion: "cambiar_contrasena", entidad: "despacho_repartidores", entidadId: cuenta.usuarioId, detalle: `${cuenta.nombre} (repartidor) cambió su clave del panel` });
  revalidatePath("/repartidor");
  return {};
}
