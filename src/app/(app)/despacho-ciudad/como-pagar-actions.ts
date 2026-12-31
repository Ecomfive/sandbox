"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { CUENTA_ESPACIO_NUEVO, esGrupoPago, leerCuenta } from "@/lib/despacho/como-pagar";
import { BUCKET_COMO_PAGAR } from "@/lib/despacho/como-pagar-servidor";
import { tiendasDeMensaje } from "@/lib/despacho/mensajes-contacto-servidor";
import { CLAVE_PLANTILLAS, DATOS_MENSAJE, LARGO_PLANTILLA, leerPlantillas, limpiarPlantilla, marcasDesconocidas, tiendaDeMensaje } from "@/lib/despacho/mensajes-contacto";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

// Envíos Delivery › Cuentas de repartidores › Cobro en la app (28 dic 2026, pedido de María José): lo que el repartidor le muestra al cliente para
// pagar (QR de Yappy y cuenta, por grupo de tiendas) y a quién le sale MiPOS, sin pedirlo a técnica. Migración 1244.
// Desde el 31 dic 2026 cada parte tiene su permiso (migración 1271): el cobro, `despacho-ciudad-cobro` (solo María José); los mensajes, `despacho-ciudad-cuentas`.

type Resultado = { error?: string };
const SIN_MIGRACION = "Falta correr en Supabase la migración 1244 (Cómo pagar y MiPOS).";
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const exigirCobro = () => exigirAcceso({ modulo: "despacho-ciudad-cobro", escritura: true, todaLaEmpresa: true });

function refrescar() {
  for (const p of ["/despacho-ciudad/repartidores", "/repartidor", "/repartidor/como-pagar"]) revalidatePath(p);
}

/** Guarda la cuenta de un grupo de tiendas; con una foto nueva, el QR de Yappy cambia por esa. */
export async function guardarCuentaPago(grupo: string, datos: FormData): Promise<Resultado> {
  const acceso = await exigirCobro();
  if (!acceso.usuario) return { error: acceso.error };
  const admin = acceso.usuario;
  if (!esGrupoPago(grupo)) return { error: "Grupo no válido." };
  const supabase = createServiceClient();
  const { data: actual, error: eLeer } = await supabase.from("despacho_como_pagar").select("id, qr_ruta").eq("grupo", grupo).maybeSingle();
  if (eLeer) return { error: SIN_MIGRACION };
  const deInicio = (await esEspacioPrincipal()) ? undefined : CUENTA_ESPACIO_NUEVO;
  const c = leerCuenta(grupo, {
    nombre: datos.get("nombre"),
    yappy: datos.get("yappy") === "on",
    yappy_usuario: datos.get("yappy_usuario"),
    banco: datos.get("banco"),
    tipo_cuenta: datos.get("tipo_cuenta"),
    numero: datos.get("numero"),
    titular: datos.get("titular"),
    aviso: datos.get("aviso"),
  }, deInicio);
  let qrRuta = (actual?.qr_ruta as string | null) ?? null;
  const archivo = datos.get("qr");
  if (archivo instanceof File && archivo.size > 0) {
    const ext = TIPOS[archivo.type];
    if (!ext) return { error: "El QR tiene que ser una imagen (JPG, PNG o WEBP)." };
    if (archivo.size > 5 * 1024 * 1024) return { error: "La imagen del QR pasa de 5 MB." };
    const ruta = `como-pagar/${grupo}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET_COMO_PAGAR).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
    if (error) return { error: "No se pudo subir la imagen del QR." };
    qrRuta = `storage:${ruta}`;
  }
  const fila = {
    nombre: c.nombre,
    yappy: c.yappy,
    yappy_usuario: c.yappyUsuario,
    qr_ruta: qrRuta,
    banco: c.banco,
    tipo_cuenta: c.tipoCuenta,
    numero: c.numero,
    titular: c.titular,
    aviso: c.aviso,
    actualizado_en: new Date().toISOString(),
    actualizado_por_nombre: admin.nombre ?? admin.email ?? null,
  };
  const { error } = actual ? await supabase.from("despacho_como_pagar").update(fila).eq("id", actual.id as string) : await supabase.from("despacho_como_pagar").insert({ grupo, ...fila });
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  await registrarAuditoria({
    accion: "como_pagar",
    entidad: "despacho_como_pagar",
    entidadId: grupo,
    detalle: `${c.nombre}: ${c.yappy ? `Yappy ${c.yappyUsuario ?? ""}` : "sin Yappy"} · ${[c.banco, c.tipoCuenta, c.numero].filter(Boolean).join(" ") || "sin cuenta"}${archivo instanceof File && archivo.size > 0 ? " · QR nuevo" : ""}`,
  });
  refrescar();
  return {};
}

/** El mensaje de WhatsApp de una tienda en la app (30 dic 2026); vacío vuelve al de siempre. */
export async function guardarMensajeContacto(tienda: string, texto: string): Promise<Resultado> {
  const acceso = await exigirAcceso({ modulo: "despacho-ciudad-cuentas", escritura: true, todaLaEmpresa: true });
  if (!acceso.usuario) return { error: acceso.error };
  const tiendas = await tiendasDeMensaje();
  const cual = tiendaDeMensaje(tienda, tiendas);
  if (!cual) return { error: "Tienda no válida." };
  if (String(texto ?? "").length > LARGO_PLANTILLA) return { error: `El mensaje pasa de ${LARGO_PLANTILLA} letras.` };
  const limpio = limpiarPlantilla(texto);
  const malas = marcasDesconocidas(limpio);
  if (malas.length) return { error: `${malas.join(", ")} no existe: usa ${DATOS_MENSAJE.map((d) => d.marca).join(", ")}.` };
  const supabase = createServiceClient();
  const { data, error: eLeer } = await supabase.from("ven_config").select("valor").eq("clave", CLAVE_PLANTILLAS).maybeSingle();
  if (eLeer) return { error: "No se pudo guardar. Vuelve a probar." };
  const antes = leerPlantillas(data?.valor, tiendas);
  const valor = { ...antes, [cual]: limpio };
  const { error } = await supabase.from("ven_config").upsert({ clave: CLAVE_PLANTILLAS, valor, actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  await registrarAuditoria({ accion: "mensaje_app_delivery", entidad: "ven_config", entidadId: CLAVE_PLANTILLAS, detalle: `${cual}: ${limpio || "vuelve al mensaje de siempre"}`.slice(0, 700) });
  refrescar();
  return {};
}

/** Activa o quita MiPOS (punto de venta) a un repartidor. */
export async function cambiarMipos(deliveryId: string, usaMipos: boolean): Promise<Resultado> {
  const acceso = await exigirCobro();
  if (!acceso.usuario) return { error: acceso.error };
  if (!esUuid(deliveryId)) return { error: "Repartidor no válido." };
  const { data, error } = await createServiceClient().from("despacho_deliverys").update({ usa_mipos: usaMipos === true }).eq("id", deliveryId).select("nombre").maybeSingle();
  if (error) return { error: SIN_MIGRACION };
  if (!data) return { error: "Ese repartidor ya no existe." };
  await registrarAuditoria({ accion: "mipos_repartidor", entidad: "despacho_deliverys", entidadId: deliveryId, detalle: `${data.nombre}: MiPOS ${usaMipos ? "activado" : "quitado"}` });
  refrescar();
  return {};
}
