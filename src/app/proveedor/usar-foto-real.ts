"use client";

import { useState } from "react";
import { useIdioma } from "@/components/proveedor/idioma-contexto";
import { BUCKET_PROVEEDOR } from "@/lib/proveedor/rutas";
import { supabase } from "@/lib/supabase/client";
import { prepararSubidaFotoReal } from "./actions";

/** Subir la foto real de un pedido directo al almacenamiento, al elegirla (al cotizar y en «Foto y especificaciones»). El servidor la revisa por su contenido al guardar. */
export function useFotoReal(pedidoId: string, alFallar: (error: string | null) => void) {
  const { t, error: errorEn } = useIdioma();
  const [foto, setFoto] = useState<{ ruta: string; preview: string } | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  async function elegirFoto(archivo: File | undefined) {
    if (!archivo) return;
    alFallar(null);
    if (!archivo.type.startsWith("image/")) return alFallar(t.errorImagen);
    if (archivo.size > 10 * 1024 * 1024) return alFallar(t.errorPesoFoto);
    setSubiendo(true);
    const permiso = await prepararSubidaFotoReal(pedidoId, archivo.name);
    if ("error" in permiso) {
      setSubiendo(false);
      return alFallar(errorEn(permiso.error));
    }
    const { error } = await supabase.storage.from(BUCKET_PROVEEDOR).uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: archivo.type });
    setSubiendo(false);
    if (error) return alFallar(t.errorSubida);
    setFoto({ ruta: permiso.ruta, preview: URL.createObjectURL(archivo) });
  }
  return { foto, subiendo, elegirFoto };
}
