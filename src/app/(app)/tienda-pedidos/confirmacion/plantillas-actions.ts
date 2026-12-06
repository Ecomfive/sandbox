"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { nombreArchivoSeguro, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import {
  crearPlantillaEnIcomfly,
  enviarBorradorAMetaEnIcomfly,
  listarBorradoresYEstadosPlantillas,
  plantillasAprobadas,
  type PlantillaChat,
} from "@/lib/tienda/chat-tienda-datos";
import { conexionesIcomfly } from "@/lib/tienda/icomfly";
import type { BorradorPlantilla, DatosNuevaPlantilla } from "@/lib/tienda/plantillas-icomfly";
import { detectarArchivoWhatsapp, MAX_BYTES_ENVIO } from "@/lib/whatsapp/archivos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion"];
const BUCKET_MEDIA = "whatsapp-importados";

async function validarTiendaConectada(
  tiendaId: string,
  escritura: boolean,
): Promise<
  | { error: string }
  | {
      usuario: Awaited<ReturnType<typeof requireAlgunModulo>>;
      supabase: ReturnType<typeof createServiceClient>;
      tiendaId: string;
      tiendaNombre: string;
    }
> {
  const usuario = await requireAlgunModulo(MODULOS, escritura);
  if (!UUID.test(String(tiendaId))) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: t } = await supabase
    .from("tiendas")
    .select("id, nombre")
    .eq("id", tiendaId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (!t || (await sinAccesoATiendas(supabase, [t.id as string]))) {
    return { error: "No tienes acceso a esa tienda." };
  }
  const con = await conexionesIcomfly(supabase, [t.id as string]);
  if (!con?.get(t.id as string)?.conectado) {
    return { error: "La tienda no está conectada a iComfly." };
  }
  return { usuario, supabase, tiendaId: t.id as string, tiendaNombre: t.nombre as string };
}

export interface ResumenPlantillasTienda {
  aprobadas: PlantillaChat[];
  borradores: BorradorPlantilla[];
  estados: BorradorPlantilla[];
}

export async function cargarPlantillasTienda(
  tiendaId: string,
): Promise<ResumenPlantillasTienda | { error: string }> {
  const ctx = await validarTiendaConectada(tiendaId, false);
  if ("error" in ctx) return ctx;
  const [aprobadas, extra] = await Promise.all([
    plantillasAprobadas(ctx.supabase, ctx.tiendaId, true),
    listarBorradoresYEstadosPlantillas(ctx.supabase, ctx.tiendaId),
  ]);
  if (!Array.isArray(aprobadas)) return aprobadas;
  if ("error" in extra) return { aprobadas, borradores: [], estados: [] };
  return { aprobadas, borradores: extra.borradores, estados: extra.estados };
}

export async function prepararMediaPlantilla(
  tiendaId: string,
  nombre: string,
  tamano: number,
): Promise<{ ruta: string; token: string } | { error: string }> {
  const ctx = await validarTiendaConectada(tiendaId, true);
  if ("error" in ctx) return ctx;
  if (!Number.isFinite(tamano) || tamano <= 0) return { error: "El archivo está vacío." };
  if (tamano > MAX_BYTES_ENVIO) {
    return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  }
  const ruta = `tienda-plantillas/${ctx.tiendaId}/${crypto.randomUUID()}-${nombreArchivoSeguro(nombre)}`;
  const { data, error } = await ctx.supabase.storage.from(BUCKET_MEDIA).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida del encabezado." };
  return { ruta, token: data.token };
}

export async function crearPlantillaTienda(entrada: {
  tiendaId: string;
  datos: DatosNuevaPlantilla;
  enviarAMeta: boolean;
  rutaMedia?: string | null;
  nombreMedia?: string | null;
}): Promise<{ ok: true; enviadaAMeta: boolean; aviso?: string } | { error: string }> {
  const ctx = await validarTiendaConectada(entrada?.tiendaId, true);
  if ("error" in ctx) return ctx;

  const datos: DatosNuevaPlantilla = { ...entrada.datos };
  if (entrada.rutaMedia) {
    const carpeta = `tienda-plantillas/${ctx.tiendaId}/`;
    if (!rutaEnCarpeta(entrada.rutaMedia, carpeta)) return { error: "Archivo multimedia no válido." };
    const quitar = () => ctx.supabase.storage.from(BUCKET_MEDIA).remove([entrada.rutaMedia!]).catch(() => undefined);
    const { data: archivo, error: errBajada } = await ctx.supabase.storage.from(BUCKET_MEDIA).download(entrada.rutaMedia);
    if (errBajada || !archivo) return { error: "El archivo del encabezado no llegó. Inténtalo de nuevo." };
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const clase = detectarArchivoWhatsapp(bytes, entrada.nombreMedia || "encabezado");
    if ("error" in clase) {
      await quitar();
      return { error: clase.error };
    }
    const { data: firmada, error: errUrl } = await ctx.supabase.storage
      .from(BUCKET_MEDIA)
      .createSignedUrl(entrada.rutaMedia, 3600);
    if (errUrl || !firmada?.signedUrl) {
      await quitar();
      return { error: "No se pudo generar el enlace del encabezado." };
    }
    datos.encabezadoMediaUrl = firmada.signedUrl;
  }

  const r = await crearPlantillaEnIcomfly(ctx.supabase, ctx.tiendaId, datos, entrada.enviarAMeta);
  if ("error" in r) return r;

  await registrarAuditoria({
    accion: r.enviadaAMeta ? "chat_tienda_enviar_plantilla_meta" : "chat_tienda_crear_plantilla",
    entidad: "tiendas",
    entidadId: ctx.tiendaId,
    detalle: `${ctx.tiendaNombre}: creó plantilla «${datos.nombre}» en iComfly${r.enviadaAMeta ? " y la envió a Meta" : ""}`,
  });
  return r;
}

export async function enviarPlantillaMetaTienda(entrada: {
  tiendaId: string;
  id?: string | null;
  nombre: string;
  idioma: string;
}): Promise<{ ok: true } | { error: string }> {
  const ctx = await validarTiendaConectada(entrada?.tiendaId, true);
  if ("error" in ctx) return ctx;
  const r = await enviarBorradorAMetaEnIcomfly(ctx.supabase, ctx.tiendaId, {
    id: entrada.id,
    nombre: entrada.nombre,
    idioma: entrada.idioma,
  });
  if ("error" in r) return r;
  await registrarAuditoria({
    accion: "chat_tienda_enviar_plantilla_meta",
    entidad: "tiendas",
    entidadId: ctx.tiendaId,
    detalle: `${ctx.tiendaNombre}: envió la plantilla «${entrada.nombre}» a aprobación de Meta`,
  });
  return { ok: true };
}
