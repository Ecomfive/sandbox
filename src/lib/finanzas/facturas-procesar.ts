// Facturas del equipo › el trabajo del servidor (migración 1033): leer los correos de una persona por tandas, que la IA decida
// cuáles son cobros y saque sus datos, guardar la factura con su PDF, armar la suscripción (servicio + correo) con su ritmo de
// cobro y, al verificarla, pasarla al Libro de movimientos. Lo usan las acciones de `/facturas-equipo` (con la sesión ya
// revisada); aquí no se revisan permisos.

import { credenciales } from "@/lib/espacios/credenciales";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { claudeNoAtiende } from "@/lib/publicaciones/ia/anthropic";
import { openaiConectado, pedirTexto } from "@/lib/publicaciones/ia/openai-api";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { BUCKET_COMPROBANTES, registrarArchivo } from "./comprobantes-servidor";
import {
  claveServicio,
  suscripcionDelCobro,
  consultaGmail,
  correoDe,
  dominioDe,
  esLaMismaFactura,
  INSTRUCCIONES_CORREO,
  leerMensajeGmail,
  leerRespuestaCobro,
  MAX_PDF_CORREO,
  MESES_HISTORIAL,
  ritmoDeCobro,
  serviciosConocidos,
  textoParaIa,
  type CobroLeido,
  type CorreoLeido,
} from "./facturas-correo";
import { buscarMensajes, configGmail, leerConexionGmail, tokenGmail, traerAdjunto, traerMensaje } from "./facturas-gmail";
import { ORIGEN_MANUAL } from "./movimiento-manual";

/** El modelo que lee los correos (se puede cambiar con `ANTHROPIC_MODEL_FACTURAS`). */
const MODELO = process.env.ANTHROPIC_MODEL_FACTURAS?.trim() || "claude-opus-5-5";
/** Correos por tanda y en paralelo: cada pulsación de «Leer mis correos» (o vuelta de la tarea) lee una tanda. */
export const POR_TANDA = 12;
const EN_PARALELO = 4;
/** Hasta cuántos correos se miran por búsqueda (los ya vistos se saltan). */
const MAXIMO_BUSQUEDA = 2000;

export interface Persona {
  id: string;
  nombre: string;
}

/** La fecha de hace `MESES_HISTORIAL` meses (la primera lectura). */
export function inicioHistorial(hoy = hoyPanama()): string {
  const [a, m, d] = hoy.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1 - MESES_HISTORIAL, Math.min(d, 28)));
  return f.toISOString().slice(0, 10);
}

/** El mismo correo (y su PDF) leído por OpenAI, para cuando Claude no atiende. Se anota en «Consumo de IA». */
async function leerConOpenAI(persona: Persona, correo: CorreoLeido, pdf: Buffer | null, servicios: readonly string[]): Promise<CobroLeido | { error: string }> {
  const r = await pedirTexto(
    { instrucciones: INSTRUCCIONES_CORREO, texto: textoParaIa(correo, servicios), imagenes: pdf ? [`data:application/pdf;base64,${pdf.toString("base64")}`] : [] },
    false,
    { operacion: "factura_correo", modulo: "facturas-equipo", usuario: { id: persona.id, nombre: persona.nombre, email: "" } },
  );
  return "error" in r ? r : leerRespuestaCobro(r.texto);
}

/** La IA lee el correo (y su PDF): si es un cobro y sus datos. Lee Claude; si no está conectado o no atiende (sin saldo, al límite, caído), OpenAI. */
async function leerConIa(cliente: Anthropic | null, persona: Persona, correo: CorreoLeido, pdf: Buffer | null, servicios: readonly string[]): Promise<CobroLeido | { error: string }> {
  if (!cliente) return leerConOpenAI(persona, correo, pdf, servicios);
  const contenido: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (pdf) contenido.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } });
  contenido.push({ type: "text", text: `${textoParaIa(correo, servicios)}\n\n---\n${INSTRUCCIONES_CORREO}` });
  try {
    // Si el modelo declina por sus filtros de seguridad, la API responde con otro modelo en la misma llamada (`fallbacks`).
    const r = await cliente.beta.messages.create({
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      model: MODELO,
      max_tokens: 8000,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: contenido }],
    });
    if (r.stop_reason === "refusal") return { error: "La IA no quiso leer este correo." };
    const texto = r.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
    return leerRespuestaCobro(texto);
  } catch (e) {
    const sinConexion = e instanceof Anthropic.APIConnectionError && !(e instanceof Anthropic.APIConnectionTimeoutError);
    if ((sinConexion || (e instanceof Anthropic.APIError && claudeNoAtiende(e.status ?? 0, e.message))) && openaiConectado(await credenciales())) return leerConOpenAI(persona, correo, pdf, servicios);
    if (e instanceof Anthropic.AuthenticationError) return { error: "La clave de Anthropic no es válida." };
    if (e instanceof Anthropic.RateLimitError) return { error: "Demasiadas lecturas seguidas: espera un momento." };
    if (e instanceof Anthropic.APIError) return { error: `La lectura falló (${e.status ?? "sin respuesta"}).` };
    return { error: "No hubo conexión con la IA." };
  }
}

/** El PDF del correo (el primero que pese menos de 10 MB), o null. */
async function pdfDelCorreo(token: string, c: CorreoLeido): Promise<{ bytes: Buffer; nombre: string } | null> {
  for (const p of c.pdfs) {
    if (p.bytes > MAX_PDF_CORREO) continue;
    try {
      const bytes = p.data ? Buffer.from(p.data.replace(/-/g, "+").replace(/_/g, "/"), "base64") : p.attachmentId ? await traerAdjunto(token, c.id, p.attachmentId) : null;
      if (bytes && bytes.length <= MAX_PDF_CORREO && bytes.subarray(0, 5).toString("latin1") === "%PDF-") return { bytes, nombre: p.nombre };
    } catch {
      // sigue con el siguiente
    }
  }
  return null;
}

/** Recalcula el ritmo de cobro y el monto habitual de una suscripción con todas sus facturas. */
export async function actualizarRitmo(supabase: SupabaseClient, suscripcionId: string): Promise<void> {
  const { data } = await supabase.from("fac_facturas").select("fecha, total, periodicidad, tarjeta4").eq("suscripcion_id", suscripcionId).neq("estado", "descartada").order("fecha");
  const filas = (data ?? []) as { fecha: string | null; total: number | string | null; periodicidad: CobroLeido["periodicidad"]; tarjeta4: string | null }[];
  if (!filas.length) return;
  // Un cargo suelto (un ajuste prorrateado al sumar asientos) no marca el ritmo ni el monto de cada mes, si hay cobros del plan.
  const delPlan = filas.filter((f) => f.periodicidad !== "unica");
  const base = delPlan.length ? delPlan : filas;
  const ultima = base[base.length - 1];
  const ritmo = ritmoDeCobro(base.map((f) => f.fecha), ultima.periodicidad);
  await supabase
    .from("fac_suscripciones")
    .update({
      periodicidad: ritmo.periodicidad,
      dia_cobro: ritmo.diaCobro,
      ultimo_cobro: ritmo.ultimoCobro,
      proximo_cobro: ritmo.proximoCobro,
      monto_habitual: ultima.total === null ? null : Number(ultima.total),
      ...(ultima.tarjeta4 ? { tarjeta4: ultima.tarjeta4 } : {}),
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", suscripcionId);
}

/** La suscripción del servicio (y su plan) en esa cuenta de correo (la crea si no existe). */
async function suscripcionDe(supabase: SupabaseClient, cobro: CobroLeido, correoCuenta: string, persona: Persona) {
  const cual = suscripcionDelCobro(cobro);
  if (!cual) return null;
  const { clave } = cual;
  const { data: hay } = await supabase.from("fac_suscripciones").select("id, unidad_id, tipo_id, cuenta_id, en_eerr, en_flujo, registrar_solo, registrar_solo_por, monto_habitual").eq("clave", clave).eq("correo_cuenta", correoCuenta).maybeSingle();
  if (hay) return hay;
  const { data } = await supabase
    .from("fac_suscripciones")
    .insert({
      clave,
      servicio: cual.nombre,
      proveedor: cobro.proveedor,
      correo_cuenta: correoCuenta,
      responsable_id: persona.id,
      responsable_nombre: persona.nombre,
      moneda: cobro.moneda,
      tarjeta4: cobro.tarjeta4,
    })
    .select("id, unidad_id, tipo_id, cuenta_id, en_eerr, en_flujo, registrar_solo, registrar_solo_por, monto_habitual")
    .single();
  return data;
}

export interface ResultadoLectura {
  revisados: number;
  encontradas: number;
  registradasSolas: number;
  quedan: number;
  avisos: string[];
}

/**
 * Lee una tanda de uno de los correos de la persona: busca, salta los ya vistos, la IA decide y lo que es cobro queda como factura «por
 * revisar» (o entra sola al libro si su suscripción lo tiene encendido). Devuelve cuántos quedan para la siguiente tanda.
 */
export async function leerTandaDeCorreos(supabase: SupabaseClient, persona: Persona, conexionId: string, porTanda = POR_TANDA): Promise<ResultadoLectura | { error: string }> {
  const cfg = configGmail();
  if (!cfg) return { error: "Falta configurar la conexión con Google (variables GMAIL_* y FACTURAS_TOKEN_KEY)." };
  const env = await credenciales();
  if (!env.ANTHROPIC_API_KEY && !openaiConectado(env)) return { error: "La lectura con IA está apagada: falta ANTHROPIC_API_KEY u OPENAI_API_KEY." };
  const c = await leerConexionGmail(supabase, persona.id, conexionId);
  if (!c) return { error: "Ese correo ya no está conectado." };
  if ("error" in c) return c;
  const anotarError = (m: string) => supabase.from("fac_gmail").update({ ultimo_error: m.slice(0, 1000), actualizado_en: new Date().toISOString() }).eq("id", c.id);
  try {
    const token = await tokenGmail(supabase, cfg, c);
    const ids = await buscarMensajes(token, consultaGmail(c.leer_desde), MAXIMO_BUSQUEDA);
    const vistos = await traerTodasConError<{ gmail_id: string }>((d, h) => supabase.from("fac_correos_vistos").select("gmail_id").eq("usuario_id", persona.id).order("gmail_id").range(d, h));
    if (vistos.error) return { error: "No se pudieron leer los correos ya vistos." };
    const yaVistos = new Set((vistos.data ?? []).map((v) => v.gmail_id));
    const pendientes = ids.filter((id) => !yaVistos.has(id));
    const tanda = pendientes.slice(0, porTanda);
    const cliente = env.ANTHROPIC_API_KEY ? new Anthropic() : null;
    // Los nombres ya usados en esa cuenta, para que la IA no llame distinto al mismo servicio. Si no se pueden leer, se sigue sin ellos.
    const previas = tanda.length ? await supabase.from("fac_facturas").select("servicio").eq("correo_cuenta", c.correo).neq("estado", "descartada").order("creado_en", { ascending: false }).limit(500) : null;
    const servicios = serviciosConocidos(((previas?.data ?? []) as { servicio: string | null }[]).map((f) => f.servicio));
    const res: ResultadoLectura = { revisados: 0, encontradas: 0, registradasSolas: 0, quedan: pendientes.length - tanda.length, avisos: [] };

    const unCorreo = async (id: string) => {
      const correo = leerMensajeGmail(await traerMensaje(token, id));
      if (!correo) return;
      const pdf = await pdfDelCorreo(token, correo);
      const cobro = await leerConIa(cliente, persona, correo, pdf?.bytes ?? null, servicios);
      if ("error" in cobro) {
        res.avisos.push(`«${correo.asunto.slice(0, 60)}»: ${cobro.error}`);
        return; // no se marca visto: se reintenta en la próxima tanda
      }
      res.revisados++;
      if (cobro.esCobro) {
        const nueva = await guardarFactura(supabase, persona, c.correo, correo, cobro, pdf);
        if (typeof nueva === "object") {
          res.revisados--;
          res.avisos.push(`«${correo.asunto.slice(0, 60)}»: ${nueva.error}`);
          return;
        }
        if (nueva === "nueva") res.encontradas++;
        if (nueva === "sola") {
          res.encontradas++;
          res.registradasSolas++;
        }
      }
      await supabase.from("fac_correos_vistos").upsert({ usuario_id: persona.id, gmail_id: id }, { onConflict: "usuario_id,gmail_id", ignoreDuplicates: true });
    };
    for (let i = 0; i < tanda.length; i += EN_PARALELO) {
      await Promise.all(tanda.slice(i, i + EN_PARALELO).map((id) => unCorreo(id).catch((e) => res.avisos.push(e instanceof Error ? e.message : "Un correo no se pudo leer."))));
    }
    res.quedan += tanda.length - res.revisados;
    await supabase.from("fac_gmail").update({ ultima_lectura: new Date().toISOString(), ultimo_error: null, actualizado_en: new Date().toISOString() }).eq("id", c.id);
    return res;
  } catch (e) {
    const m = e instanceof Error ? e.message : "No se pudo leer el correo.";
    await anotarError(m);
    return { error: m };
  }
}

/** Guarda la factura (sin repetir la misma de otro buzón), su PDF y su suscripción; la registra sola si corresponde. */
async function guardarFactura(
  supabase: SupabaseClient,
  persona: Persona,
  correoCuenta: string,
  correo: CorreoLeido,
  cobro: CobroLeido,
  pdf: { bytes: Buffer; nombre: string } | null,
): Promise<"nueva" | "sola" | "repetida" | { error: string }> {
  const clave = claveServicio(cobro.servicio ?? cobro.proveedor);
  const fecha = cobro.fecha ?? correo.fecha?.slice(0, 10) ?? null;
  // La misma factura puede llegar a dos personas (copia): mismo servicio, número, monto, fecha y dominio del remitente. Sin comparar el
  // remitente, un correo falso con el número de una factura real futura haría que la real se descarte como «repetida».
  if (clave && cobro.numero) {
    const { data: iguales } = await supabase.from("fac_facturas").select("remitente, fecha").eq("clave_servicio", clave).eq("numero", cobro.numero).eq("total", cobro.total).order("creado_en", { ascending: false }).limit(50);
    if (((iguales ?? []) as { remitente: string | null; fecha: string | null }[]).some((x) => esLaMismaFactura(x, { remitente: correo.de, fecha }))) return "repetida";
  }
  const cuenta = correoDe(correo.para) ?? correoCuenta;
  const sus = await suscripcionDe(supabase, cobro, cuenta.endsWith("@ecomfive.io") ? cuenta : correoCuenta, persona);
  let archivoRuta: string | null = null;
  if (pdf) {
    const ruta = `facturas-equipo/${persona.id}/${correo.id}-${nombreArchivoSeguro(pdf.nombre, "factura.pdf")}`;
    const { error } = await supabase.storage.from(BUCKET_COMPROBANTES).upload(ruta, pdf.bytes, { contentType: "application/pdf", upsert: true });
    if (!error) archivoRuta = ruta;
  }
  const { data: f, error } = await supabase
    .from("fac_facturas")
    .insert({
      usuario_id: persona.id,
      usuario_nombre: persona.nombre,
      origen: "gmail",
      gmail_id: correo.id,
      correo_cuenta: correoCuenta,
      remitente: correo.de,
      asunto: correo.asunto,
      recibido_en: correo.fecha,
      servicio: cobro.servicio ?? cobro.proveedor,
      clave_servicio: clave,
      proveedor: cobro.proveedor,
      fecha,
      total: cobro.total,
      moneda: cobro.moneda,
      itbms: cobro.itbms,
      numero: cobro.numero,
      concepto: [cobro.concepto, cobro.cuentaDelServicio].filter(Boolean).join(" · ").slice(0, 200) || null,
      periodicidad: cobro.periodicidad,
      tarjeta4: cobro.tarjeta4,
      archivo_ruta: archivoRuta,
      archivo_nombre: pdf?.nombre ?? null,
      suscripcion_id: sus?.id ?? null,
    })
    .select("id")
    .single();
  if (error || !f) {
    // 23505: ya estaba (la misma tanda en dos pestañas). Cualquier otro error no marca el correo visto: se reintenta.
    if (error?.code === "23505") return "repetida";
    if (archivoRuta) await supabase.storage.from(BUCKET_COMPROBANTES).remove([archivoRuta]);
    return { error: `No se pudo guardar la factura: ${error?.message ?? "sin respuesta"}` };
  }
  if (!sus) return "nueva";
  await actualizarRitmo(supabase, sus.id as string);
  // Registrar sola: encendido, con tienda y tipo, en dólares y cerca del monto habitual (±20 %).
  const habitual = sus.monto_habitual === null ? null : Number(sus.monto_habitual);
  const cerca = habitual !== null && cobro.total !== null && Math.abs(cobro.total - habitual) <= Math.max(1, habitual * 0.2);
  if (sus.registrar_solo && sus.unidad_id && sus.tipo_id && cobro.moneda === "USD" && cerca && cobro.fecha && (await remitenteConocido(supabase, sus.id as string, f.id as string, correo))) {
    const r = await registrarFacturaEnLibro(
      supabase,
      f.id as string,
      {
        unidadId: sus.unidad_id as string,
        tipoId: sus.tipo_id as string,
        cuentaId: (sus.cuenta_id as string | null) ?? null,
        enEerr: sus.en_eerr !== false,
        enFlujo: sus.en_flujo !== false,
        mes: cobro.fecha.slice(0, 7),
        fechaPago: cobro.fecha,
        monto: cobro.total!,
        descripcion: descripcionFactura({ servicio: cobro.servicio, concepto: cobro.concepto, numero: cobro.numero }),
      },
      { id: (sus.registrar_solo_por as string | null) ?? persona.id, nombre: "Automático" },
      true,
    );
    if (!("error" in r)) return "sola";
  }
  return "nueva";
}

/**
 * Para entrar sola al libro, el remitente tiene que estar comprobado por Google (DMARC) y su dominio tiene que ser el de una factura
 * de esa misma suscripción que una persona ya registró a mano. Así un correo falso (o de un dominio parecido) queda por revisar.
 */
async function remitenteConocido(supabase: SupabaseClient, suscripcionId: string, facturaId: string, correo: CorreoLeido): Promise<boolean> {
  if (!correo.dominioVerificado) return false;
  const { data } = await supabase
    .from("fac_facturas")
    .select("remitente")
    .eq("suscripcion_id", suscripcionId)
    .eq("estado", "en_libro")
    .eq("automatica", false)
    .neq("id", facturaId)
    .order("recibido_en", { ascending: false })
    .limit(50);
  return (data ?? []).some((x) => dominioDe(String(x.remitente ?? "")) === correo.dominioVerificado);
}

export const descripcionFactura = (f: { servicio: string | null; concepto: string | null; numero: string | null }) =>
  [f.servicio, f.concepto, f.numero ? `Fact. ${f.numero}` : null].filter(Boolean).join(" · ").slice(0, 500) || "Factura";

export interface DatosLibro {
  unidadId: string;
  tipoId: string;
  cuentaId: string | null;
  enEerr: boolean;
  enFlujo: boolean;
  /** AAAA-MM */
  mes: string;
  fechaPago: string | null;
  /** En dólares. */
  monto: number;
  descripcion: string;
}

/**
 * Pasa una factura al Libro de movimientos: crea el movimiento (origen «manual», con el número de factura y el ITBMS), le
 * copia el PDF como comprobante, marca la factura «en el libro» y deja en su suscripción la tienda, el tipo y la forma de pago
 * para las próximas. Un mes cerrado lo rechaza la base.
 */
export async function registrarFacturaEnLibro(
  supabase: SupabaseClient,
  facturaId: string,
  d: DatosLibro,
  quien: Persona,
  automatica = false,
): Promise<{ movimientoId: string; aviso?: string } | { error: string }> {
  const { data: f } = await supabase.from("fac_facturas").select("id, estado, numero, itbms, total, moneda, archivo_ruta, archivo_nombre, suscripcion_id").eq("id", facturaId).maybeSingle();
  if (!f) return { error: "La factura no existe." };
  if (f.estado === "en_libro") return { error: "Esa factura ya está en el libro." };
  const total = f.total === null ? null : Number(f.total);
  const enOtraMoneda = f.moneda !== "USD" && total !== null && total > 0;
  const { data: mov, error } = await supabase
    .from("fin_movimientos")
    .insert({
      periodo: `${d.mes}-01`,
      fecha_registro: hoyPanama(),
      fecha_pago: d.fechaPago,
      fecha_servicio: null,
      unidad_id: d.unidadId,
      tipo_id: d.tipoId,
      descripcion: d.descripcion,
      monto: Math.round(d.monto * 100) / 100,
      cuenta_id: d.cuentaId,
      en_eerr: d.enEerr,
      en_flujo: d.enFlujo,
      origen: ORIGEN_MANUAL,
      creado_por: quien.id,
      factura_numero: f.numero,
      itbms: f.itbms === null ? null : Number(f.itbms),
      ...(enOtraMoneda ? { moneda: f.moneda, monto_original: total, tasa_usd: Math.round((d.monto / total!) * 1e6) / 1e6 } : {}),
    })
    .select("id")
    .single();
  if (error || !mov) return { error: /cerrad/i.test(error?.message ?? "") ? "Ese mes ya está cerrado: elige otro mes o pide que lo abran." : `No se pudo guardar en el libro: ${error?.message ?? "sin respuesta"}` };
  const movimientoId = mov.id as string;
  let aviso: string | undefined;
  if (f.archivo_ruta) {
    const destino = `movimientos/${movimientoId}/${String(f.archivo_ruta).split("/").pop()}`;
    const copia = await supabase.storage.from(BUCKET_COMPROBANTES).copy(f.archivo_ruta as string, destino);
    const r = copia.error ? { error: "No se pudo copiar el PDF." } : await registrarArchivo(movimientoId, destino, (f.archivo_nombre as string | null) ?? "factura.pdf", quien.id);
    if (r.error) aviso = `El movimiento quedó, pero el PDF no: ${r.error}`;
  }
  const ahora = new Date().toISOString();
  await supabase
    .from("fac_facturas")
    .update({ estado: "en_libro", movimiento_id: movimientoId, automatica, revisado_por: automatica ? null : quien.id, revisado_por_nombre: quien.nombre, revisado_en: ahora, nota: null, actualizado_en: ahora })
    .eq("id", facturaId);
  if (f.suscripcion_id && !automatica) {
    await supabase
      .from("fac_suscripciones")
      .update({ unidad_id: d.unidadId, tipo_id: d.tipoId, cuenta_id: d.cuentaId, en_eerr: d.enEerr, en_flujo: d.enFlujo, actualizado_en: ahora })
      .eq("id", f.suscripcion_id);
  }
  return { movimientoId, aviso };
}
