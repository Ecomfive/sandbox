"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { encolarCambio } from "@/lib/publicaciones/cambios-dropi";
import type { FotoCrear } from "@/lib/publicaciones/crear-dropi";
import { unaPorFoto } from "@/lib/publicaciones/fotos-dropi";
import { MAX_FOTOS_GALERIA, resumenGaleria } from "@/lib/publicaciones/galeria-dropi";
import { createServiceClient } from "@/lib/supabase/server";

// Las fotos de una publicación copiadas de Dropi al sistema (migración 0153): las lee la sección «Fotos» de su ficha. Basta poder abrir
// Gestión de IDs Dropi y ver el país de la publicación. Devuelve el error como valor.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FotoPublicacion {
  id: string;
  nombre: string;
  url: string;
  principal: boolean;
  enDropi: boolean;
  /** El producto de Dropi del que salió. */
  dropiId: number | null;
  copiadaEn: string;
}

export async function obtenerFotosPublicacion(id: string): Promise<{ fotos: FotoPublicacion[] } | { error: string }> {
  const usuario = await requireModulo("publicaciones-dropi");
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Publicación no válida." };
  const supabase = createServiceClient();
  const { data: pub } = await supabase.from("dropi_publicaciones").select("pais_id").eq("id", id).maybeSingle();
  if (!pub || !(await puedeVerPaisId(supabase, usuario.paisesPermitidos, pub.pais_id as string))) return { error: "La publicación ya no existe o no es de tus países." };
  const { data, error } = await supabase
    .from("dropi_publicacion_fotos")
    .select("id, nombre, url, ruta, principal, en_dropi, dropi_producto_id, creado_en")
    .eq("publicacion_id", id)
    .order("en_dropi", { ascending: false })
    .order("principal", { ascending: false })
    .order("orden");
  if (error) return /does not exist|schema cache/i.test(error.message) ? { error: "Falta correr en Supabase la migración 0153." } : { error: "No se pudieron leer las fotos." };
  // Una misma foto subida varias veces a Dropi se ve una sola vez, aunque tenga otro nombre (la primera de la lista: la que sigue en
  // Dropi o la principal).
  return {
    fotos: unaPorFoto((data ?? []).map((f) => ({ ...f, nombre: f.nombre as string, ruta: f.ruta as string | null })))
      .map((f) => ({
        id: f.id as string,
        nombre: f.nombre as string,
        url: f.url as string,
        principal: !!f.principal,
        enDropi: !!f.en_dropi,
        dropiId: f.dropi_producto_id == null ? null : Number(f.dropi_producto_id),
        copiadaEn: f.creado_en as string,
      })),
  };
}

const BUCKET = "wms-productos";
const MAX_BYTES_FOTO = 10 * 1024 * 1024;
const urlPublica = (ruta: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${ruta}`;
const rutaSubida = (publicacionId: string) => new RegExp(`^publicaciones/${publicacionId}/galeria/[0-9a-f]{8}-[A-Za-z0-9._-]{1,80}$`);

/** La publicación, si es de los países de quien la toca y ya está en Dropi (con ID): las fotos se cambian en un producto que existe. */
async function publicacionConDropi(id: string, paisesPermitidos: Parameters<typeof puedeVerPaisId>[1]) {
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Publicación no válida." } as const;
  const supabase = createServiceClient();
  const { data: pub } = await supabase.from("dropi_publicaciones").select("id, nombre, pais_id, dropi_id, estado_publicacion").eq("id", id).maybeSingle();
  if (!pub || !(await puedeVerPaisId(supabase, paisesPermitidos, pub.pais_id as string))) return { error: "La publicación ya no existe o no es de tus países." } as const;
  if (pub.estado_publicacion === "borrador" || !pub.dropi_id) return { error: "La publicación todavía no está en Dropi: sus fotos se cambian en «Publicar en Dropi»." } as const;
  return { supabase, pub: { id: pub.id as string, nombre: pub.nombre as string, pais_id: pub.pais_id as string, dropi_id: pub.dropi_id as string } } as const;
}

/** Permiso para subir una foto propia a la galería de la publicación (3 dic 2026): el navegador la sube directo a Storage, en la carpeta de la publicación. */
export async function prepararSubidaFotoGaleria(id: string, nombreArchivo: string): Promise<{ ruta: string; token: string; url: string } | { error: string }> {
  const usuario = await requireModuloEscritura("publicaciones-dropi");
  const r = await publicacionConDropi(id, usuario.paisesPermitidos);
  if ("error" in r) return { error: r.error as string };
  const nombre = String(nombreArchivo ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80) || "foto.jpg";
  const ruta = `publicaciones/${r.pub.id}/galeria/${randomUUID().slice(0, 8)}-${nombre}`;
  const { data, error } = await r.supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token, url: urlPublica(ruta) };
}

/** Una foto de la galería pedida: una que ya tiene el sistema (su fila de `dropi_publicacion_fotos`) o una subida desde la ficha (su ruta en Storage). */
export type FotoPedida = { id: string } | { ruta: string };

/**
 * «Cambiar fotos» en la ficha (3 dic 2026, pedido de Hernán): la galería como debe quedar en Dropi, la principal primero. Queda pendiente en la cola de
 * «Aplicar en Dropi» (galeria-dropi.ts), que quita, sube y ordena desde la pestaña de Dropi. Solo fotos de esta publicación: las copias que ya tiene el
 * sistema o archivos subidos a su carpeta que de verdad sean una imagen JPG, PNG o WebP de hasta 10 MB.
 */
export async function cambiarFotosEnDropi(id: string, pedidas: FotoPedida[]): Promise<{ ok: true; detalle: string } | { error: string }> {
  const usuario = await requireModuloEscritura("publicaciones-dropi");
  if (!Array.isArray(pedidas) || pedidas.length === 0) return { error: "Deja al menos una foto: Dropi no admite un producto sin fotos." };
  if (pedidas.length > MAX_FOTOS_GALERIA) return { error: `Hasta ${MAX_FOTOS_GALERIA} fotos.` };
  const r = await publicacionConDropi(id, usuario.paisesPermitidos);
  if ("error" in r) return { error: r.error as string };
  const { supabase, pub } = r;
  const { data: filas, error } = await supabase.from("dropi_publicacion_fotos").select("id, nombre, url, ruta, principal, orden, en_dropi").eq("publicacion_id", pub.id).order("principal", { ascending: false }).order("orden");
  if (error) return { error: "No se pudieron leer las fotos de la publicación." };
  const todas = (filas ?? []) as { id: string; nombre: string; url: string; ruta: string | null; en_dropi: boolean }[];
  const fotos: (FotoCrear & { nueva: boolean })[] = [];
  const subida = rutaSubida(pub.id);
  for (const p of pedidas) {
    if (p && typeof p === "object" && "id" in p && typeof p.id === "string") {
      const fila = todas.find((f) => f.id === p.id);
      if (!fila) return { error: "Una de las fotos ya no está en la publicación: vuelve a abrir la ficha." };
      // Una copia que Dropi ya no lista se vuelve a subir como nueva.
      fotos.push({ url: fila.url, nombre: fila.nombre, nueva: !fila.en_dropi });
      continue;
    }
    const ruta = p && typeof p === "object" && "ruta" in p ? p.ruta : null;
    if (typeof ruta !== "string" || !subida.test(ruta)) return { error: "Una de las fotos no es válida: vuelve a subirla." };
    const { data, error: e } = await supabase.storage.from(BUCKET).download(ruta);
    if (e || !data) return { error: "No se encontró una de las fotos: vuelve a subirla." };
    if (data.size > MAX_BYTES_FOTO) return { error: "Una foto pesa más de 10 MB, que es lo que admite Dropi." };
    const tipo = detectarImagen(new Uint8Array(await data.slice(0, 64).arrayBuffer()));
    if (!tipo || tipo.tipo === "image/gif") return { error: "Una de las fotos no es una imagen JPG, PNG o WebP." };
    fotos.push({ url: urlPublica(ruta), nombre: ruta.split("/").pop() ?? "foto.jpg", nueva: true });
  }
  const unicas = fotos.filter((f, i) => fotos.findIndex((x) => x.url === f.url) === i);
  const actuales = unaPorFoto(todas.filter((f) => f.en_dropi));
  const resumen = resumenGaleria(actuales, unicas);
  if (resumen.sinCambios) return { error: "Las fotos quedaron igual que en Dropi: no hay nada que cambiar." };
  const encolado = await encolarCambio(supabase, pub, { galeria: unicas.map(({ url, nombre }) => ({ url, nombre })) }, { id: usuario.id, nombre: usuario.nombre || usuario.email });
  if ("error" in encolado) return { error: encolado.error };
  const que = [
    resumen.quitar ? `se ${resumen.quitar === 1 ? "quita 1 foto" : `quitan ${resumen.quitar} fotos`}` : "",
    resumen.nuevas ? `se ${resumen.nuevas === 1 ? "sube 1 foto nueva" : `suben ${resumen.nuevas} fotos nuevas`}` : "",
    resumen.rehacer ? "cambia la principal o el orden (se vuelven a subir todas)" : "",
  ]
    .filter(Boolean)
    .join(", ");
  await registrarAuditoria({ accion: "dropi_galeria_pendiente", entidad: "dropi_publicaciones", entidadId: pub.id, detalle: `${pub.nombre}: galería de ${unicas.length} ${unicas.length === 1 ? "foto" : "fotos"} por aplicar en Dropi (${que})` });
  revalidatePath("/publicaciones-dropi");
  return { ok: true, detalle: `Pendiente para Dropi: ${que}. Pulsa «Aplicar en Dropi» con Dropi abierto.` };
}
