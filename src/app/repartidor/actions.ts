"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioSesion } from "@/lib/auth";
import { cargarRuta, pagoDeLaFila } from "@/lib/despacho/datos-repartidor";
import { cuentaDeFicha } from "@/lib/despacho/fichas-cuenta";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { FORMAS_PAGO, MOTIVOS, MOTIVOS_DEVOLVER, MOTIVOS_RETIRO, MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO, PREVIO_PAGO, SIN_FECHA, TIENDAS_DEPOSITO_JUNTO, bloqueoPorPago, esFormaPago, formasDelPedido, instruccionesQueSeQuedan, puedeMarcar, sumarDias, tipoReparto } from "@/lib/despacho/panel-repartidor";
import { grupoDeTienda } from "@/lib/despacho/como-pagar";
import { porCobrarDe } from "@/lib/despacho/asignacion";
import { motivoDevuelto, planParcial } from "@/lib/despacho/entrega-parcial";
import { COLUMNAS_PAGO, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { leerRecogido, motivoNoRecogidoDespacho } from "@/lib/despacho/avisos-repartidor";
import { leerPrecioCliente } from "@/lib/despacho/otro-precio";
import { avisarPrecio, quitarAvisoPrecio } from "@/lib/despacho/aviso-precio-servidor";
import { AVISO_PRACTICA, enPractica, esCuentaPrueba } from "@/lib/despacho/practica";
import { adelantoActivoPara, bloqueoAdelanto, enHorarioConciliacion, esEstadoAdelanto, esFinDeSemana, esFormaAdelanto, etiquetaFormaAdelanto, leerMontoAdelanto } from "@/lib/despacho/pago-adelanto";
import { avisarAdelanto, modoAdelanto, quitarAvisoAdelanto, hrefAdelanto } from "@/lib/despacho/adelanto-delivery-servidor";
import { carpetaDepositos, nombreDeposito } from "@/lib/despacho/depositos";
import { depositosGuardados } from "@/lib/despacho/depositos-servidor";
import { registrarCaso } from "@/lib/postventa/servidor";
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
  if (enPractica(cuenta, hoyPanama())) return { error: AVISO_PRACTICA };
  if (await frenado(cuenta)) return { error: DEMASIADAS_ACCIONES };
  if (!esItem(itemId)) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || fila.archivado_en || !esDeLaCuenta(cuenta, fila.courier as string | null)) return { error: "Ese pedido no está en tu ruta." };
  const dia = (fila.fecha_despacho as string | null) ?? "";
  if (!puedeMarcar(dia, hoyPanama())) return { error: "Ese día ya no se puede marcar desde el panel: pídele a Soporte que lo cambie." };
  // Con el cierre del día ya validado por Soporte, nada cambia desde el panel: si no, el efectivo validado y el pago dejan de cuadrar (revisión de
  // seguridad, 30 nov 2026). Si falla la lectura, tampoco (falla cerrado).
  const { data: cierre, error: eCierre } = await supabase.from("despacho_cierres").select("estado").eq("courier", cuentaDeFicha(cuenta, fila.courier as string | null).courier).eq("dia", dia).maybeSingle();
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

/** «Entendido» en un aviso (29 dic 2026, App 7): queda a qué hora lo vio, y Despacho lo ve en la actividad del pedido. */
export async function entenderAviso(avisoId: string): Promise<Resultado> {
  const cuenta = await conCuenta();
  if (!cuenta) return SIN_SESION as { error: string };
  if (enPractica(cuenta, hoyPanama())) return { error: AVISO_PRACTICA };
  if (!/^[0-9a-f-]{36}$/i.test(String(avisoId))) return { error: "Aviso no válido." };
  const supabase = createServiceClient();
  const { data: aviso } = await supabase.from("despacho_avisos").select("id, item_id, courier, visto_en").eq("id", avisoId).maybeSingle();
  if (!aviso || !esDeLaCuenta(cuenta, aviso.courier as string | null)) return { error: "Ese aviso no es tuyo." };
  if (aviso.visto_en) return {};
  const { error } = await supabase.from("despacho_avisos").update({ visto_en: new Date().toISOString() }).eq("id", avisoId).is("visto_en", null);
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  await registrar(supabase, String(aviso.item_id), cuenta, "Vio el aviso («Entendido»)");
  revalidatePath("/repartidor");
  return {};
}

/**
 * «El cliente dice otro precio» (29 dic 2026, App 5): el delivery manda el precio que dice el cliente y la foto del chat (las dos obligatorias); el monto a
 * cobrar NO cambia aquí: lo aprueba atención al cliente en Pedidos de tienda. Con dos pedidos en el mismo envío, se pide sobre uno (`orden`).
 */
export async function pedirOtroPrecio(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  if (!("precio_estado" in fila)) return { error: "Falta correr en Supabase la migración 1259 (otro precio)." };
  if (fila.estado && fila.estado !== "RECOLECTADO") return { error: "Ese pedido ya está marcado." };
  if (fila.precio_estado === "pendiente") return { error: "Ya está en revisión: espera la respuesta aquí mismo." };
  const ids = [...new Set([fila.orden_id as string | null, ...((fila.otras_ordenes as string[] | null) ?? [])].filter(Boolean) as string[])];
  const orden = String(datos.get("orden") ?? "") || ids[0] || "";
  if (ids.length && !ids.includes(orden)) return { error: "Elige el pedido." };
  let original = Number(fila.por_cobrar ?? NaN);
  if (ids.length > 1) {
    const { data: o } = await supabase.from("ven_ordenes").select("total, cod_esperado").eq("id", orden).maybeSingle();
    original = o ? Number(o.cod_esperado ?? o.total) : NaN;
  }
  if (!Number.isFinite(original) || original <= 0) return { error: "Este pedido no tiene monto por cobrar: no hay precio que revisar." };
  const leido = leerPrecioCliente(datos.get("precio"), original);
  if ("error" in leido) return leido;
  const f = datos.get("foto_precio");
  if (!(f instanceof File) || !f.size) return { error: "Toma la foto del chat donde se vea el precio que le ofrecieron." };
  const ext = TIPOS[f.type];
  if (!ext || ext === "pdf") return { error: "La foto tiene que ser JPG, PNG, WEBP o HEIC." };
  if (f.size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
  const ruta = `${itemId}/precio-${crypto.randomUUID()}.${ext}`;
  const { error: eFoto } = await supabase.storage.from(BUCKET).upload(ruta, f, { contentType: f.type, upsert: false });
  if (eFoto) return { error: "No se pudo subir la foto. Revisa la señal y vuelve a probar." };
  const { data: hecho, error } = await supabase
    .from("mon_despachos")
    .update({
      precio_estado: "pendiente",
      precio_orden_id: orden || null,
      precio_original: original,
      precio_cliente: leido.precio,
      precio_foto: `storage:${ruta}`,
      precio_pedido_en: new Date().toISOString(),
      precio_pedido_por: cuenta.nombre,
      precio_aprobado: null,
      precio_motivo: null,
      precio_resuelto_por_nombre: null,
      precio_resuelto_en: null,
    })
    .eq("item_id", itemId)
    .or("precio_estado.is.null,precio_estado.neq.pendiente")
    .select("item_id");
  if (error) return { error: "No se pudo enviar. Vuelve a probar." };
  if (!hecho?.length) return { error: "Ya está en revisión: espera la respuesta aquí mismo." };
  await registrar(supabase, itemId, cuenta, `El cliente dice otro precio: ${leido.precio.toFixed(2)} (en el sistema ${original.toFixed(2)}). Enviado a atención al cliente con la foto del chat.`);
  // A quien responde le llega al momento y se le pone en rojo Pedidos de tienda (31 dic 2026, pedido de María José).
  after(async () => {
    const s = createServiceClient();
    const { data: o } = orden ? await s.from("ven_ordenes").select("numero, unidad_id").eq("id", orden).maybeSingle() : { data: null };
    await avisarPrecio(s, {
      itemId,
      unidadId: ((o?.unidad_id ?? fila.unidad_id) as string | null) ?? null,
      numero: String(o?.numero ?? fila.numero_pedido ?? "").replace(/^#/, "") || "sin número",
      tienda: etiquetaLimpia("tienda", fila.tienda_texto as string | null),
      delivery: cuenta.nombre,
      original,
      cliente: leido.precio,
    });
  });
  revalidatePath("/repartidor");
  return {};
}

/**
 * «El cliente pagó por adelantado» (31 dic 2026, pedido de María José; armado y apagado hasta encenderlo en Cuentas de repartidores): la foto del comprobante,
 * el monto (el total del envío) y la forma. Lunes a viernes queda «por confirmar» y le llega el aviso a Conciliación; sábado y domingo, «se valida el lunes».
 * Con «no ha caído» se puede mandar otro comprobante. Nada se entrega hasta que salga en verde (o, el fin de semana, con la foto del pago en el banco).
 */
export async function avisarPagoAdelantado(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  const modo = await modoAdelanto(supabase);
  if (!adelantoActivoPara(modo, esCuentaPrueba(cuenta))) return { error: "Todavía no se usa: mándalo al grupo de WhatsApp, como siempre." };
  if (!("adelanto_estado" in fila)) return { error: "Falta correr en Supabase la migración 1276 (pago por adelantado)." };
  if (fila.estado && fila.estado !== "RECOLECTADO") return { error: "Ese pedido ya está marcado." };
  if (tipoReparto(fila.forma_pago as string | null)) return { error: "En un cambio, retiro o complemento no se usa: pregunta a Despacho." };
  const actual = esEstadoAdelanto(fila.adelanto_estado) ? fila.adelanto_estado : null;
  if (actual && actual !== "no_cayo") return { error: actual === "confirmado" ? "Ese pago ya está confirmado: puedes entregar." : "Ya lo enviaste: espera la respuesta aquí mismo." };
  // Lo que se cobra: el total del envío o, si atención al cliente aprobó otro precio, ese.
  if (fila.precio_estado === "pendiente") return { error: "Primero espera la respuesta del precio." };
  const porCobrar = Math.round(Number(fila.precio_estado === "aprobado" && fila.precio_aprobado != null ? fila.precio_aprobado : (fila.por_cobrar ?? 0)) * 100) / 100;
  if (!(porCobrar > 0)) return { error: "Este pedido no tiene nada por cobrar." };
  const monto = leerMontoAdelanto(datos.get("monto"));
  if (monto === null) return { error: "Escribe el monto que pagó el cliente." };
  if (Math.abs(monto - porCobrar) >= 0.005) return { error: `El pago por adelantado tiene que ser por el total (${porCobrar.toFixed(2)}). Si pagó otro monto, pregunta a Despacho.` };
  const forma = datos.get("forma_adelanto");
  if (!esFormaAdelanto(forma)) return { error: "Elige cómo pagó: Yappy o transferencia." };
  if (forma === "yappy") {
    const tienda = etiquetaLimpia("tienda", fila.tienda_texto as string | null);
    const { cuentas } = await cargarCuentasPago(supabase);
    if (!formasDelPedido(tienda, { yappy: cuentas[grupoDeTienda(tienda)].yappy, usaMipos: false }).includes("yappy")) return { error: "Esta tienda no cobra por Yappy: tiene que ser transferencia." };
  }
  const f = datos.get("foto_adelanto");
  if (!(f instanceof File) || !f.size) return { error: "Sube la foto del comprobante: sin ella no se puede enviar." };
  const ext = TIPOS[f.type];
  if (!ext) return { error: "El comprobante tiene que ser una foto (JPG, PNG, WEBP, HEIC) o PDF." };
  if (f.size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
  const ruta = `${itemId}/adelanto-${crypto.randomUUID()}.${ext}`;
  const { error: eFoto } = await supabase.storage.from(BUCKET).upload(ruta, f, { contentType: f.type, upsert: false });
  if (eFoto) return { error: "No se pudo subir la foto. Revisa la señal y vuelve a probar." };
  const ahora = new Date();
  const finDeSemana = esFinDeSemana(ahora);
  // Pedido fuera del horario de Carmen (entre semana): el respaldo lo recibe de una vez.
  const respaldoYa = !finDeSemana && !enHorarioConciliacion(ahora);
  const { data: hecho, error } = await supabase
    .from("mon_despachos")
    .update({
      adelanto_estado: finDeSemana ? "fin_semana" : "por_confirmar",
      adelanto_orden_id: (fila.orden_id as string | null) ?? null,
      adelanto_monto: monto,
      adelanto_forma: forma,
      adelanto_foto: `storage:${ruta}`,
      adelanto_pedido_en: ahora.toISOString(),
      adelanto_pedido_por: cuenta.nombre,
      adelanto_de_fin_semana: finDeSemana,
      adelanto_observacion: null,
      adelanto_resuelto_por_nombre: null,
      adelanto_resuelto_en: null,
      adelanto_respaldo_en: respaldoYa ? ahora.toISOString() : null,
      adelanto_foto_banco: null,
    })
    .eq("item_id", itemId)
    .or("adelanto_estado.is.null,adelanto_estado.eq.no_cayo")
    .select("item_id");
  if (error) return { error: "No se pudo enviar. Vuelve a probar." };
  if (!hecho?.length) return { error: "Ya lo enviaste: espera la respuesta aquí mismo." };
  await registrar(
    supabase,
    itemId,
    cuenta,
    `El cliente pagó por adelantado: $${monto.toFixed(2)} por ${etiquetaFormaAdelanto(forma).toLowerCase()}, con el comprobante. ${finDeSemana ? "Fin de semana: se valida el lunes." : "Enviado a Conciliación para confirmar."}`,
  );
  if (!finDeSemana) {
    const prueba = modo === "prueba";
    after(async () => {
      const s = createServiceClient();
      const { data: o } = fila.orden_id ? await s.from("ven_ordenes").select("numero").eq("id", fila.orden_id as string).maybeSingle() : { data: null };
      // Si quedó pendiente un aviso de un comprobante anterior («no ha caído»), se quita: este es el nuevo.
      await quitarAvisoAdelanto(s, hrefAdelanto(itemId));
      await avisarAdelanto(
        s,
        { itemId, numero: String(o?.numero ?? fila.numero_pedido ?? "").replace(/^#/, "") || "sin número", tienda: etiquetaLimpia("tienda", fila.tienda_texto as string | null), delivery: cuenta.nombre, monto, forma, prueba },
        respaldoYa,
      );
    });
  }
  revalidatePath("/repartidor");
  return {};
}

type Parcial = { plan: Extract<ReturnType<typeof planParcial>, { entregados: unknown }>; cambiosFila: Record<string, unknown>; ordenes: Map<string, Record<string, unknown>> };

const estaPagado = (o: Record<string, unknown>) => {
  const pago = o as unknown as PagoDePedido;
  return /^paid$/i.test(String(pago.estado_pago ?? "")) || (!!pago.pago_anticipado_en && !!pago.acreditado_en);
};

/**
 * «Entregué solo una parte» (29 dic 2026, pedido de María José, punto 5): con los pedidos que marcó (`quedo`) y lo que dijo el cliente de cada uno de los
 * demás (`resto:<orden>`, y `fecha:<orden>` si lo recibe otro día). Lo que se cobra sale de los pedidos entregados.
 */
async function prepararParcial(supabase: Supabase, fila: Record<string, unknown>, datos: FormData): Promise<Parcial | { error: string }> {
  const ids = [...new Set([fila.orden_id as string | null, ...((fila.otras_ordenes as string[] | null) ?? [])].filter(Boolean) as string[])];
  if (ids.length < 2) return { error: "Este envío lleva un solo pedido: márcalo entregado o no entregado." };
  if (tipoReparto(fila.forma_pago as string | null)) return { error: "Un cambio, retiro o complemento se entrega completo." };
  const { data, error } = await supabase.from("ven_ordenes").select(`id, numero, unidad_id, total, cod_esperado, fin_unidades(nombre), ${COLUMNAS_PAGO}`).in("id", ids);
  if (error || (data ?? []).length !== ids.length) return { error: "No se pudieron leer los pedidos del envío. Vuelve a probar." };
  const ordenes = new Map(((data ?? []) as Record<string, unknown>[]).map((o) => [String(o.id), o]));
  const pedidos = ids.map((id) => {
    const o = ordenes.get(id)!;
    return { ordenId: id, numero: String(o.numero ?? "").replace(/^#/, ""), cobra: porCobrarDe({ total: o.total === null ? null : Number(o.total), codEsperado: o.cod_esperado === null ? null : Number(o.cod_esperado), pagado: estaPagado(o) }) };
  });
  const restos: Record<string, { motivo: unknown; fecha: unknown }> = {};
  for (const id of ids) restos[id] = { motivo: datos.get(`resto:${id}`), fecha: datos.get(`fecha:${id}`) };
  const dia = String(fila.fecha_despacho ?? "");
  const plan = planParcial(pedidos, datos.getAll("quedo").map(String), restos, dia, sumarDias(hoyPanama(), 60));
  if ("error" in plan) return plan;
  const [principal, ...otras] = plan.entregados.map((p) => p.ordenId);
  return {
    plan,
    ordenes,
    cambiosFila: { orden_id: principal, otras_ordenes: otras.length ? otras : null, numero_pedido: plan.numero, nombre: plan.numero, por_cobrar: plan.porCobrar },
  };
}

/** La fila «Por devolver a bodega» de cada pedido que el cliente no se quedó (mismo delivery y día; no se le paga aparte). null si no se pudo. */
async function crearDevueltas(supabase: Supabase, cuenta: CuentaRepartidor, fila: Record<string, unknown>, parcial: Parcial): Promise<string[] | null> {
  const ahora = new Date().toISOString();
  const grupo = await estadoGrupo(supabase, "POSPUESTO");
  const filas = parcial.plan.devueltos.map((d) => {
    const o = parcial.ordenes.get(d.pedido.ordenId)!;
    const u = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre?: string } | null;
    const motivo = motivoDevuelto(d.motivo);
    return {
      item_id: `S${crypto.randomUUID().replace(/-/g, "")}`,
      tablero_id: "sistema",
      clase: "ciudad",
      origen: "sistema",
      nombre: d.pedido.numero,
      numero_pedido: d.pedido.numero,
      orden_id: d.pedido.ordenId,
      unidad_id: o.unidad_id ?? null,
      tienda_texto: u?.nombre ? u.nombre.replace(/\s+PAN(AM[AÁ])?$/i, "").trim().toUpperCase() : (fila.tienda_texto ?? null),
      courier: fila.courier,
      estado: "POSPUESTO",
      estado_grupo: grupo,
      edo_pago: d.pedido.cobra > 0 ? "PENDIENTE" : estaPagado(o) ? "PAGADO" : null,
      por_cobrar: d.pedido.cobra,
      coste_envio: 0,
      comentario: `${motivo} · iba junto con #${parcial.plan.numero}${d.fecha ? ` · pasa al ${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)}` : ""}`,
      motivo_devolver: motivo,
      reprogramado_para: d.fecha,
      reprogramado_por_nombre: d.fecha ? cuenta.nombre : null,
      iba_con: String(fila.item_id),
      fecha_despacho: fila.fecha_despacho,
      periodo: fila.periodo ?? null,
      editado_en: ahora,
      editado_por: null,
      actualizado_monday: ahora,
      leido_en: ahora,
      marcado_desde: "panel",
      marcado_en: ahora,
    };
  });
  const { error } = await supabase.from("mon_despachos").insert(filas);
  if (error) return null;
  for (const f of filas) await registrar(supabase, f.item_id, cuenta, `No se lo quedó (iba junto con #${parcial.plan.numero}): ${f.motivo_devolver}${f.reprogramado_para ? ` · para el ${f.reprogramado_para.slice(8, 10)}/${f.reprogramado_para.slice(5, 7)}` : ""}`);
  return filas.map((f) => f.item_id);
}

/**
 * «Confirmar entrega»: ENTREGADO, PAGADO, la forma de pago y lo cobrado, con la foto del comprobante (obligatoria si no es efectivo) y su número; la
 * hora y la ubicación se guardan solas. Un pedido que el cliente ya pagó («Pagado por adelantado» y acreditado) se entrega sin cobrar: PREVIO PAGO y $0, y la
 * foto es opcional; el servidor vuelve a comprobar que está pagado.
 */
export async function entregarPedido(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta } = r;
  // «Entregué solo una parte» (29 dic 2026, punto 5): la fila queda solo con lo entregado y lo demás vuelve en su propia fila (se crea al guardar).
  const parcial = datos.get("parcial") === "1" ? await prepararParcial(supabase, r.fila, datos) : null;
  if (parcial && "error" in parcial) return parcial;
  const fila: Record<string, unknown> = parcial ? { ...r.fila, ...parcial.cambiosFila } : r.fila;
  const forma = datos.get("forma");
  const pagado = forma === "previo";
  // «El cliente pagó por adelantado» (31 dic 2026): confirmado, se entrega sin cobrar y con el comprobante que ya está; del fin de semana, con la foto del
  // pago en la app del banco del cliente. Mientras espera (o si no cayó), no se entrega de ninguna forma.
  const conAdelanto = forma === "adelanto";
  const estadoAdelanto = esEstadoAdelanto(fila.adelanto_estado) ? fila.adelanto_estado : null;
  const fotoBanco = datos.get("foto_banco");
  const traeFotoBanco = fotoBanco instanceof File && fotoBanco.size > 0;
  if (conAdelanto && !estadoAdelanto) return { error: "Este pedido no tiene pago por adelantado: elige cómo pagó el cliente." };
  if (estadoAdelanto) {
    if (!conAdelanto) return { error: bloqueoAdelanto(estadoAdelanto, false) ?? "Este pedido tiene un pago por adelantado: entrégalo con ese pago." };
    const bloqueo = bloqueoAdelanto(estadoAdelanto, traeFotoBanco);
    if (bloqueo) return { error: bloqueo };
    if (parcial) return { error: "Con pago por adelantado se entrega todo el envío." };
  }
  // Un cambio, retiro o complemento (28 dic 2026): su forma de pago en Envíos Delivery es el tipo de reparto y se queda así (con ella se le paga al
  // repartidor la tarifa de cambio y Cambios y reembolsos sabe qué fue); antes se pisaba con EFECTIVO y se pagaba como entrega. Sin nada que cobrar,
  // se entrega «sin cobro»; si cobra (el envío), cómo pagó va en el comentario.
  const tipo = tipoReparto(fila.forma_pago as string | null);
  const sinCobro = forma === "sin_cobro";
  if (sinCobro && (!tipo || Number(fila.por_cobrar ?? 0) > 0)) return { error: "Este pedido tiene cobro: elige cómo pagó el cliente." };
  // Siempre, no solo con «previo pago» (28 dic 2026): con «efectivo» y $0 se entregaba un pedido que todavía espera a Conciliación.
  const bloqueo = bloqueoPorPago(await pagoDeLaFila(supabase, fila), pagado);
  if (bloqueo) return { error: bloqueo };
  if (!pagado && !sinCobro && !conAdelanto && !esFormaPago(forma)) return { error: "Elige cómo pagó el cliente." };
  // La forma tiene que ser de las que le salen en ese pedido (28 dic 2026): Nuvo no cobra por Yappy; MiPOS solo con punto de venta y nunca en ClickSi.
  if (!pagado && !sinCobro && !conAdelanto && esFormaPago(forma)) {
    const tienda = etiquetaLimpia("tienda", fila.tienda_texto as string | null);
    const [{ cuentas }, usaMipos] = await Promise.all([cargarCuentasPago(supabase), usaMiposDe(supabase, cuenta.courier)]);
    if (!formasDelPedido(tienda, { yappy: cuentas[grupoDeTienda(tienda)].yappy, usaMipos }).includes(forma)) {
      return { error: forma === "yappy" ? "Esta tienda no cobra por Yappy: efectivo o transferencia." : forma === "mipos" ? "En este pedido no se cobra con punto de venta." : "Elige cómo pagó el cliente." };
    }
  }
  const t = pagado || sinCobro ? "0" : conAdelanto ? String(fila.adelanto_monto ?? "") : String(datos.get("monto") ?? "").trim().replace(/[$\s,]/g, "");
  const monto = t ? Number(t) : NaN;
  if (!Number.isFinite(monto) || monto < 0 || monto > 100_000) return { error: "Escribe el monto cobrado." };
  // El comentario del repartidor (25 nov 2026: en lugar del número de comprobante, y también en efectivo).
  const escritoRepartidor = String(datos.get("comentario") ?? "").replace(/\s+/g, " ").trim().slice(0, 480);
  // La propina (28 dic 2026, pedido de María José): va al comentario como «$2 PROPINA», como la anotan hoy en Monday; Control de envíos la suma sola.
  const propinaCruda = String(datos.get("propina") ?? "").trim().replace(/[$\s]/g, "").replace(",", ".");
  const propina = propinaCruda ? Number(propinaCruda) : 0;
  if (!Number.isFinite(propina) || propina < 0 || propina > 100) return { error: "Revisa la propina (de $0 a $100)." };
  const notaAdelanto = conAdelanto ? (estadoAdelanto === "fin_semana" ? "PAGO POR ADELANTADO (fin de semana: se valida el lunes; foto del pago en el banco)" : `PAGO POR ADELANTADO confirmado${fila.adelanto_resuelto_por_nombre ? ` por ${fila.adelanto_resuelto_por_nombre}` : ""}`) : "";
  const escrito = [notaAdelanto, escritoRepartidor, propina > 0 ? `$${(Math.round(propina * 100) / 100).toFixed(2).replace(/\.00$/, "")} PROPINA` : ""].filter(Boolean).join(" · ") || null;
  // El comprobante es de esta entrega (31 dic 2026): las fotos que la fila ya traía de Monday no cuentan; solo si se corrige algo ya entregado desde aquí.
  const traeFoto = datos.getAll("foto").some((a) => a instanceof File && a.size > 0);
  const yaTiene = fila.estado === "ENTREGADO" && ((fila.comprobantes as string[] | null) ?? []).length > 0;
  if (!pagado && !sinCobro && !conAdelanto && forma !== "efectivo" && !traeFoto && !yaTiene) return { error: "Toma la foto del comprobante: sin ella no se puede confirmar." };
  // Cambio o retiro (29 dic 2026, App 6): «¿Te lo entregó?». Sí, con la foto del producto anterior (lo protege); no, con el motivo.
  const recoge = (tipo === "CAMBIO" || tipo === "RETIRO") && "recogido" in fila;
  const recogido = recoge ? leerRecogido(datos.get("recogido"), datos.get("motivo_recogido"), datos.get("otro_recogido")) : null;
  if (recogido && "error" in recogido) return recogido;
  let fotoRecogido: string | null = null;
  if (recogido?.recogido === "si") {
    const f = datos.get("foto_recogido");
    if (!(f instanceof File) || !f.size) return { error: "Toma la foto del producto que recogiste." };
    const ext = TIPOS[f.type];
    if (!ext || ext === "pdf") return { error: "La foto del producto tiene que ser JPG, PNG, WEBP o HEIC." };
    if (f.size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
    const ruta = `${itemId}/recogido-${crypto.randomUUID()}.${ext}`;
    const { error: eFoto } = await supabase.storage.from(BUCKET).upload(ruta, f, { contentType: f.type, upsert: false });
    if (eFoto) return { error: "No se pudo subir la foto. Revisa la señal y vuelve a probar." };
    fotoRecogido = `storage:${ruta}`;
  }
  const fotos = await subirFotos(supabase, itemId, (fila.comprobantes as string[] | null) ?? [], datos);
  if ("error" in fotos) return fotos;
  if (fotoRecogido) fotos.lista = [...fotos.lista, fotoRecogido].slice(-10);
  // El comprobante del pago por adelantado ya estaba: va con la entrega (y, el fin de semana, la foto del pago en el banco del cliente).
  if (conAdelanto) {
    let banco: string | null = null;
    if (traeFotoBanco) {
      const ext = TIPOS[(fotoBanco as File).type];
      if (!ext || ext === "pdf") return { error: "La foto del pago en el banco tiene que ser JPG, PNG, WEBP o HEIC." };
      if ((fotoBanco as File).size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
      const ruta = `${itemId}/banco-${crypto.randomUUID()}.${ext}`;
      const { error: eFoto } = await supabase.storage.from(BUCKET).upload(ruta, fotoBanco as File, { contentType: (fotoBanco as File).type, upsert: false });
      if (eFoto) return { error: "No se pudo subir la foto. Revisa la señal y vuelve a probar." };
      banco = `storage:${ruta}`;
      await supabase.from("mon_despachos").update({ adelanto_foto_banco: banco }).eq("item_id", itemId);
    }
    fotos.lista = [...new Set([...fotos.lista, fila.adelanto_foto as string | null, banco].filter((x): x is string => !!x))].slice(-10);
  }
  const devueltas = parcial ? await crearDevueltas(supabase, cuenta, r.fila, parcial) : [];
  if (parcial && devueltas === null) return { error: "No se pudo guardar lo que no se entregó. Vuelve a probar." };
  const comoPago = pagado ? PREVIO_PAGO : sinCobro ? null : conAdelanto ? etiquetaFormaAdelanto(fila.adelanto_forma as string | null) : FORMAS_PAGO.find((f) => f.id === forma)!.etiqueta;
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
      ...(parcial ? { ...parcial.cambiosFila, entrega_parcial: "por_revisar" } : {}),
      ...(recogido && !("error" in recogido)
        ? {
            recogido: recogido.recogido,
            recogido_motivo: recogido.motivo,
            recogido_foto: fotoRecogido,
            recogido_en: new Date().toISOString(),
            // No le entregó nada: Despacho no tiene qué recibir (ficha E, responde el cliente).
            ...(recogido.recogido === "no" && "retiro_recibido" in fila ? { retiro_recibido: "no_vino", retiro_motivo: motivoNoRecogidoDespacho(recogido.motivo), retiro_en: new Date().toISOString() } : {}),
          }
        : {}),
    })
    .eq("item_id", itemId);
  if (error) {
    // Lo que no se entregó se había creado antes: se archiva para que no quede suelto.
    if (devueltas?.length) await supabase.from("mon_despachos").update({ archivado_en: new Date().toISOString(), orden_id: null }).in("item_id", devueltas);
    return { error: "No se pudo guardar. Vuelve a probar." };
  }
  copiarAMonday(fila, cuenta, [
    ["estado", "ENTREGADO"],
    ["edo_pago", "PAGADO"],
    ["forma_pago", etiqueta],
    ["cobrado", Math.round(monto * 100) / 100],
    ...(comentario ? ([["comentario", comentario]] as [string, string][]) : []),
  ]);
  if (parcial) {
    const vuelven = parcial.plan.devueltos.map((d) => `#${d.pedido.numero} (${motivoDevuelto(d.motivo)}${d.fecha ? `, para el ${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)}` : ""})`).join(", ");
    await registrar(supabase, itemId, cuenta, `Entregado en parte: se quedó con ${parcial.plan.numero}; vuelve${parcial.plan.devueltos.length === 1 ? "" : "n"} ${vuelven}. Entregado, por revisar.`);
  }
  await registrar(supabase, itemId, cuenta, `Entregado · ${etiqueta} · $${monto.toFixed(2)}${comentario ? ` · ${comentario}` : ""}${fotos.nuevas ? ` · ${fotos.nuevas} foto${fotos.nuevas === 1 ? "" : "s"}` : ""}`);
  if (recogido && !("error" in recogido)) {
    const linea = recogido.recogido === "si" ? "Recogió el producto anterior (con foto)" : `El cliente no le entregó el producto anterior: ${recogido.motivo}. Atención al cliente lo contacta`;
    await registrar(supabase, itemId, cuenta, linea);
    const { data: caso } = await supabase.from("mon_postventa").select("item_id").eq("despacho_item_id", itemId).limit(1).maybeSingle();
    if (caso) await registrarCaso(supabase, String(caso.item_id), { id: null, nombre: quien(cuenta) }, `Envíos Delivery: ${linea}.`).catch(() => null);
  }
  // Un reparto de Cambios y reembolsos entregado pasa su solicitud a Hecho (como en el tablero). Si el cliente no entregó el producto, sigue abierta.
  if (recogido?.recogido !== "no") await hechoDesdeDespacho(supabase, itemId, { id: null, nombre: quien(cuenta) }).catch(() => null);
  actualizarPedidosDespues(cuenta);
  if (fila.precio_estado === "pendiente") after(() => quitarAvisoPrecio(createServiceClient(), itemId));
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

/**
 * «Por devolver a bodega» (POSPUESTO) o «Fallido»: el motivo (de la lista) y el comentario; un fallido lleva evidencia (sin ella no se paga el envío).
 * Con «Reprogramó» y su fecha, o «Fuera de mi ruta», el pedido vuelve a bodega y pasa a Envíos Delivery › Reprogramados (29 dic 2026): ya no se crea
 * la fila del día nuevo; Despacho lo saca a ruta ese día con el delivery que elija.
 */
export async function noEntregarPedido(itemId: string, datos: FormData): Promise<Resultado> {
  const r = await filaDelRepartidor(itemId);
  if ("error" in r) return r;
  const { supabase, cuenta, fila } = r;
  const tipo = datos.get("tipo") === "FALLIDO" ? "FALLIDO" : "POSPUESTO";
  const motivo = String(datos.get("motivo") ?? "");
  // «Por devolver a bodega» (POSPUESTO por dentro, 29 dic 2026) tiene sus motivos; se aceptan también los de antes (una app sin actualizar).
  const deRetiro = tipo === "FALLIDO" && tipoReparto(fila.forma_pago as string | null) === "RETIRO" && (MOTIVOS_RETIRO as readonly string[]).includes(motivo);
  if (!deRetiro && !(MOTIVOS as readonly string[]).includes(motivo) && !(tipo === "POSPUESTO" && (MOTIVOS_DEVOLVER as readonly string[]).includes(motivo))) return { error: "Elige el motivo." };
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
  // En un cambio o retiro, lo que había que retirar o entregar se queda (31 dic 2026): si sale otro día, el delivery lo necesita.
  const comentarioFila = [texto, instruccionesQueSeQuedan(fila.forma_pago as string | null, fila.comentario as string | null)].filter(Boolean).join(" · ").slice(0, 1000);
  const cambio = {
    ...sello(),
    ...ubicacion(datos),
    estado: tipo,
    estado_grupo: await estadoGrupo(supabase, tipo),
    comentario: comentarioFila,
    comprobantes: fotos.lista,
    reprogramado_para: tipo === "POSPUESTO" && !sinFecha ? fecha : null,
    ...sinCobro,
  };
  // Reprogramados (29 dic 2026, migración 1251): el motivo y quién lo reprogramó. Sin la migración se guarda lo de siempre.
  const reprogramados = { motivo_devolver: motivo, reprogramado_por_nombre: tipo === "POSPUESTO" && !sinFecha ? cuenta.nombre : null, reprogramado_courier: null, reprogramado_horario: null };
  let { error } = await supabase.from("mon_despachos").update({ ...cambio, ...reprogramados }).eq("item_id", itemId);
  if (error && /motivo_devolver|reprogramado_por_nombre|reprogramado_courier|reprogramado_horario/.test(error.message)) ({ error } = await supabase.from("mon_despachos").update(cambio).eq("item_id", itemId));
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  copiarAMonday(fila, cuenta, [
    ["estado", tipo],
    ["comentario", comentarioFila],
    ...(corrige
      ? ([["cobrado", null], ["edo_pago", (sinCobro as { edo_pago?: string | null }).edo_pago ?? null], ...(formaViaje ? [] : [["forma_pago", null]])] as [string, string | number | null][])
      : []),
  ]);
  await registrar(supabase, itemId, cuenta, `${tipo === "POSPUESTO" ? "Por devolver a bodega" : "Fallido"}: ${texto}${fotos.nuevas ? ` · ${fotos.nuevas} foto${fotos.nuevas === 1 ? "" : "s"}` : ""}`);
  // Con fecha nueva ya no se crea la fila de ese día (29 dic 2026): el pedido vuelve a bodega y sale desde Envíos Delivery › Reprogramados.
  actualizarPedidosDespues(cuenta);
  if (fila.precio_estado === "pendiente") after(() => quitarAvisoPrecio(createServiceClient(), itemId));
  for (const p of RUTAS) revalidatePath(p);
  return {};
}

/**
 * Una llamada al cliente (4 dic 2026, «Planear mi día»): qué dijo. «Me espera» lleva la franja (o la hora exacta); «No contestó» vuelve a salir para
 * llamar en media hora. No cambia el estado del pedido: con «Pide otro día» la app llama después a `noEntregarPedido` con la fecha, y «No lo pidió» se marca Fallido.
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

/** La carga del cierre: con varias (Ciudad y Zona 5), la que dice la app, que tiene que ser suya; una app sin actualizar no la dice y no se adivina. */
async function cuentaDeCarga(supabase: Supabase, deSesion: CuentaRepartidor, dia: string, datos: FormData): Promise<{ cuenta: CuentaRepartidor } | { error: string }> {
  if (deSesion.couriers.length <= 1) return { cuenta: deSesion };
  const { fichas } = await cargarFichas(supabase, deSesion, dia, null).catch(() => ({ fichas: null }));
  if (!fichas) return { error: "No se pudieron leer tus pedidos. Vuelve a probar." };
  const pedida = String(datos.get("ficha") ?? "");
  const ficha = fichas.length === 1 && !pedida ? fichas[0] : fichas.find((f) => f.courier === pedida);
  if (fichas.length && !ficha) return { error: "Cierra la app, vuelve a abrirla y envía el cierre de cada carga por separado." };
  return { cuenta: ficha ? cuentaDeFicha(deSesion, ficha.courier) : deSesion };
}

/**
 * La foto de un depósito, apenas se elige (31 dic 2026, pedido de María José: al salir de la pantalla se perdían). Queda guardada antes de enviar el cierre y,
 * si el cierre ya se había enviado, también en él. Sin foto nueva, solo cambia «Hice un solo depósito» de la que ya está.
 */
export async function guardarDeposito(dia: string, datos: FormData): Promise<Resultado> {
  const deSesion = await conCuenta();
  if (!deSesion) return SIN_SESION;
  if (enPractica(deSesion, hoyPanama())) return { error: AVISO_PRACTICA };
  if (await frenado(deSesion)) return { error: DEMASIADAS_ACCIONES };
  if (!esDia(dia) || !puedeMarcar(dia, hoyPanama())) return { error: "Ese día ya no se puede cambiar desde el panel." };
  const supabase = createServiceClient();
  const deCarga = await cuentaDeCarga(supabase, deSesion, dia, datos);
  if ("error" in deCarga) return deCarga;
  const { cuenta } = deCarga;
  const ruta = await cargarRuta(supabase, cuenta, dia);
  if (ruta.cierre?.estado === "validado") return { error: "Soporte ya validó este cierre." };
  const tienda = String(datos.get("tienda") ?? "");
  const tiendas = ruta.resumen.efectivo.map((e) => e.tienda);
  if (!tiendas.includes(tienda)) return { error: "Esa tienda no tiene efectivo por depositar ese día." };
  const [primera, segunda] = TIENDAS_DEPOSITO_JUNTO as readonly string[];
  const junto = datos.get("junto") === "1" && tienda === primera && tiendas.includes(segunda);
  const carpeta = carpetaDepositos(cuenta.id, dia, cuenta.courier);
  const archivo = datos.get("foto");
  let guardado: string;
  if (archivo instanceof File && archivo.size > 0) {
    const ext = TIPOS[archivo.type];
    if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
    if (archivo.size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
    guardado = `${carpeta}/${nombreDeposito(tienda, junto, Date.now(), ext)}`;
    const { error } = await supabase.storage.from(BUCKET).upload(guardado, archivo, { contentType: archivo.type, upsert: false });
    if (error) return { error: "No se pudo subir la foto del depósito. Revisa la señal y vuelve a probar." };
  } else {
    const ya = (await depositosGuardados(supabase, cuenta, dia, [tienda], ruta.cierre, false))[0];
    if (!ya || ya.junto === junto) return {};
    const viejo = ya.archivo.replace(/^storage:/, "");
    guardado = `${carpeta}/${nombreDeposito(tienda, junto, Date.now(), viejo.split(".").at(-1) ?? "jpg")}`;
    const { error } = await supabase.storage.from(BUCKET).copy(viejo, guardado);
    if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  }
  if (ruta.cierre) {
    const nuevo = `storage:${guardado}`;
    const depositos = ruta.cierre.depositos.map((d) => {
      if (d.tienda === tienda) return { tienda: d.tienda, monto: d.monto, archivo: nuevo, ...(junto ? { junto: true } : {}) };
      if (tienda === primera && d.tienda === segunda) return junto ? { tienda: d.tienda, monto: d.monto, archivo: nuevo, junto: true } : { tienda: d.tienda, monto: d.monto, archivo: d.junto ? null : d.archivo };
      return d;
    });
    const { error } = await supabase.from("despacho_cierres").update({ depositos }).eq("id", ruta.cierre.id).neq("estado", "validado");
    if (error) return { error: "La foto se guardó, pero no se pudo poner en el cierre: vuelve a enviarlo." };
  }
  for (const p of [...RUTAS, "/repartidor/cierre"]) revalidatePath(p);
  return {};
}

/**
 * «Enviar cierre a Soporte»: el resumen del día lo arma el servidor con las filas (no el navegador). No se envía con pedidos en ruta; cada tienda con
 * efectivo puede llevar la foto de su depósito. Si Soporte lo devolvió, se vuelve a enviar; uno validado ya no se cambia.
 */
export async function enviarCierre(dia: string, datos: FormData): Promise<Resultado> {
  const deSesion = await conCuenta();
  if (!deSesion) return SIN_SESION;
  if (enPractica(deSesion, hoyPanama())) return { error: AVISO_PRACTICA };
  if (await frenado(deSesion)) return { error: DEMASIADAS_ACCIONES };
  if (!esDia(dia) || !puedeMarcar(dia, hoyPanama())) return { error: "Ese día ya no se puede cerrar desde el panel." };
  const supabase = createServiceClient();
  // Con varias cargas (Deimibel: Ciudad y Zona 5), un cierre por cada una (30 dic 2026).
  const deCarga = await cuentaDeCarga(supabase, deSesion, dia, datos);
  if ("error" in deCarga) return deCarga;
  const { cuenta } = deCarga;
  const ruta = await cargarRuta(supabase, cuenta, dia);
  if (ruta.faltaMigracion) return { error: "Falta correr en Supabase la migración 0362 (panel del repartidor)." };
  if (!ruta.pedidos.length) return { error: "No tienes pedidos ese día." };
  if (ruta.resumen.enRuta > 0) return { error: `Todavía tienes ${ruta.resumen.enRuta} pedido${ruta.resumen.enRuta === 1 ? "" : "s"} en ruta.` };
  if (ruta.cierre?.estado === "validado") return { error: "Soporte ya validó este cierre." };
  const depositos: { tienda: string; monto: number; archivo: string | null; junto?: boolean }[] = [];
  // Oferfy y Kenku en un solo depósito (28 dic 2026, pedido de María José: van a la misma cuenta): una foto, la de Oferfy, vale para las dos.
  const tiendasJunto = TIENDAS_DEPOSITO_JUNTO as readonly string[];
  const junto = datos.get("junto") === "1" && tiendasJunto.every((t) => ruta.resumen.efectivo.some((e) => e.tienda === t));
  const guardados = await depositosGuardados(supabase, cuenta, dia, ruta.resumen.efectivo.map((e) => e.tienda), ruta.cierre, false);
  const efectivo = [...ruta.resumen.efectivo].sort((a, b) => Number(junto && b.tienda === tiendasJunto[0]) - Number(junto && a.tienda === tiendasJunto[0]));
  for (const e of efectivo) {
    if (junto && e.tienda === tiendasJunto[1]) {
      depositos.push({ tienda: e.tienda, monto: e.monto, archivo: depositos.find((d) => d.tienda === tiendasJunto[0])?.archivo ?? null, junto: true });
      continue;
    }
    const archivo = datos.get(`deposito:${e.tienda}`);
    let guardado = guardados.find((d) => d.tienda === e.tienda)?.archivo ?? null;
    if (archivo instanceof File && archivo.size > 0) {
      const ext = TIPOS[archivo.type];
      if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
      if (archivo.size > 10 * 1024 * 1024) return { error: "Una foto pasa de 10 MB." };
      const rutaArchivo = `${carpetaDepositos(cuenta.id, dia, cuenta.courier)}/${nombreDeposito(e.tienda, junto && e.tienda === tiendasJunto[0], Date.now(), ext)}`;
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
