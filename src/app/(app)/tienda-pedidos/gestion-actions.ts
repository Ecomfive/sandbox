"use server";

import { avisarRepartidor } from "@/lib/despacho/avisos-repartidor-servidor";
import { revalidatePath } from "next/cache";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { contradiceEntrega } from "@/lib/tienda/estado-entrega";
import { entregasDeOrdenes, guiasDeOrdenes } from "@/lib/tienda/entregas-monday";
import { pedirIA } from "@/lib/publicaciones/ia/proveedor";
import { DEMASIADAS_ACCIONES, LIMITES, claveLimite } from "@/lib/seguridad/limite-reglas";
import { limitar } from "@/lib/seguridad/limite";
import { cambiaDireccion, leerOrdenarDireccion, pedidoOrdenarDireccion, type DireccionOrdenada } from "@/lib/tienda/ordenar-direccion";
import {
  DireccionRechazada,
  cambiarDireccionEnShopify,
  cambiarTelefonoEnShopify,
  anularEnShopify,
  pedidoEnShopify,
  cambiarEtiquetasEnShopify,
  cargarGuiaEnShopify,
  liberarEsperaEnShopify,
  marcarEntregadoEnShopify,
  marcarPagadoEnShopify,
  marcarPreparadoEnShopify,
  ponerDireccionEnNotaShopify,
  cambiarNotaEnShopify,
  leerNotaEnShopify,
  NotaCambiada,
  ponerEnEsperaEnShopify,
  retenerPorPagoEnShopify,
  quitarEntregadoEnShopify,
  quitarPreparadoEnShopify,
} from "@/lib/tienda/escribir-shopify";
import { direccionParaNota, lineaCambioDireccion } from "@/lib/tienda/direccion-nota";
import { guiaPorWhatsapp } from "@/lib/tienda/guia-cliente";
import { textoCambio } from "@/lib/tienda/etiquetas-shopify";
import { MOTIVOS_ANULACION, MODULOS_FINANZAS, ETIQUETA_ACREDITADO, ETIQUETA_ANULADO, ETIQUETA_NO_ACREDITADO, anuladoPorEtiqueta, cerradoPorFinanzas, confirmadoAtc, entregaManual, entregaReciente, etiquetasAlAcreditar, etiquetasAlPagar, pagoSinAcreditar, motivoAtc, planDeshacerAnular, planDeshacerConfirmar, leerDireccion, leerGuia, lineaCronologia, lineaPaso, lineaSinEsperaLevantada, planAtc, planLevantarEspera, type AccionAtc, type PasoAtc, entregadoManualEscribeEnShopify } from "@/lib/tienda/gestion-atc";
import { etiquetasDe, mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { appDeTienda, type AppTienda } from "@/lib/tienda/shopify-app";
import { listarEnShopify } from "@/lib/tienda/comprobantes-shopify";
import { registrarComprobantesDeAsesor } from "@/lib/conciliacion/adelantados";
import { tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { avisarAConciliacion, liberarAdelantado } from "@/lib/tienda/adelantado-servidor";
import { anotarCambio } from "@/lib/reporteria/anotar";
import { bloqueoAlMarcar, bloqueoAlQuitar, codAlQuitar, EN_ESPERA_DE_PAGO, esperaPago, MODULO_CONCILIA, modulosQueAcreditan, PAIS_ADELANTADO, SOLO_CONCILIACION, type PedidoParaMarcar, pagoConfirmado } from "@/lib/tienda/pago-anticipado";
import { conNovedad, MENSAJE_CANCELAR_PREPARADO } from "@/lib/tienda/gestion-atc";
import { hoyPanama, leerFechaProgramada, lineaProgramado } from "@/lib/tienda/programados";
import { chatsQueNombran, descartarChats } from "@/lib/tienda/chats-pedido";
import { conTelefonoAnterior } from "@/lib/tienda/otros-chats";
import { leerChat } from "@/lib/tienda/chat-tienda-datos";
import { telefonoCompleto } from "@/lib/tienda/por-atender";
import { telefonoDeTexto } from "@/lib/tienda/telefono-visible";
import { normalizarTelefono, type PaisOp } from "@/lib/ventas/operacion";
import { ESTADO_DE_FASE, type Fase } from "@/lib/ventas/ciclo";
import { leerNotaNueva, lineaCambioNota, normalizarNota } from "@/lib/tienda/nota-shopify";
import { cerrarProgramado, guardarProgramado } from "@/lib/tienda/programados-datos";
import { leerDireccionCR, textoDireccionCR, type DireccionCR } from "@/lib/tienda/direccion-cr";
import { herramientaIcomfly } from "@/lib/tienda/icomfly";
import { errorDeIcomfly, estadoDeIcomfly, idPedidoIcomfly } from "@/lib/tienda/estado-icomfly";
import { anotarFalloDeMetodo, cambiarMetodoDePagoEnIcomfly } from "@/lib/tienda/pago-icomfly-servidor";
import { cargarMotivosExtra } from "@/lib/tienda/motivos-datos";
import { MAX_MOTIVOS_PROPIOS, motivosCon, normalizarMotivoNuevo, type MotivoExtra } from "@/lib/tienda/motivos-extra";

// Gestión de tienda › ficha del pedido: el recorrido del manual ATC (24 nov 2026, pedido de Hernán: «el trabajo de los asesores se va a llevar desde el
// sistema para modificar en Shopify»).
//  - `gestionarPedidoAtc`: Confirmar (pone la zona y levanta la espera), Novedad (quita la zona) y Anular (anula en Shopify, deja la zona, UN motivo).
//  - `pasoPedidoAtc`: cargar la guía (con el correo de seguimiento al cliente), marcar entregado (solo en el sistema), y acreditado + pagado (solo
//    Finanzas, que además marca «Entregado» en Shopify si el pedido ya está entregado).
// Primero Shopify; solo si lo aceptó cambia en el sistema, queda en el historial (de ahí el panel de Asesores) y deja su línea en la cronología del pedido
// (Notas del equipo), que reemplaza al Sheet. Las reglas están en src/lib/tienda/gestion-atc.ts.

const MODULOS_ASESORA = ["tienda-pedidos", "tienda-confirmacion"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCIONES: AccionAtc[] = ["confirmar", "novedad", "anular"];
const PASOS: PasoAtc[] = ["levantar_espera", "guia", "preparado", "deshacer_preparado", "entregado", "deshacer_entregado", "acreditar", "reportar_pago", "deshacer_reportar_pago", "pago_adelantado", "deshacer_pago_adelantado", "deshacer_confirmar", "deshacer_anular"];

export type ResultadoGestion = { ok: true; etiquetas: string[]; texto: string; aviso?: string } | { error: string };

const edita = (u: UsuarioActual, modulos: string[]) => modulos.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
const limpiarNota = (n: unknown) => (typeof n === "string" ? n.replace(/\s+/g, " ").trim().slice(0, 500) : "");

interface Contexto {
  usuario: UsuarioActual;
  orden: {
    id: string;
    numero: string;
    fecha: string;
    etiquetas: string[];
    estadoEntrega: string | null;
    estadoPago: string | null;
    fase: string | null;
    congelada: boolean;
    entregadaEn: string | null;
    shopifyEntregadoEn: string | null;
    pagoAnticipadoEn: string | null;
    acreditadoEn: string | null;
  };
  /** La tienda en Finanzas (`fin_unidades`): la de los programados. */
  unidadId: string | null;
  /** Su nombre en Finanzas. */
  unidad: string;
  tienda: string;
  tiendaId: string;
  codigoPais: string;
  paisNombre: string;
  app: AppTienda;
}

/** El pedido, su tienda y la app de Shopify, con los controles de siempre (sus tiendas, tienda conectada y con «Escribir en Shopify»). */
async function cargarContexto(ordenId: string, modulos: string[]): Promise<Contexto | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario, modulos)) return { error: "No tienes permiso para este paso del pedido." };
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, fecha, etiquetas, estado_entrega, estado_pago, fase, congelada, entregada_en, shopify_entregado_en, pago_anticipado_en, acreditado_en, unidad_id, fin_unidades(nombre, pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." };
  const [{ data: tiendas, error: eT }, { data: pais }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, estado, escribe_shopify").eq("pais_id", unidad.pais_id),
    supabase.from("paises").select("codigo, nombre").eq("id", unidad.pais_id).maybeSingle(),
  ]);
  if (eT) return { error: "No se pudo leer la tienda." };
  // Y solo en sus países: alguien limitado a Costa Rica no anula ni cambia pedidos de Panamá (revisión semanal de seguridad, 30 nov 2026).
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, (pais?.codigo as string | undefined) ?? null)) return { error: "No se encontró el pedido." };
  const tienda = (tiendas ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre));
  if (!tienda || tienda.estado !== "conectada") return { error: "La tienda de este pedido no está conectada a Shopify." };
  if (!tienda.escribe_shopify) return { error: `${tienda.nombre} todavía no tiene encendido «Escribir en Shopify» (lo enciende un administrador en Tiendas Shopify).` };
  const app = await appDeTienda(tienda.nombre as string);
  if (!app) return { error: `Faltan las claves de ${tienda.nombre} en Vercel.` };
  return {
    usuario,
    orden: {
      id: o.id as string,
      numero: String(o.numero ?? ""),
      fecha: String(o.fecha ?? ""),
      etiquetas: etiquetasDe(o.etiquetas as string | null),
      estadoEntrega: (o.estado_entrega as string | null) ?? null,
      estadoPago: (o.estado_pago as string | null) ?? null,
      fase: (o.fase as string | null) ?? null,
      congelada: o.congelada === true,
      entregadaEn: (o.entregada_en as string | null) ?? null,
      shopifyEntregadoEn: (o.shopify_entregado_en as string | null) ?? null,
      pagoAnticipadoEn: (o.pago_anticipado_en as string | null) ?? null,
      acreditadoEn: (o.acreditado_en as string | null) ?? null,
    },
    unidadId: (o.unidad_id as string | null) ?? null,
    unidad: unidad.nombre,
    tienda: tienda.nombre as string,
    tiendaId: tienda.id as string,
    codigoPais: String(pais?.codigo ?? "PA"),
    paisNombre: String(pais?.nombre ?? "Panamá"),
    app,
  };
}

/** Pagado por adelantado y sin acreditar (27 dic 2026): nada de lo que hace el asesor lo manda a despacho. Con las etiquetas que tenga el contexto en ese momento. */
const enEspera = (ctx: Contexto) => esperaPago({ estado_pago: ctx.orden.estadoPago, pago_anticipado_en: ctx.orden.pagoAnticipadoEn, acreditado_en: ctx.orden.acreditadoEn, etiquetas: ctx.orden.etiquetas });

/** Guarda lo que quedó en Shopify, el evento del historial (para Asesores), la línea de la cronología y la auditoría. */
/**
 * Guarda lo que quedó en Shopify, el evento del historial, la línea de la cronología y la auditoría, todo a la vez (5 dic 2026, las asesoras: «tarda
 * mucho en confirmar»; antes era uno tras otro). No re-arma las pantallas: la que llamó refresca sola (`router.refresh()`) sin hacer esperar a la asesora.
 */
/**
 * Para cambiar etiquetas valen las que tiene Shopify ahora, no la copia del sistema (22 dic 2026): con la copia atrasada, quitar una etiqueta no llegaba a Shopify
 * y aun así decía que sí.
 */
async function conEtiquetasDeShopify(ctx: Contexto): Promise<{ id: string; tags: string[] }> {
  const pedido = await pedidoEnShopify(ctx.app, ctx.orden.numero);
  ctx.orden.etiquetas = pedido.tags.map((t) => t.trim()).filter(Boolean);
  return pedido;
}

async function registrar(ctx: Contexto, final: string[], linea: string, accion: string, cambios: Record<string, unknown> = {}) {
  const supabase = createServiceClient();
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  const antes = ctx.orden.etiquetas;
  const agregadas = final.filter((e) => !antes.some((h) => h.toLowerCase() === e.toLowerCase()));
  const quitadas = antes.filter((h) => !final.some((e) => e.toLowerCase() === h.toLowerCase()));
  const evento = async () => {
    if (!agregadas.length && !quitadas.length) return;
    const fila = { orden_id: ctx.orden.id, tipo: "etiqueta", detalle: textoCambio(agregadas, quitadas), usuario: quien };
    const { error: eE } = await supabase.from("ven_orden_eventos").insert({ ...fila, usuario_id: ctx.usuario.id, agregadas, quitadas });
    if (eE) {
      const { error: e2 } = await supabase.from("ven_orden_eventos").insert(fila);
      if (e2) await supabase.from("ven_orden_eventos").insert({ ...fila, tipo: "nota" });
    }
  };
  await Promise.all([
    supabase.from("ven_ordenes").update({ etiquetas: final.join(", "), ...cambios }).eq("id", ctx.orden.id),
    evento(),
    supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: linea, autor: quien }),
    registrarAuditoria({ accion: `atc_${accion}`, entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: ${linea}`.slice(0, 500) }),
  ]);
}

/**
 * Los motivos de anulación que se suman a los del manual (12 dic 2026): los que el equipo creó y las etiquetas «MOT-…» que ya están en pedidos de Shopify.
 * Es una lectura (va por `/api/lecturas`); quien no edita Pedidos ni Confirmación recibe la lista vacía.
 */
export async function motivosDeAnulacion(): Promise<MotivoExtra[]> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario, MODULOS_ASESORA)) return [];
  return cargarMotivosExtra(createServiceClient());
}

/**
 * Crea un motivo de anulación nuevo (12 dic 2026, pedido de Jhokser): para cuando ninguno de los del manual coincide con la cancelación. Queda para todo el equipo;
 * en Shopify la etiqueta aparece al cancelar un pedido con él (Shopify no guarda una lista de etiquetas). Si ya existe, lo devuelve para que se elija.
 */
export async function crearMotivoAnulacion(nombre: unknown, cuando: unknown): Promise<{ ok: true; motivo: MotivoExtra } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario, MODULOS_ASESORA)) return { error: "No tienes permiso para crear motivos." };
  const n = normalizarMotivoNuevo(nombre);
  if ("error" in n) return n;
  const descripcion = typeof cuando === "string" ? cuando.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  if (descripcion.length < 5) return { error: "Escribe cuándo se usa este motivo (al menos 5 letras): así el resto del equipo sabe cuándo elegirlo." };
  if (MOTIVOS_ANULACION.some((m) => m.etiqueta.toLowerCase() === n.etiqueta.toLowerCase())) return { error: `${n.etiqueta} ya es un motivo del manual: elígelo de la lista.` };
  const supabase = createServiceClient();
  const existentes = await cargarMotivosExtra(supabase);
  const ya = existentes.find((m) => m.etiqueta.toLowerCase() === n.etiqueta.toLowerCase());
  if (ya) return { ok: true, motivo: ya };
  if (existentes.filter((m) => m.origen === "sistema").length >= MAX_MOTIVOS_PROPIOS) return { error: `Ya hay ${MAX_MOTIVOS_PROPIOS} motivos propios: usa uno de la lista.` };
  const por = (usuario.nombre || usuario.email || "").trim() || null;
  const { error } = await supabase.from("tienda_motivos_anulacion").insert({ etiqueta: n.etiqueta, cuando: descripcion, creado_por: usuario.id, creado_por_nombre: por });
  if (error) return { error: /tienda_motivos_anulacion/.test(error.message) ? "Falta correr la migración 0391 (motivos de anulación) en Supabase." : "No se pudo crear el motivo. Intenta de nuevo." };
  await registrarAuditoria({ accion: "crear_motivo_anulacion", entidad: "tienda_motivos_anulacion", detalle: `${n.etiqueta}: ${descripcion}` });
  return { ok: true, motivo: { etiqueta: n.etiqueta, cuando: descripcion, origen: "sistema", por } };
}

export async function gestionarPedidoAtc(ordenId: string, accionCruda: unknown, datosCrudos: { zona?: unknown; motivo?: unknown; nota?: unknown; fecha?: unknown }): Promise<ResultadoGestion> {
  const accion = ACCIONES.find((a) => a === accionCruda);
  if (!accion) return { error: "Acción no válida." };
  const zona = typeof datosCrudos?.zona === "string" ? datosCrudos.zona.slice(0, 40) : null;
  const motivo = typeof datosCrudos?.motivo === "string" ? datosCrudos.motivo.slice(0, 40) : null;
  const nota = limpiarNota(datosCrudos?.nota);
  // El manual: cada cambio deja una línea en la cronología diciendo por qué. Al confirmar basta la zona; la novedad y la anulación piden el porqué.
  if (accion !== "confirmar" && nota.length < 3) return { error: accion === "novedad" ? "Escribe qué pidió el cliente (por ejemplo, «consulta con su esposo, paga el viernes»)." : "Escribe por qué se anula: queda en la cronología del pedido." };
  // Novedad con fecha (30 nov 2026, «Programados»): el cliente dijo para cuándo lo quiere. Sin fecha, una novedad de siempre.
  const hoy = hoyPanama();
  const conFecha = accion === "novedad" && typeof datosCrudos?.fecha === "string" && datosCrudos.fecha.trim() !== "";
  const fecha = conFecha ? leerFechaProgramada(datosCrudos.fecha, hoy) : null;
  if (fecha && "error" in fecha) return { error: fecha.error };
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó: no se confirma, ni se pone en novedad, ni se anula." };

  let pedido: { id: string; tags: string[] };
  try {
    pedido = await conEtiquetasDeShopify(ctx);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer el pedido en Shopify." };
  }

  const rol = (ctx.usuario.rolNombre ?? "").toLowerCase().trim();
  const supervision = ["admin", "ceo"].includes(rol) || rol.includes("coordin");
  // Los motivos del manual y, para cancelar, también los que el equipo creó o puso en Shopify (12 dic 2026): se vuelven a leer aquí, no se confía en la pantalla.
  const motivos = accion === "anular" ? motivosCon(await cargarMotivosExtra(createServiceClient())) : undefined;
  const plan = planAtc(accion, ctx.orden.etiquetas, { zona, motivo, codigoPais: ctx.codigoPais, tienda: ctx.tienda, supervision, motivos });
  if ("error" in plan) return { error: plan.error };

  // Cancelar ahora también cancela en Shopify (2 dic 2026, pedido de Jhokser; el 1 dic solo ponía las etiquetas): no se puede deshacer, así que un pedido ya
  // preparado se rechaza antes de tocar nada (primero se quita el «Preparado») y quien cancela queda en la nota de Shopify.
  const quienAnula = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  if (accion === "anular") {
    if (ctx.orden.estadoEntrega === "en_transito") return { error: MENSAJE_CANCELAR_PREPARADO };
    try {
      await anularEnShopify(ctx.app, ctx.orden.numero, `${motivo ?? "sin motivo"}${nota ? ` · ${nota}` : ""} · por ${quienAnula}`);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Shopify no canceló el pedido." };
    }
  }

  let final: string[];
  let aviso: string | undefined;
  // Si Shopify no levantó la espera (al confirmar), el motivo: la cronología y el botón no deben decir que sí (16 dic 2026).
  let sinEspera: string | null = null;
  const espera = accion === "confirmar" && enEspera(ctx);
  try {
    // El pedido ya se leyó arriba: las etiquetas y la espera se hacen a la vez (5 dic 2026: antes se buscaba dos veces y todo iba en fila).
    let avisoEspera: string | undefined;
    const [r, liberada] = await Promise.all([
      cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar, pedido),
      accion === "confirmar" && !espera
        ? liberarEsperaEnShopify(ctx.app, ctx.orden.numero, pedido.id).catch((e: unknown) => {
            avisoEspera = e instanceof Error ? e.message : "Shopify no levantó la espera.";
            return true;
          })
        : Promise.resolve(true),
    ]);
    final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
    if (r.error) aviso = `Una parte no entró: ${r.error}`;
    if (avisoEspera) aviso = `${avisoEspera} Levántala en Shopify o vuelve a pulsar «Levantar espera».`;
    if (!liberada) aviso = "Si el pedido está «En espera», levántala en Shopify (falta aprobar el permiso de envíos en la app de la tienda).";
    sinEspera = avisoEspera ?? null;
    if (espera) aviso = [aviso, `Quedó confirmado, pero no sale a despacho. ${EN_ESPERA_DE_PAGO}`].filter(Boolean).join(" ");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no aceptó el cambio." };
  }

  // Anulado en Shopify: el pedido queda cancelado también aquí (no se espera a la próxima lectura), sin dinero por cobrar y con su motivo. Con Shopify ya
  // cancelado, «Deshacer cancelación» deja de ofrecerse.
  const cambios: Record<string, unknown> = accion === "anular" ? { estado_entrega: "cancelada", fase: "cancelada", cod_esperado: null, motivo_cancelacion: `Anulado desde el sistema por ${quienAnula}: ${motivo ?? ""}${nota ? ` · ${nota}` : ""}`.slice(0, 500) } : {};
  const linea =
    fecha && "fecha" in fecha
      ? lineaProgramado(fecha.fecha, nota, hoy)
      : sinEspera
        ? lineaSinEsperaLevantada(lineaCronologia(accion, { zona: plan.zona ?? zona, motivo, nota }), sinEspera)
        : lineaCronologia(accion, { zona: plan.zona ?? zona, motivo, nota });
  await registrar(ctx, final, linea, accion, cambios);
  // Programados: la fecha queda para la vista; al confirmar se recupera, al anular se pierde.
  const supabase = createServiceClient();
  if (fecha && "fecha" in fecha) {
    const e = await guardarProgramado(supabase, { ordenId: ctx.orden.id, unidadId: ctx.unidadId, fecha: fecha.fecha, dijo: nota, asesoraId: ctx.usuario.id, asesoraNombre: (ctx.usuario.nombre || ctx.usuario.email || "").trim() });
    if (e) aviso = e;
  } else if (accion === "confirmar") await cerrarProgramado(supabase, ctx.orden.id, "recuperado");
  else if (accion === "anular") await cerrarProgramado(supabase, ctx.orden.id, "perdido");
  // Si el pedido ya va hoy en la calle, le sale un aviso al delivery (29 dic 2026, App 7).
  if (accion === "anular") await avisarRepartidor(supabase, ctx.orden.id, "anulado", null, quienAnula);
  else if (fecha && "fecha" in fecha) await avisarRepartidor(supabase, ctx.orden.id, "reprogramado", `${fecha.fecha.slice(8, 10)}/${fecha.fecha.slice(5, 7)}/${fecha.fecha.slice(0, 4)}`, quienAnula);
  return { ok: true, etiquetas: final, texto: linea, ...(aviso ? { aviso } : {}) };
}

/** Por qué no se puede cambiar a mano la entrega de un pedido (congelado o de un mes ya cerrado en Finanzas); null si se puede. */
async function entregaBloqueada(ctx: Contexto): Promise<string | null> {
  if (ctx.orden.congelada) return "El pedido está congelado: su estado no se cambia.";
  const { data, error } = await createServiceClient().from("ven_cierres").select("periodo");
  if (error) return "No se pudo revisar si el mes está cerrado.";
  return (data ?? []).some((c) => String(c.periodo).slice(0, 7) === ctx.orden.fecha.slice(0, 7)) ? "El mes de este pedido ya está cerrado en Finanzas." : null;
}

/**
 * Cambia la fase del pedido en el sistema y deja su evento (así se sabe quién la movió y se puede deshacer). Solo si sigue como se leyó; devuelve el
 * error en palabras o null.
 */
async function moverFaseEntrega(ctx: Contexto, estadoAntes: string, faseDespues: string, set: Record<string, unknown>, detalle: string): Promise<string | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("ven_ordenes").update({ ...set, actualizado_en: new Date().toISOString() }).eq("id", ctx.orden.id).eq("estado_entrega", estadoAntes).select("id");
  if (error) return "No se pudo guardar: " + error.message;
  if (!data?.length) return "El pedido cambió mientras tanto: ábrelo de nuevo.";
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  const { error: eE } = await supabase.from("ven_orden_eventos").insert({ orden_id: ctx.orden.id, tipo: "fase", fase_antes: ctx.orden.fase, fase_despues: faseDespues, detalle, usuario: quien });
  if (eE) {
    await supabase.from("ven_ordenes").update({ fase: ctx.orden.fase, estado_entrega: ctx.orden.estadoEntrega, entregada_en: ctx.orden.entregadaEn }).eq("id", ctx.orden.id);
    return "No se pudo guardar en el historial: " + eE.message;
  }
  return null;
}

/**
 * «Levantar la espera» (2 dic 2026, pedido de Jhokser): la asesora revisó que la etiqueta de zona (la que pone la IA) está bien y le da el visto bueno a
 * despacho. Confirma el pedido con la zona que ya tiene (queda solo con «CONFIRMADO» y la zona) y levanta la espera en Shopify. Primero
 * Shopify; deja su línea en la cronología. Sin zona no se puede: ahí se usa «Confirmar» y se elige.
 */
async function levantarEsperaDe(ctx: Contexto, nota: string): Promise<ResultadoGestion> {
  if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó." };
  if (ctx.orden.estadoEntrega === "cancelada") return { error: "El pedido está anulado." };
  let pedido: { id: string; tags: string[] };
  try {
    pedido = await conEtiquetasDeShopify(ctx);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer el pedido en Shopify." };
  }
  if (enEspera(ctx)) return { error: EN_ESPERA_DE_PAGO };
  const plan = planLevantarEspera(ctx.orden.etiquetas, ctx.codigoPais);
  if ("error" in plan) return { error: plan.error };
  let final = ctx.orden.etiquetas;
  let aviso: string | undefined;
  let sinEspera: string | null = null;
  try {
    let avisoEspera: string | undefined;
    const [r, liberada] = await Promise.all([
      plan.agregar.length || plan.quitar.length ? cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar, pedido) : Promise.resolve(null),
      liberarEsperaEnShopify(ctx.app, ctx.orden.numero, pedido.id).catch((e: unknown) => {
        avisoEspera = e instanceof Error ? e.message : "Shopify no levantó la espera.";
        return true;
      }),
    ]);
    if (r) {
      final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
      if (r.error) aviso = `Una parte no entró: ${r.error}`;
    }
    if (avisoEspera) aviso = `${avisoEspera} Levántala en Shopify o vuelve a pulsar «Levantar espera».`;
    if (!liberada) aviso = "No se pudo levantar la espera: falta aprobar el permiso de envíos en la app de la tienda (se levanta en Shopify).";
    sinEspera = avisoEspera ?? (liberada ? null : "falta el permiso de envíos en la app de la tienda");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no aceptó el cambio." };
  }
  const lineaBase = lineaPaso("levantar_espera", { nota, zona: plan.zona });
  const linea = sinEspera ? lineaSinEsperaLevantada(lineaBase, sinEspera) : lineaBase;
  await registrar(ctx, final, linea, "levantar_espera");
  await cerrarProgramado(createServiceClient(), ctx.orden.id, "recuperado");
  return { ok: true, etiquetas: final, texto: linea, ...(aviso ? { aviso } : {}) };
}

export type ResultadoLevantarVarios = { resultados: { id: string; numero: string; ok: boolean; texto: string }[] } | { error: string };

/** Hasta cuántos pedidos se levantan en una sola llamada (cada uno son 3 o 4 pedidos a Shopify): la pantalla los manda de a pocos. */
const MAX_LEVANTAR_POR_LLAMADA = 8;

/**
 * Levanta la espera de varios pedidos a la vez (Confirmación, 2 dic 2026): uno por uno, con los controles de siempre en cada uno (sus tiendas, sus países,
 * tienda conectada y con escritura). Uno que no se pueda (sin zona, en novedad…) no frena a los demás: se devuelve qué pasó con cada uno.
 */
export async function levantarEsperaVarios(ordenIds: unknown): Promise<ResultadoLevantarVarios> {
  const ids = [...new Set(Array.isArray(ordenIds) ? ordenIds.map((x) => String(x)) : [])];
  if (!ids.length) return { error: "No hay pedidos marcados." };
  if (ids.length > MAX_LEVANTAR_POR_LLAMADA) return { error: `Se levantan hasta ${MAX_LEVANTAR_POR_LLAMADA} pedidos por vez.` };
  const resultados: { id: string; numero: string; ok: boolean; texto: string }[] = [];
  for (const id of ids) {
    const ctx = await cargarContexto(id, MODULOS_ASESORA);
    if ("error" in ctx) {
      resultados.push({ id, numero: "", ok: false, texto: ctx.error });
      continue;
    }
    const r = await levantarEsperaDe(ctx, "");
    // Si las etiquetas entraron pero Shopify no levantó la espera, no cuenta como hecho (16 dic 2026).
    const sinEspera = !("error" in r) && r.texto.startsWith("Etiquetas puestas, pero Shopify NO");
    resultados.push({ id, numero: ctx.orden.numero, ok: !("error" in r) && !sinEspera, texto: "error" in r ? r.error : (r.aviso ?? r.texto) });
  }
  return { resultados };
}

/** ¿Su tienda se concilia en «Cobros de tiendas»? */
const seConcilia = async (ctx: Contexto) => (await tiendasYCuentas(createServiceClient())).tiendas.some((t) => t.id === ctx.unidadId);

/**
 * Los pasos después de confirmar: «guia» (la asesora, con el enlace público y el correo al cliente), «entregado» (la asesora, **solo en el sistema**) y
 * «acreditar» (Finanzas, con el dinero recibido: pone «acreditado», pasa el pago a «Pagado» y, si ya está entregado, lo marca «Entregado» en Shopify).
 */
export async function pasoPedidoAtc(ordenId: string, pasoCrudo: unknown, datosCrudos: { guia?: unknown; nota?: unknown }): Promise<ResultadoGestion> {
  const paso = PASOS.find((p) => p === pasoCrudo);
  if (!paso) return { error: "Paso no válido." };
  const nota = limpiarNota(datosCrudos?.nota);
  const autor = (c: Contexto) => ({ id: c.usuario.id, nombre: (c.usuario.nombre || c.usuario.email || "Alguien").trim() });
  const ctx = await cargarContexto(ordenId, paso === "acreditar" ? [...MODULOS_FINANZAS, MODULO_CONCILIA] : MODULOS_ASESORA);
  if ("error" in ctx) return paso === "acreditar" && /permiso/.test(ctx.error) ? { error: "Acreditar y pasar a «Pagado» lo hace Finanzas (quien edita Ventas por tienda o acredita en la Reportería)." } : ctx;
  // Cada pedido con los suyos: el pagado por adelantado, solo quien concilia.
  if (paso === "acreditar" && !edita(ctx.usuario, modulosQueAcreditan(!!ctx.orden.pagoAnticipadoEn)))
    return { error: ctx.orden.pagoAnticipadoEn ? SOLO_CONCILIACION : "Acreditar y pasar a «Pagado» lo hace Finanzas (quien edita Ventas por tienda o acredita en la Reportería)." };
  if (ctx.orden.estadoEntrega === "cancelada" && paso !== "deshacer_anular") return { error: "El pedido está anulado." };
  // Los pasos que cambian etiquetas en Shopify parten de las que tiene allá. «levantar_espera» las lee por su cuenta.
  if (!["levantar_espera", "entregado", "deshacer_entregado", "guia"].includes(paso)) {
    try {
      await conEtiquetasDeShopify(ctx);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "No se pudo leer el pedido en Shopify." };
    }
  }

  if ((paso === "preparado" || paso === "guia") && enEspera(ctx)) return { error: EN_ESPERA_DE_PAGO };
  // En Panamá la entrega y el pago los registra el sistema (27 dic 2026, pedido de María José): a mano, solo como excepción y diciendo por qué.
  if ((paso === "reportar_pago" || paso === "entregado") && ctx.codigoPais === PAIS_ADELANTADO && nota.length < 3) return { error: "Es una excepción: escribe por qué lo marcas a mano." };

  const anulado = anuladoPorEtiqueta(ctx.orden.etiquetas);
  if (anulado && paso !== "deshacer_anular") return { error: "El pedido está cancelado." };
  if (paso === "deshacer_anular" && ctx.orden.estadoEntrega === "cancelada") return { error: "El pedido está anulado en Shopify: eso no se puede deshacer." };

  try {
    if (paso === "deshacer_anular" || paso === "deshacer_confirmar") {
      if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó." };
      if (paso === "deshacer_confirmar" && ctx.orden.estadoEntrega === "en_transito") return { error: "El pedido ya está preparado: quita primero el «Preparado»." };
      let plan: ReturnType<typeof planDeshacerConfirmar>;
      if (paso === "deshacer_anular") {
        const { data: ev } = await createServiceClient().from("ven_orden_eventos").select("agregadas, quitadas").eq("orden_id", ctx.orden.id).eq("tipo", "etiqueta").contains("agregadas", [motivoAtc(ctx.orden.etiquetas) ?? ETIQUETA_ANULADO]).order("creado_en", { ascending: false }).limit(1).maybeSingle();
        plan = planDeshacerAnular(ctx.orden.etiquetas, ev ? { agregadas: (ev.agregadas as string[] | null) ?? [], quitadas: (ev.quitadas as string[] | null) ?? [] } : null);
      } else plan = planDeshacerConfirmar(ctx.orden.etiquetas);
      if ("error" in plan) return { error: plan.error };
      const r = await cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar);
      const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
      let aviso = r.error ? `Una parte no entró: ${r.error}` : undefined;
      // Sin confirmar otra vez, el pedido vuelve a «En espera» en las tiendas que así lo usan: despacho no lo prepara.
      if (paso === "deshacer_confirmar") {
        const { data: t } = await createServiceClient().from("tiendas").select("pone_en_espera").eq("id", ctx.tiendaId).maybeSingle();
        if (t?.pone_en_espera) await ponerEnEsperaEnShopify(ctx.app, ctx.orden.numero).catch((e: unknown) => (aviso = e instanceof Error ? e.message : "Shopify no lo dejó en espera."));
      }
      const linea = lineaPaso(paso, { nota });
      await registrar(ctx, final, linea, paso);
      return { ok: true, etiquetas: final, texto: linea, ...(aviso ? { aviso } : {}) };
    }
    if (paso === "levantar_espera") return await levantarEsperaDe(ctx, nota);
    // Costa Rica (16 dic 2026): el despacho es Drop; el envío (con su guía) lo crea Drop en Shopify. Si el sistema lo creara antes, chocaría con el de Drop.
    if ((paso === "preparado" || paso === "deshacer_preparado") && ctx.codigoPais === PAIS_DE_DROP) return { error: "En Costa Rica lo prepara Drop: el pedido pasa a «Preparado» solo cuando Drop carga la guía en Shopify." };
    if (paso === "preparado") {
      if (!confirmadoAtc(ctx.orden.etiquetas)) return { error: "Primero hay que confirmar el pedido (con su zona)." };
      if (!(await marcarPreparadoEnShopify(ctx.app, ctx.orden.numero))) return { error: "En Shopify ya estaba preparado." };
      const linea = lineaPaso("preparado", { nota });
      const abierta = ctx.orden.estadoEntrega === "pendiente" || ctx.orden.estadoEntrega === null;
      await registrar(ctx, ctx.orden.etiquetas, linea, "preparado", abierta ? { estado_entrega: "en_transito", fase: "despachada", despachada_en: new Date().toISOString() } : {});
      return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
    }
    if (paso === "deshacer_preparado") {
      if (ctx.orden.estadoEntrega === "entregada" || ctx.orden.estadoEntrega === "devuelta") return { error: "El pedido ya tiene un final registrado: no se le quita el «Preparado»." };
      if (!(await quitarPreparadoEnShopify(ctx.app, ctx.orden.numero))) return { error: "En Shopify no estaba preparado." };
      const linea = lineaPaso("deshacer_preparado", { nota });
      await registrar(ctx, ctx.orden.etiquetas, linea, "deshacer_preparado", { estado_entrega: "pendiente", fase: "confirmada", despachada_en: null });
      return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
    }
    // El «pagado» de atención al cliente (1 dic 2026, pedido de Jhokser): solo pone o quita «no acreditado»; en Shopify el pago no cambia.
    if (paso === "reportar_pago" || paso === "deshacer_reportar_pago") {
      if (/^paid$/i.test(ctx.orden.estadoPago ?? "")) return { error: "El pedido ya está «Pagado» en Shopify: eso no se puede deshacer y lo confirma Finanzas." };
      if (cerradoPorFinanzas(ctx.orden.etiquetas, null)) return { error: "Finanzas ya acreditó este pago." };
      const poner = paso === "reportar_pago";
      if (!poner) {
        if (ctx.orden.pagoAnticipadoEn) return { error: "El pedido está marcado como pagado por adelantado: quita primero esa marca, en «Comprobantes»." };
      }
      if (poner === pagoSinAcreditar(ctx.orden.etiquetas)) return { error: poner ? "El pago ya está reportado: falta que Finanzas lo confirme." : "El pedido no tiene un pago reportado." };
      const plan = poner ? etiquetasAlPagar(ctx.orden.etiquetas) : { agregar: [], quitar: ctx.orden.etiquetas.filter((e) => e.toLowerCase() === ETIQUETA_NO_ACREDITADO) };
      const r = await cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar);
      const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
      const linea = lineaPaso(paso, { nota });
      await registrar(ctx, final, linea, paso);
      return { ok: true, etiquetas: final, texto: linea, ...(r.error ? { aviso: `Una parte no entró: ${r.error}` } : {}) };
    }
    // «Pagado por adelantado» (26 y 27 dic 2026, pedidos de María José): un solo botón, con el pedido listo y el comprobante subido. El pedido queda **en espera**: en Shopify,
    // «En espera» y «no acreditado» (nunca «Pagado»), y Despacho no lo ve. A quien concilia le llega el aviso; cuando acredita, la espera se levanta sola (`liberarAdelantado`).
    if (paso === "pago_adelantado" || paso === "deshacer_pago_adelantado") {
      const poner = paso === "pago_adelantado";
      const supabase = createServiceClient();
      const { data: o, error } = await supabase
        .from("ven_ordenes")
        .select("pago_anticipado_en, acreditado_en, cierre_mes, cod_cobrado, estado_entrega, metodo_pago, total, ven_ordenes_clientes(direccion)")
        .eq("id", ctx.orden.id)
        .maybeSingle();
      if (error || !o) return { error: "No se pudo leer el pago del pedido. Intenta de nuevo." };
      const pedido = o as unknown as PedidoParaMarcar & { metodo_pago: string | null; total: number | string | null };
      const acreditado = pagoConfirmado({ estado_pago: ctx.orden.estadoPago, pago_anticipado_en: ctx.orden.pagoAnticipadoEn, acreditado_en: ctx.orden.acreditadoEn, etiquetas: ctx.orden.etiquetas });
      let bloqueo: string | null;
      if (poner) {
        // Alguien tiene que conciliarlo: solo las tiendas de «Cobros de tiendas».
        if (ctx.codigoPais !== PAIS_ADELANTADO || !(await seConcilia(ctx))) return { error: `El pago por adelantado se trabaja solo en las tiendas de Panamá que concilia Finanzas: ${ctx.tienda} no está.` };
        const cliente = (Array.isArray(o.ven_ordenes_clientes) ? o.ven_ordenes_clientes[0] : o.ven_ordenes_clientes) as { direccion: string | null } | null;
        const listo = { direccion: cliente?.direccion ?? null, confirmado: confirmadoAtc(ctx.orden.etiquetas) };
        // Primero lo que no necesita a Shopify; el comprobante se cuenta allá, donde vive.
        bloqueo = bloqueoAlMarcar(pedido, acreditado, { ...listo, comprobantes: 1 });
        if (!bloqueo) {
          try {
            bloqueo = bloqueoAlMarcar(pedido, acreditado, { ...listo, comprobantes: (await listarEnShopify(ctx.app, ctx.orden.numero)).length });
          } catch (e) {
            return { error: `No se pudo comprobar el comprobante en Shopify: ${e instanceof Error ? e.message : "Shopify no respondió"}` };
          }
        }
      } else bloqueo = bloqueoAlQuitar(pedido, acreditado, ctx.orden.estadoPago);
      if (bloqueo) return { error: bloqueo };
      // La espera va primero: si Shopify no la acepta, el pedido no se da por retenido. Volver a pulsar el botón completa lo que falte.
      if (poner) await retenerPorPagoEnShopify(ctx.app, ctx.orden.numero);
      const plan = poner ? etiquetasAlPagar(ctx.orden.etiquetas) : { agregar: [], quitar: ctx.orden.etiquetas.filter((e) => e.trim().toLowerCase() === ETIQUETA_NO_ACREDITADO) };
      const r = plan.agregar.length || plan.quitar.length ? await cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar) : { etiquetas: ctx.orden.etiquetas, error: null };
      const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
      const persona = autor(ctx);
      const quien = persona.nombre;
      // La marca se guarda aparte de la cronología: si no entra, se dice (de ella depende que el pedido espere). Volver a pulsar el botón la completa.
      const { error: eMarca } = await supabase
        .from("ven_ordenes")
        .update(
          poner
            ? { pago_anticipado_en: new Date().toISOString(), pago_anticipado_por: quien, cod_esperado: null }
            : { pago_anticipado_en: null, pago_anticipado_por: null, cod_esperado: codAlQuitar(pedido) },
        )
        .eq("id", ctx.orden.id);
      if (eMarca) return { error: "Shopify quedó al día, pero no se guardó en el sistema: vuelve a intentarlo." };
      const linea = lineaPaso(paso, { nota });
      await registrar(ctx, final, linea, paso);
      await anotarCambio(supabase, { id: ctx.usuario.id, nombre: quien }, ctx.orden.id, "pago_anticipado", !poner, poner, null);
      revalidatePath("/tienda-reporteria", "layout");
      revalidatePath("/despacho-ciudad");
      const avisos = r.error ? [`Una parte no entró en Shopify: ${r.error}.`] : [];
      // iComfly (29 dic 2026): su bot le dice al cliente cómo paga según el método de pago de SU pedido, que llega como contra entrega. Pagado por adelantado se marca así allá (y se devuelve al quitarlo).
      // Si no se pudo, el pedido queda bien aquí y se avisa para cambiarlo a mano en iComfly.
      const metodo = await cambiarMetodoDePagoEnIcomfly(supabase, { ordenId: ctx.orden.id, tiendaId: ctx.tiendaId, numero: ctx.orden.numero, quiere: poner ? "adelantado" : "contra_entrega", motivo: poner ? "pagado por adelantado" : "se quitó el pago por adelantado" });
      await anotarFalloDeMetodo(supabase, ctx.orden.id, metodo);
      if (metodo.estado === "error") avisos.push(`No se pudo cambiar el método de pago en iComfly (${metodo.motivo}): cámbialo a mano o el bot puede decirle al cliente que paga al recibir.`);
      if (poner) {
        const total = pedido.total === null ? null : Number(pedido.total);
        // Si el comprobante no se registra ahora, lo trae el próximo cruce: el aviso sale igual.
        await registrarComprobantesDeAsesor(supabase, ctx.app, { id: ctx.orden.id, numero: ctx.orden.numero, unidad: ctx.unidad, total }).catch((e: unknown) => console.error("[adelantado] comprobantes", e instanceof Error ? e.message : e));
        if (!(await avisarAConciliacion(supabase, { ordenId: ctx.orden.id, numero: ctx.orden.numero, tienda: ctx.unidad, total }, false, persona))) avisos.push("Quedó en espera, pero no se pudo avisar a Conciliación: avísales tú.");
      } else {
        // Vuelve a ser contra entrega: ya no espera nada.
        const falla = await liberarAdelantado(supabase, ctx.app, { id: ctx.orden.id, numero: ctx.orden.numero, etiquetas: final }, "se quitó el pago por adelantado, se cobra al entregar", persona);
        if (falla) avisos.push(`${falla} Pulsa «Levantar espera».`);
        if (ctx.orden.estadoEntrega === "en_transito") avisos.push("El pedido ya está preparado: avísale a Despacho que ahora sí se cobra.");
      }
      return { ok: true, etiquetas: final, texto: linea, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
    }
    if (paso === "guia") {
      const g = leerGuia({ numero: datosCrudos?.guia });
      if ("error" in g) return g;
      const { correo } = await cargarGuiaEnShopify(ctx.app, ctx.orden.numero, g);
      // Sin correo, Shopify no tiene a quién mandar el seguimiento: la guía va por WhatsApp (iComfly), en el número de la tienda (Hernán, 24 nov 2026).
      const supabase = createServiceClient();
      const persona = { id: ctx.usuario.id, nombre: (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim() };
      const wa = correo
        ? null
        : await guiaPorWhatsapp(supabase, { ordenId: ctx.orden.id, numero: ctx.orden.numero, tienda: ctx.tienda, tiendaId: ctx.tiendaId, codigoPais: ctx.codigoPais, persona }, g);
      const linea = lineaPaso("guia", { guia: g.numero, nota, aviso: wa?.linea ?? null });
      await registrar(ctx, ctx.orden.etiquetas, linea, "guia", { guia: g.numero, transportista: g.empresa });
      // La guía de SISCORE de este pedido que no había entrado sola sale de «Guía sin cargar» (24 nov 2026).
      const avisoCliente = correo ? "correo" : wa?.enviado ? "whatsapp" : "a_mano";
      await supabase
        .from("tienda_guias")
        .update({ shopify_estado: "cargada", shopify_motivo: avisoCliente === "a_mano" ? (wa?.aviso ?? null) : null, aviso_cliente: avisoCliente, shopify_en: new Date().toISOString() })
        .eq("guia", g.numero)
        .eq("orden_id", ctx.orden.id);
      await supabase.from("tienda_guias").update({ shopify_estado: "resuelta", shopify_en: new Date().toISOString() }).eq("orden_id", ctx.orden.id).eq("shopify_estado", "pendiente");
      return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea, ...(wa?.aviso ? { aviso: wa.aviso } : {}) };
    }
    if (paso === "entregado") {
      // Solo en el sistema (1 dic 2026, regla de Jhokser): en Shopify e iComfly no cambia nada hasta que el pago esté confirmado.
      if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya está entregado." };
      if (ctx.orden.estadoEntrega !== "en_transito" && ctx.orden.estadoEntrega !== "devuelta")
        return { error: "Primero hay que marcar el pedido como preparado." };
      const bloqueo = await entregaBloqueada(ctx);
      if (bloqueo) return { error: bloqueo };
      const linea = lineaPaso("entregado", { nota });
      const desdeDevuelta = ctx.orden.estadoEntrega === "devuelta";
      const falla = await moverFaseEntrega(
        ctx,
        ctx.orden.estadoEntrega,
        "entregada",
        {
          fase: "entregada",
          estado_entrega: "entregada",
          entregada_en: new Date().toISOString(),
          ...(desdeDevuelta ? { motivo_cancelacion: null, fecha_devolucion: null } : {}),
        },
        linea,
      );
      if (falla) return { error: falla };
      // Costa Rica (29 dic 2026, pedido de Jhokser, mientras se consulta la regla): allá se entrega con Drop, no con Monday ni Servientrega, así que el «Entregado» de la asesora también se marca en Shopify, sin esperar al
      // pago. Se hace después de guardar en el sistema: si Shopify no lo acepta (p. ej. el envío lo creó la app de Drop), el pedido queda entregado en el sistema y se avisa.
      let texto = linea;
      const cambiosShopify: Record<string, unknown> = {};
      const avisos: string[] = [];
      if (entregadoManualEscribeEnShopify(ctx.codigoPais)) {
        try {
          await marcarEntregadoEnShopify(ctx.app, ctx.orden.numero);
          cambiosShopify.shopify_entregado_en = new Date().toISOString();
          cambiosShopify.shopify_entregado_motivo = null;
          texto += ". También quedó «Entregado» en Shopify";
        } catch (e) {
          avisos.push(`Quedó entregado en el sistema, pero no en Shopify: ${e instanceof Error ? e.message : "Shopify no respondió"}`);
        }
      }
      await registrar(ctx, ctx.orden.etiquetas, texto, "entregado", cambiosShopify);
      return { ok: true, etiquetas: ctx.orden.etiquetas, texto, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
    }
    if (paso === "deshacer_entregado") {
      const linea = lineaPaso("deshacer_entregado", { nota });
      if (ctx.orden.estadoEntrega === "entregada") {
        const { data: ev, error: eEv } = await createServiceClient().from("ven_orden_eventos").select("tipo, fase_antes, fase_despues, detalle").eq("orden_id", ctx.orden.id).eq("tipo", "fase").eq("fase_despues", "entregada").order("creado_en", { ascending: false }).limit(1);
        const manual = !eEv && entregaManual(ev ?? []);
        if (manual) {
          if (ctx.orden.etiquetas.some((e) => e.toLowerCase() === ETIQUETA_ACREDITADO)) return { error: "Finanzas ya confirmó el pago: lo revisa Finanzas." };
        } else {
          // La entrega la dio Monday o Servientrega (10 dic 2026, pedido de Hernán): solo se quita si hoy dicen otra cosa (el repartidor lo dejó en RECOLECTADO, POSPUESTO, devuelto…) y no hay
          // dinero de por medio. Si Monday sigue diciendo ENTREGADO, se corrige allí. No cambia el pago.
          const db = createServiceClient();
          const [m, g, remesa] = await Promise.all([entregasDeOrdenes(db, [ctx.orden.id]), guiasDeOrdenes(db, [ctx.orden.id]), db.from("ven_cod_remesa_ordenes").select("orden_id").eq("orden_id", ctx.orden.id).limit(1)]);
          const hoy = g.get(ctx.orden.id) ?? m.get(ctx.orden.id) ?? null;
          if (!contradiceEntrega(hoy)) return { error: "La entrega la registran Monday o Servientrega y siguen diciendo entregado: si no es así, corrígela allí." };
          if (remesa.error || (remesa.data ?? []).length) return { error: "Ese pedido ya tiene una remesa de efectivo: lo revisa Finanzas." };
        }
        const bloqueo = await entregaBloqueada(ctx);
        if (bloqueo) return { error: bloqueo };
        if (ctx.orden.shopifyEntregadoEn) await quitarEntregadoEnShopify(ctx.app, ctx.orden.numero);
        const antes = ((ev![0].fase_antes as string | null) ?? null) as Fase | null;
        const falla = await moverFaseEntrega(
          { ...ctx, orden: { ...ctx.orden, fase: "entregada" } },
          "entregada",
          antes ?? "despachada",
          { fase: antes, estado_entrega: antes ? ESTADO_DE_FASE[antes] : "en_transito", entregada_en: null, shopify_entregado_en: null },
          linea,
        );
        if (falla) return { error: falla };
        await registrar(ctx, ctx.orden.etiquetas, linea, "deshacer_entregado");
        return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
      }
      // Un «Entregado» que se puso solo en Shopify (antes de esta regla).
      if (cerradoPorFinanzas(ctx.orden.etiquetas, ctx.orden.estadoPago)) return { error: "El pedido ya está pagado y acreditado: lo revisa Finanzas." };
      if (!(await quitarEntregadoEnShopify(ctx.app, ctx.orden.numero))) return { error: "En Shopify no estaba marcado como entregado." };
      await registrar(ctx, ctx.orden.etiquetas, linea, "deshacer_entregado", { shopify_entregado_en: null });
      return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
    }
    // En las tiendas de «Cobros de tiendas» acreditar no toca el «Pagado» (27 dic 2026): se marca allá, varios a la vez, porque en Shopify no se puede deshacer.
    const sinPagado = await seConcilia(ctx);
    if (!sinPagado) await marcarPagadoEnShopify(ctx.app, ctx.orden.numero);
    const plan = etiquetasAlAcreditar(ctx.orden.etiquetas);
    const r = plan.agregar.length || plan.quitar.length ? await cambiarEtiquetasEnShopify(ctx.app, ctx.orden.numero, plan.agregar, plan.quitar) : { etiquetas: ctx.orden.etiquetas, error: null };
    const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
    const avisos = r.error ? [`La etiqueta «acreditado» no entró: ${r.error}`] : [];
    // Con el pago confirmado, un pedido ya entregado se marca «Entregado» en Shopify (y iComfly le escribe al cliente), si la entrega es reciente.
    const cambios: Record<string, unknown> = sinPagado ? {} : { estado_pago: "paid" };
    // De la etiqueta «acreditado» depende todo lo demás: sin ella no se da por hecho.
    if (sinPagado && !final.some((e) => e.toLowerCase() === ETIQUETA_ACREDITADO)) return { error: `Shopify no aceptó la etiqueta «acreditado»${r.error ? `: ${r.error}` : "."}` };
    // Uno por adelantado que acredita una persona queda también «Pagado» (28 dic 2026, pedido de Hernán). Si Shopify no lo acepta, sigue en la lista de Cobros de tiendas.
    if (sinPagado && ctx.orden.pagoAnticipadoEn) {
      try {
        await marcarPagadoEnShopify(ctx.app, ctx.orden.numero);
        cambios.estado_pago = "paid";
      } catch (e) {
        avisos.push(`${e instanceof Error ? e.message : "Shopify no lo marcó como pagado"} Márcalo en Cobros de tiendas.`);
      }
    }
    let linea = lineaPaso("acreditar", { nota, sinPagado: sinPagado && !cambios.estado_pago });
    if (!sinPagado && ctx.orden.estadoEntrega === "entregada" && !ctx.orden.shopifyEntregadoEn) {
      if (!entregaReciente(ctx.orden.entregadaEn, new Date())) avisos.push("Se entregó hace más de 7 días: no se marcó «Entregado» en Shopify, para que el mensaje no le llegue tarde al cliente.");
      else
        try {
          await marcarEntregadoEnShopify(ctx.app, ctx.orden.numero);
          cambios.shopify_entregado_en = new Date().toISOString();
          cambios.shopify_entregado_motivo = null;
          linea += ". También quedó «Entregado» en Shopify";
        } catch (e) {
          avisos.push(`No quedó «Entregado» en Shopify: ${e instanceof Error ? e.message : "Shopify no respondió"}`);
        }
    }
    await registrar(ctx, final, linea, "acreditar", cambios);
    if (ctx.orden.pagoAnticipadoEn) {
      const falla = await liberarAdelantado(createServiceClient(), ctx.app, { id: ctx.orden.id, numero: ctx.orden.numero, etiquetas: final }, "el pago por adelantado quedó acreditado", autor(ctx));
      if (falla) avisos.push(`${falla} Se vuelve a intentar solo.`);
    }
    return { ok: true, etiquetas: final, texto: linea, ...(avisos.length ? { aviso: `Quedó ${sinPagado ? "acreditado" : "pagado"}. ${avisos.join(" ")}` } : {}) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no aceptó el cambio." };
  }
}

/**
 * «Guía sin cargar» › «Ya está resuelto» (24 nov 2026): la asesora resolvió a mano la guía de SISCORE que no entró sola (la cargó en Shopify, le mandó
 * la guía al cliente o despacho aclaró el pedido anulado). Sale de la vista y queda en la cronología.
 */
export async function resolverGuiaSinCargar(ordenId: string): Promise<ResultadoGestion> {
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  const supabase = createServiceClient();
  const ahora = new Date().toISOString();
  const [a, b] = await Promise.all([
    supabase.from("tienda_guias").update({ shopify_estado: "resuelta", shopify_en: ahora }).eq("orden_id", ctx.orden.id).eq("shopify_estado", "pendiente").select("guia"),
    supabase.from("tienda_guias").update({ aviso_cliente: "a_mano_hecho", shopify_en: ahora }).eq("orden_id", ctx.orden.id).eq("aviso_cliente", "a_mano").select("guia"),
  ]);
  if (a.error || b.error) return { error: "No se pudo marcar la guía: " + (a.error ?? b.error)!.message };
  const guias = [...new Set([...(a.data ?? []), ...(b.data ?? [])].map((g) => String(g.guia)))];
  if (!guias.length) return { error: "Este pedido ya no tiene guías sin cargar." };
  const linea = `Guía ${guias.join(", ")} de Servientrega: resuelta a mano (no había entrado sola en Shopify o el aviso al cliente no había salido)`;
  await registrar(ctx, ctx.orden.etiquetas, linea, "guia_resuelta");
  return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
}

/**
 * Cambia la dirección del pedido (26 nov 2026, aviso de atención al cliente: el bot todavía no entiende las direcciones enredadas que escribe el
 * cliente). Primero en Shopify (así le sale a despacho en el ticket); si entró, en el sistema, con su línea en la cronología. No después de entregado.
 */
export async function editarDireccionPedido(ordenId: string, direccionCruda: unknown, corregimientoCrudo: unknown): Promise<{ ok: true; texto: string } | { error: string }> {
  const leida = leerDireccion(direccionCruda, corregimientoCrudo);
  if ("error" in leida) return leida;
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó: la dirección no se cambia." };
  // Plan B (2 dic 2026): si Shopify rechaza la dirección (Kenku: «Country/region not supported»), se escribe en la nota del pedido como hacían las asesoras a
  // mano. Solo con ese rechazo: sin permiso, anulado o sin respuesta sigue siendo un error y no se toca la nota.
  let enNota: { nota: string; resumida: boolean; larga: boolean } | null = null;
  try {
    await cambiarDireccionEnShopify(ctx.app, ctx.orden.numero, leida);
  } catch (e) {
    if (!(e instanceof DireccionRechazada)) return { error: e instanceof Error ? e.message : "Shopify no cambió la dirección." };
    const para = direccionParaNota(leida.direccion, leida.corregimiento);
    try {
      const nota = await ponerDireccionEnNotaShopify(ctx.app, ctx.orden.numero, lineaCambioDireccion(para));
      enNota = { nota, resumida: para.resumida, larga: para.larga };
    } catch (e2) {
      return { error: `${e.message} Tampoco se pudo escribir en la nota: ${e2 instanceof Error ? e2.message : "Shopify no respondió."}` };
    }
  }
  const supabase = createServiceClient();
  const { data: antes } = await supabase.from("ven_ordenes_clientes").select("direccion, corregimiento").eq("orden_id", ctx.orden.id).maybeSingle();
  await supabase
    .from("ven_ordenes_clientes")
    .update({ direccion: leida.direccion, corregimiento: leida.corregimiento || null, ...(enNota ? { notas: enNota.nota } : {}) })
    .eq("orden_id", ctx.orden.id);
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  const texto = (d: string | null | undefined, c: string | null | undefined) => [c, d].map((x) => (x ?? "").trim()).filter(Boolean).join(" · ") || "sin dirección";
  const linea = `${enNota ? "Dirección cambiada (en la nota de Shopify)" : "Dirección cambiada"}: ${texto(leida.direccion, leida.corregimiento)} (antes: ${texto(antes?.direccion as string | null, antes?.corregimiento as string | null)})`.slice(0, 1000);
  await supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: linea, autor: quien });
  // En la auditoría no va la dirección (es del cliente): solo que se cambió.
  await registrarAuditoria({ accion: "atc_direccion", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: cambió la dirección de envío${enNota ? " (escrita en la nota: Shopify no acepta cambiarla)" : ""}` });
  // Si el pedido ya va hoy en la calle, le sale un aviso al delivery con la dirección nueva (29 dic 2026, App 7).
  await avisarRepartidor(supabase, ctx.orden.id, "direccion", texto(leida.direccion, leida.corregimiento), quien);
  // Sin re-armar las pantallas: la que llamó refresca sola (5 dic 2026).
  if (!enNota) return { ok: true, texto: "Dirección cambiada en Shopify." };
  const aviso = enNota.larga ? " Es larga: puede descuadrar el ticket, resúmela si puedes." : enNota.resumida ? " Se resumió para que quepa en el ticket." : "";
  return { ok: true, texto: `Shopify no deja cambiar la dirección de esta tienda: quedó en el sistema y escrita limpia en la nota del pedido.${aviso}` };
}

/**
 * «Usar este número en el pedido» (17 dic 2026, pedido de Jhokser): el teléfono del pedido en Shopify estaba mal y el cliente escribió desde otro número nombrando el pedido. Cambia el
 * teléfono en Shopify (dirección de envío y pedido) y en el sistema, y deja de mostrar los demás chats que nombran el pedido (el número equivocado), así el chat queda solo con el
 * correcto. Solo acepta un chat de la tienda del pedido que de verdad nombra ese pedido. Si los dos números son correctos no hay nada que hacer: los dos chats ya salen.
 */
export async function cambiarTelefonoPedido(ordenId: string, conversacion: number): Promise<{ ok: true; texto: string } | { error: string }> {
  const chat = Number(conversacion);
  if (!Number.isSafeInteger(chat) || chat <= 0) return { error: "Chat no válido." };
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  const supabase = createServiceClient();
  const numero = ctx.orden.numero.replace(/^#/, "");
  // También los que una asesora quitó de arriba: el cliente pudo seguir escribiendo desde ahí y ser ese el número bueno (22 dic 2026).
  const citan = await chatsQueNombran(supabase, ctx.tiendaId, numero, 10, { conDescartados: true });
  const elegido = citan.find((c) => c.conversacion === chat);
  if (!elegido) return { error: "Ese chat no nombra este pedido." };
  // El número completo: el guardado o, si iComfly lo tenía oculto en la lista, el de la propia conversación.
  let completo = telefonoCompleto(elegido.telefono, ctx.codigoPais);
  if (!completo) {
    const c = await leerChat(supabase, ctx.tiendaId, { conversacion: chat });
    if (!("error" in c)) completo = telefonoCompleto(c.telefonoContacto, ctx.codigoPais);
  }
  if (!completo) return { error: "iComfly no da el número completo de ese chat (lo muestra oculto): no se puede copiar al pedido." };
  // El teléfono de antes no se pierde: sigue en la ficha como «número anterior» (22 dic 2026, pedido de Jhokser); solo cambia cuál es el principal.
  return aplicarTelefono(ctx, `+${completo}`, citan.filter((c) => c.conversacion !== chat && !c.descartado).map((c) => c.conversacion), true);
}

/**
 * Cambia el teléfono del pedido a mano (17 dic 2026, pedido de Jhokser: «que se vean los números completos arriba del chat y se puedan modificar»). Lo escrito se normaliza con el país
 * del pedido (con o sin +507, con espacios o guiones) y se cambia en Shopify y en el sistema. El chat sigue con el número nuevo.
 */
export async function editarTelefonoPedido(ordenId: string, telefonoCrudo: unknown): Promise<{ ok: true; texto: string } | { error: string }> {
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  const nuevo = telefonoDeTexto(typeof telefonoCrudo === "string" ? telefonoCrudo : "", ctx.codigoPais);
  if (!nuevo) return { error: "El teléfono no es válido: escríbelo completo, por ejemplo 6464-1958 o +507 6464 1958." };
  return aplicarTelefono(ctx, nuevo, []);
}

/** Cambia el teléfono en Shopify y en el sistema, deja la línea en la cronología y la auditoría (con los últimos cuatro dígitos, nunca el número) y descarta los chats de `descartar`. */
async function aplicarTelefono(ctx: Contexto, nuevo: string, descartar: number[], conservarAnterior = false): Promise<{ ok: true; texto: string } | { error: string }> {
  const supabase = createServiceClient();
  const numero = ctx.orden.numero.replace(/^#/, "");
  const pais: PaisOp = ctx.codigoPais === "CR" || ctx.codigoPais === "MX" ? ctx.codigoPais : "PA";
  const { data: antes } = await supabase.from("ven_ordenes_clientes").select("telefono").eq("orden_id", ctx.orden.id).maybeSingle();
  const { data: guardados } = conservarAnterior ? await supabase.from("ven_ordenes_clientes").select("telefonos_otros").eq("orden_id", ctx.orden.id).maybeSingle() : { data: null };
  const claveNueva = normalizarTelefono(pais, nuevo).clave;
  if (claveNueva && claveNueva === normalizarTelefono(pais, (antes?.telefono as string | null) ?? "").clave) return { error: "Ese ya es el teléfono del pedido." };
  try {
    await cambiarTelefonoEnShopify(ctx.app, ctx.orden.numero, nuevo);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no cambió el teléfono." };
  }
  await supabase.from("ven_ordenes_clientes").update({ telefono: nuevo, telefono_clave: claveNueva || null }).eq("orden_id", ctx.orden.id);
  // Aparte del cambio de arriba: sin la migración 1076 no existe la columna y eso no debe frenar el cambio del teléfono.
  if (conservarAnterior && antes?.telefono) await supabase.from("ven_ordenes_clientes").update({ telefonos_otros: conTelefonoAnterior((guardados?.telefonos_otros as string[] | null | undefined) ?? [], antes.telefono as string) }).eq("orden_id", ctx.orden.id);
  // Los demás chats que nombran el pedido (el del número equivocado) dejan de salir como «otro número».
  const quitados = descartar.length ? await descartarChats(supabase, ctx.tiendaId, numero, descartar) : 0;
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  const cola = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "").slice(-4) || "—";
  await supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: `Teléfono cambiado a ····${cola(nuevo)} (antes ····${cola(antes?.telefono as string | null)}).`, autor: quien });
  await registrarAuditoria({ accion: "atc_telefono", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: cambió el teléfono a ····${cola(nuevo)} (antes ····${cola(antes?.telefono as string | null)})` });
  return { ok: true, texto: `Teléfono cambiado en Shopify y en el sistema${conservarAnterior ? "; el número de antes sigue en «Cliente y dirección»" : ""}${quitados ? "; los otros chats que nombraban el pedido ya no salen arriba" : ""}.` };
}

/** La nota del pedido tal como está hoy en Shopify, para abrir el editor (14 dic 2026): no la copia de 500 caracteres que guarda el sistema. */
export async function leerNotaShopifyPedido(ordenId: string): Promise<{ nota: string } | { error: string }> {
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  try {
    return { nota: normalizarNota(await leerNotaEnShopify(ctx.app, ctx.orden.numero)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer la nota en Shopify." };
  }
}

export type ResultadoEditarNota = { ok: true; texto: string } | { cambio: true; actual: string } | { error: string };

/**
 * Cambia la nota del pedido en Shopify (14 dic 2026, pedido de Jhokser: la nota de Shopify sale en el ticket de despacho y solo se podía cambiar en Shopify).
 * Primero Shopify; si lo aceptó, la copia del sistema (`ven_ordenes_clientes.notas`) y una línea en la cronología con lo de antes. También en un pedido
 * entregado o cancelado. `vista` es la nota que la persona vio al abrir el editor: si en Shopify es otra, devuelve `{ cambio, actual }` sin escribir; con
 * `null` (la persona eligió guardar la suya de todos modos) no se comprueba. Las notas del equipo no cambian y nunca se mandan a Shopify.
 */
export async function editarNotaPedido(ordenId: string, notaCruda: unknown, vistaCruda: unknown): Promise<ResultadoEditarNota> {
  const leida = leerNotaNueva(notaCruda);
  if ("error" in leida) return leida;
  if (vistaCruda !== null && typeof vistaCruda !== "string") return { error: "La nota que viste no es válida." };
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  let antes: string;
  try {
    const r = await cambiarNotaEnShopify(ctx.app, ctx.orden.numero, leida.nota, vistaCruda);
    if (!r.cambio) return { ok: true, texto: "La nota ya estaba así en Shopify." };
    antes = r.antes;
  } catch (e) {
    if (e instanceof NotaCambiada) return { cambio: true, actual: normalizarNota(e.actual) };
    return { error: e instanceof Error ? e.message : "Shopify no cambió la nota." };
  }
  const supabase = createServiceClient();
  // La copia del sistema guarda como mucho 500 caracteres, como cuando llega de Shopify.
  await supabase.from("ven_ordenes_clientes").update({ notas: leida.nota.slice(0, 500) || null }).eq("orden_id", ctx.orden.id);
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  await supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: lineaCambioNota(antes, leida.nota).slice(0, 1000), autor: quien });
  // En la auditoría no va el texto (puede traer datos del cliente): solo que se cambió.
  await registrarAuditoria({ accion: "atc_nota_shopify", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: ${leida.nota ? "cambió" : "borró"} la nota del pedido en Shopify` });
  return { ok: true, texto: leida.nota ? "Nota cambiada en Shopify." : "Nota borrada en Shopify." };
}

export type ResultadoOrdenarDireccion = { ok: true; propuesta: DireccionOrdenada; cambia: boolean } | { error: string };

/**
 * «Ordenar con IA» (1 dic 2026, pedido de Jhokser, como la app de Jorge): la IA lee la dirección del pedido, dice qué le falta y propone el corregimiento
 * y la dirección en el orden de la guía. **No cambia nada**: la asesora decide con «Usar dirección» (`editarDireccionPedido`). Solo manda la dirección, el
 * corregimiento y la nota del cliente (nunca nombre ni teléfono), y se cuenta en Consumo de IA. Lee del pedido, no de lo que mande el navegador.
 */
export async function ordenarDireccionPedido(ordenId: string): Promise<ResultadoOrdenarDireccion> {
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó: la dirección no se cambia." };
  if (!(await limitar(claveLimite("direccion-ia", ctx.usuario.id), LIMITES.direccionIa))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const { data: c } = await supabase.from("ven_ordenes_clientes").select("direccion, corregimiento, notas").eq("orden_id", ctx.orden.id).maybeSingle();
  const actual = { direccion: (c?.direccion as string | null) ?? null, corregimiento: (c?.corregimiento as string | null) ?? null };
  if (!actual.direccion?.trim() && !actual.corregimiento?.trim()) return { error: "El pedido no trae dirección para ordenar." };
  const r = await pedirIA(
    pedidoOrdenarDireccion({ paisNombre: ctx.paisNombre, codigoPais: ctx.codigoPais, corregimiento: actual.corregimiento, direccion: actual.direccion, notaCliente: (c?.notas as string | null) ?? null }),
    false,
    { operacion: "direccion_pedido", modulo: "tienda-pedidos", usuario: { id: ctx.usuario.id, nombre: ctx.usuario.nombre, email: ctx.usuario.email }, referencia: ctx.orden.numero },
    "crm",
  );
  if ("error" in r) return { error: r.error };
  const propuesta = leerOrdenarDireccion(r.texto);
  if (!propuesta) return { error: "La IA no devolvió una dirección que se pueda usar. Inténtalo otra vez." };
  // En la auditoría no va la dirección (es del cliente): solo que se pidió.
  await registrarAuditoria({ accion: "atc_direccion_ia", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: pidió ordenar la dirección con IA` });
  return { ok: true, propuesta, cambia: cambiaDireccion(actual, propuesta) };
}

/**
 * Cambia la fecha de un pedido que ya está en «novedad» (30 nov 2026, «Programados»: el cliente vuelve a cambiar la fecha). No toca Shopify: el pedido
 * sigue con «novedad». La fecha anterior queda en la cronología.
 */
export async function reprogramarPedidoAtc(ordenId: string, fechaCruda: unknown, notaCruda: unknown): Promise<ResultadoGestion> {
  const hoy = hoyPanama();
  const fecha = leerFechaProgramada(fechaCruda, hoy);
  if ("error" in fecha) return { error: fecha.error };
  const nota = limpiarNota(notaCruda);
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  if (!conNovedad(ctx.orden.etiquetas)) return { error: "El pedido no está en novedad: usa «Novedad» y elige ahí la fecha." };
  const supabase = createServiceClient();
  const e = await guardarProgramado(supabase, { ordenId: ctx.orden.id, unidadId: ctx.unidadId, fecha: fecha.fecha, dijo: nota || null, asesoraId: ctx.usuario.id, asesoraNombre: (ctx.usuario.nombre || ctx.usuario.email || "").trim() });
  if (e) return { error: e };
  const linea = lineaProgramado(fecha.fecha, nota, hoy, true);
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  await supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: linea, autor: quien });
  await registrarAuditoria({ accion: "atc_programado", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: ${linea}`.slice(0, 500) });
  await avisarRepartidor(supabase, ctx.orden.id, "reprogramado", `${fecha.fecha.slice(8, 10)}/${fecha.fecha.slice(5, 7)}/${fecha.fecha.slice(0, 4)}`, quien);
  // Sin re-armar las pantallas: la que llamó refresca sola (5 dic 2026).
  return { ok: true, etiquetas: ctx.orden.etiquetas, texto: linea };
}

/** Cambia la dirección del pedido en iComfly (`actualizar_pedido`, con el distrito): primero busca su id interno con `detalle_pedido`. Nunca despacha. */
async function direccionEnIcomfly(
  supabase: ReturnType<typeof createServiceClient>,
  tiendaId: string,
  numero: string,
  d: DireccionCR,
): Promise<({ ok: true } | { error: string }) & { distritoAntes?: string | null }> {
  const det = await herramientaIcomfly(supabase, tiendaId, "detalle_pedido", { identificador: numero.replace(/^#+/, "") }).catch((e: Error) => ({ error: e.message }));
  if ("error" in det) return { error: /migraci|no está conectad|sin conectar|conector/i.test(det.error) ? "la tienda no tiene iComfly conectado." : det.error };
  const id = idPedidoIcomfly(det.datos);
  if (!id) return { error: "no encontró el pedido." };
  // El distrito que tenía el pedido (Shopify no lo trae): es parte de la dirección «de antes» del freno de Drop.
  const distritoAntes = estadoDeIcomfly(det.datos)?.distrito ?? null;
  const r = await herramientaIcomfly(supabase, tiendaId, "actualizar_pedido", {
    order_id: id,
    shipping_address: d.direccion,
    shipping_city: d.canton,
    shipping_department: d.provincia,
    shipping_district: d.distrito,
  }).catch((e: Error) => ({ error: e.message }));
  if ("error" in r) return { error: r.error, distritoAntes };
  const no = errorDeIcomfly(r.datos);
  return no ? { error: no, distritoAntes } : { ok: true, distritoAntes };
}

/**
 * Cambio de dirección de Costa Rica (19 dic 2026, pedido de Hernán): provincia, cantón y distrito de la lista de Drop y la dirección exacta. Se cambia en Shopify (si Shopify no lo
 * acepta, no se cambia nada) y en iComfly, se guarda en el sistema y queda PENDIENTE en Drop (`ven_cambios_drop`), porque Drop solo se cambia desde su pestaña con la cuenta de
 * dropshipper («Actualizar en Drop» en Logística o en la ficha). Un cambio nuevo del mismo pedido reemplaza al que no se había pasado.
 */
export async function cambiarDireccionCostaRica(ordenId: string, entrada: unknown): Promise<{ ok: true; texto: string; avisos: string[] } | { error: string }> {
  const d = leerDireccionCR(entrada);
  if ("error" in d) return d;
  const ctx = await cargarContexto(ordenId, MODULOS_ASESORA);
  if ("error" in ctx) return ctx;
  if (ctx.codigoPais !== PAIS_DE_DROP) return { error: "Este cambio de dirección es para los pedidos de Costa Rica." };
  if (ctx.orden.estadoEntrega === "entregada") return { error: "El pedido ya se entregó: la dirección no se cambia." };
  // Shopify primero (el cantón va en la ciudad, como llega de la tienda). Toda la dirección va en la primera línea y la segunda queda vacía, como en Panamá: el sistema
  // las junta al leer el pedido, así que la que se edita ya trae las dos (y Drop solo muestra la primera).
  try {
    await cambiarDireccionEnShopify(ctx.app, ctx.orden.numero, { direccion: d.direccion, corregimiento: d.canton });
  } catch (e) {
    return { error: `${e instanceof Error ? e.message : "Shopify no cambió la dirección."} No se cambió nada.` };
  }
  const supabase = createServiceClient();
  const avisos: string[] = [];
  const ic = await direccionEnIcomfly(supabase, ctx.tiendaId, ctx.orden.numero, d);
  if ("error" in ic) avisos.push(`iComfly no se cambió: ${ic.error}`);
  const { data: antes } = await supabase.from("ven_ordenes_clientes").select("direccion, corregimiento, provincia").eq("orden_id", ctx.orden.id).maybeSingle();
  await supabase.from("ven_ordenes_clientes").update({ direccion: d.direccion, corregimiento: d.canton, provincia: d.provincia }).eq("orden_id", ctx.orden.id);
  const quien = (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim();
  // Drop: el cambio abierto anterior (si no se pasó) queda reemplazado y este queda pendiente.
  const ahora = new Date().toISOString();
  await supabase.from("ven_cambios_drop").update({ estado: "reemplazado", actualizado_en: ahora }).eq("orden_id", ctx.orden.id).in("estado", ["pendiente", "error"]);
  const fila = {
    orden_id: ctx.orden.id,
    tienda_id: ctx.tiendaId,
    numero: ctx.orden.numero.replace(/^#+/, ""),
    provincia: d.provincia,
    canton: d.canton,
    distrito: d.distrito,
    direccion: d.direccion,
    creado_por: ctx.usuario.id,
    creado_por_nombre: quien,
  };
  // La dirección de antes, para el freno de «Actualizar en Drop» (migración 1055): sin esas columnas, el cambio queda igual pero sin freno.
  const antesDrop = { antes_provincia: (antes?.provincia as string | null) ?? null, antes_canton: (antes?.corregimiento as string | null) ?? null, antes_distrito: ic.distritoAntes ?? null, antes_direccion: (antes?.direccion as string | null) ?? null };
  let { error: eCola } = await supabase.from("ven_cambios_drop").insert({ ...fila, ...antesDrop });
  if (eCola && /antes_|schema cache/i.test(eCola.message)) ({ error: eCola } = await supabase.from("ven_cambios_drop").insert(fila));
  if (eCola) avisos.push(/ven_cambios_drop|schema cache|does not exist/i.test(eCola.message) ? "Falta correr la migración 1053 en Supabase: el cambio NO quedó pendiente para Drop." : `No quedó pendiente para Drop: ${eCola.message}`);
  const antesTexto = textoDireccionCR({ provincia: (antes?.provincia as string | null) ?? null, canton: (antes?.corregimiento as string | null) ?? null, direccion: (antes?.direccion as string | null) ?? null });
  const linea = `Dirección cambiada en Shopify${"error" in ic ? "" : " e iComfly"}; pendiente en Drop: ${textoDireccionCR(d)} (antes: ${antesTexto})`.slice(0, 1000);
  await supabase.from("ven_orden_notas").insert({ orden_id: ctx.orden.id, texto: linea, autor: quien });
  // En la auditoría no va la dirección (es del cliente): solo que se cambió.
  await registrarAuditoria({ accion: "atc_direccion", entidad: "ven_ordenes", entidadId: ctx.orden.id, detalle: `${ctx.tienda} ${ctx.orden.numero}: cambió la dirección de envío (Costa Rica, pendiente en Drop)` });
  const texto = `Dirección cambiada en Shopify${"error" in ic ? "" : " e iComfly"}. ${eCola ? "" : "Falta pasarla a Drop: «Actualizar en Drop»."}`.trim();
  return { ok: true, texto, avisos };
}
