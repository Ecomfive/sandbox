import { credenciales, type Credenciales } from "@/lib/espacios/credenciales";
import { after, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { extraerEventosCuenta, hayCamposNuevos, resumenDeAviso } from "@/lib/whatsapp/eventos";
import { extraerAviso } from "@/lib/whatsapp/extraer";
import { guardarEditados, guardarEntrantes, guardarEstados, guardarRevocados } from "@/lib/whatsapp/guardar";
import { guardarAvisoCrudo, traeHistorial } from "@/lib/whatsapp/historial-meta";
import { aplicarEventosCuenta } from "@/lib/whatsapp/plantillas-servidor";
import { NUMERO_360_SIN_ID } from "@/lib/whatsapp/proveedor";
import { clavesPropias360, filtrarAviso360, numeroPrincipal360, numerosConClaveApi360, puerta360, type Contexto360 } from "@/lib/whatsapp/webhook-360";
import { enEspacioDelAviso, espacioDeLaPalabra } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// El historial del celular (`history`) llega en tandas grandes: hasta lo que acepta Vercel (4,5 MB).
const MAX_CUERPO = 4_400_000;

/**
 * El webhook de WhatsApp por 360dialog (28 oct 2026, ver `src/lib/whatsapp/proveedor.ts`). 360dialog reenvía los avisos de Meta con el
 * mismo formato (mensajes, estados y ecos del celular) pero **sin firma**: la única puerta es la palabra secreta de la dirección
 * (`/api/whatsapp/360dialog/<clave>`), comparada en tiempo constante. Sin ninguna configurada, todo se rechaza. Se registra
 * desde la bandeja con «Conectar el webhook de 360dialog». Se contesta enseguida y se guarda después.
 * Auditoría de seguridad, 7 dic 2026 (`src/lib/whatsapp/webhook-360.ts`): la palabra puede ser la propia de un número
 * (`D360_WEBHOOK_CLAVE_<dígitos>`) o la compartida (`D360_WEBHOOK_CLAVE`, solo para los números sin la suya), y de cada aviso solo se
 * queda lo de los números de la empresa que esa palabra puede escribir; lo demás se descarta sin guardarlo.
 * Si algo descartado es de un número de la empresa que llegó por la dirección que no es la suya (ya tiene su palabra propia pero 360dialog
 * sigue mandando a la compartida, o al revés), se guarda lo permitido y se responde 409 para que 360dialog lo reintente en vez de perderlo
 * callado (revisión de la auditoría, 7 dic 2026). Lo de números que no son de la empresa se descarta con 200.
 */
async function atenderPost(request: Request, { params }: { params: Promise<{ clave: string }> }) {
  const { clave } = await params;
  const env = await credenciales();
  const puerta = puerta360(clave, env);
  if (!puerta) return new NextResponse("Not Found", { status: 404 });
  const largo = Number(request.headers.get("content-length") ?? 0);
  if (largo > MAX_CUERPO) return new NextResponse("Payload Too Large", { status: 413 });
  const crudo = await request.text();
  if (crudo.length > MAX_CUERPO) return new NextResponse("Payload Too Large", { status: 413 });
  let recibido: unknown;
  try {
    recibido = JSON.parse(crudo);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }
  // Los números de la empresa: sin poder leerlos no se sabe qué aceptar, así que se responde 500 y 360dialog lo reintenta.
  const ctx = await contexto360(env);
  if (!ctx) return new NextResponse("Error", { status: 500 });
  const { aviso, descartados, otraPuerta } = filtrarAviso360(recibido, puerta, ctx);
  // Solo cuántos y por qué puerta, nunca el contenido ni la palabra.
  if (descartados) console.warn(`[whatsapp] 360dialog: se descartaron ${descartados} cambios (${otraPuerta} de números de la empresa que tienen otra dirección; el resto, de números que no son de la empresa) en la dirección ${puerta.tipo === "propia" ? "propia de un número" : "compartida"}`);
  // Si llega algo que la bandeja no entiende (o de otra forma), queda una línea en los registros: solo nombres, nunca el contenido.
  const resumen = resumenDeAviso(aviso);
  if (hayCamposNuevos(resumen.campos)) console.log(`[whatsapp] ${"360dialog"} aviso con campos: ${resumen.campos.join(", ") || "(ninguno)"}; claves: ${resumen.claves.join(", ")}`);
  // El historial y los contactos del celular llegan una sola vez: se guardan tal cual antes de contestar (historial-meta.ts).
  if (traeHistorial(resumen.campos) && !(await guardarAvisoCrudo(descartados ? JSON.stringify(aviso) : crudo, resumen.campos))) return new NextResponse("No se pudo guardar", { status: 500 });
  const { mensajes, estados, ecos, revocados, editados } = extraerAviso(aviso, NUMERO_360_SIN_ID);
  // Plantillas aprobadas o rechazadas, calidad, categoría, límite del número y restricciones de la cuenta.
  const eventos = extraerEventosCuenta(aviso, true);
  const guardar = async () => {
    await aplicarEventosCuenta(createServiceClient(), eventos);
    await guardarEntrantes(mensajes);
    await guardarEntrantes(ecos, true);
    await guardarEstados(estados);
    // Lo que se borró «para todos» en WhatsApp se marca, nunca se borra aquí.
    await guardarRevocados(revocados);
    await guardarEditados(editados);
  };
  const hayAlgo = mensajes.length || estados.length || ecos.length || eventos.length || revocados.length || editados.length;
  if (otraPuerta) {
    // Lo permitido se guarda antes de contestar (los mensajes no se repiten al reintentar: `wa_id` único) y el 409 hace que 360dialog reintente
    // lo de ese número; entra cuando su webhook apunte a su propia dirección («Conectar el webhook de 360dialog» en la bandeja del CRM).
    if (hayAlgo) await guardar();
    return new NextResponse("Número de la empresa en otra dirección del webhook", { status: 409 });
  }
  if (hayAlgo) after(guardar);
  return NextResponse.json({ mensajes: mensajes.length, estados: estados.length, ecos: ecos.length, eventos: eventos.length, revocados: revocados.length, editados: editados.length });
}

/** Los números de la empresa registrados y los previstos, y las claves del servidor. Null si no se pudo leer la base. */
async function contexto360(env: Credenciales): Promise<Contexto360 | null> {
  const supabase = createServiceClient();
  const [numeros, previstos] = await Promise.all([
    supabase.from("whatsapp_numeros").select("phone_number_id, numero"),
    supabase.from("whatsapp_numeros_previstos").select("digitos"),
  ]);
  if (numeros.error) {
    console.error(`[whatsapp] 360dialog: no se pudieron leer los números de la empresa: ${numeros.error.message}`);
    return null;
  }
  return {
    registrados: (numeros.data ?? []).map((n) => ({ phoneNumberId: String(n.phone_number_id), numero: (n.numero as string | null) ?? null })),
    // Sin la migración 0210 no hay previstos: no es un error.
    // Más el número principal anunciado en `D360_NUMERO`.
    previstos: [...(previstos.error ? [] : (previstos.data ?? []).map((p) => String(p.digitos))), ...numeroPrincipal360(env)],
    conClaveApi: numerosConClaveApi360(env),
    propias: clavesPropias360(env),
    sandbox: env.D360_SANDBOX === "1",
  };
}

export const POST = enEspacioDelAviso(espacioDeLaPalabra, atenderPost);
