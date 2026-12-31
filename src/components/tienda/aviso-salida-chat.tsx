"use client";

import { useEffect } from "react";
import { useToast } from "@/components/ui/toast";
import { alFallarSalida, textoDeFallo } from "@/lib/tienda/eventos-salida";
import { AvisoSalidasPendientes, VigilanteSalidasPendientes } from "./salidas-pendientes";

const LLAVE_GUARDADAS = "salida-chat-v1";

/**
 * Un envío del chat que no salió avisa en pantalla, en el módulo donde esté la asesora (23 dic 2026), y los textos que quedaron sin enviar al recargar se retoman.
 * Se monta una vez en el layout; la cola de envío solo se carga si hay algo guardado.
 */
export function AvisoSalidaChat() {
  const { mostrarToast } = useToast();
  useEffect(() => alFallarSalida((f) => mostrarToast(textoDeFallo(f), "destructive")), [mostrarToast]);
  useEffect(() => {
    let hay = false;
    try {
      hay = !!window.localStorage.getItem(LLAVE_GUARDADAS);
    } catch {
      return;
    }
    if (hay) void import("./cola-salida-chat").then((m) => m.retomarSalidasGuardadas());
  }, []);
  return (
    <>
      <VigilanteSalidasPendientes />
      <AvisoSalidasPendientes />
    </>
  );
}
