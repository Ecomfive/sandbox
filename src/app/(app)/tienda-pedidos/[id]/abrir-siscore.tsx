"use client";

import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

const URL_SISCORE_BUSQUEDA = "https://servientrega-clientes.appsiscore.com/app/app-cliente/busqueda.php";
/** La pantalla de «Confirmación Servientrega» de SISCORE (donde se gestionan las novedades que deja el repartidor). */
export const URL_SISCORE_CONFIRMACION = "https://servientrega-clientes.appsiscore.com/app/app-cliente/logistica/confirma_gestion.php";

/**
 * Botón reutilizable para abrir SISCORE en otra pestaña con el número de guía ya copiado al portapapeles,
 * facilitando ver las observaciones del tracking o responder en Confirmaciones de Servientrega.
 */
export function BotonAbrirSiscore({
  guia,
  variante = "entrega",
}: {
  guia: string;
  variante?: "novedad" | "entrega";
}) {
  const { mostrarToast } = useToast();

  async function abrir() {
    let copiada = false;
    try {
      await navigator.clipboard.writeText(guia);
      copiada = true;
    } catch {
      /* sin acceso al portapapeles: igual abrimos SISCORE */
    }
    mostrarToast(
      copiada ? `Guía ${guia} copiada · pégala en SISCORE` : `Abriendo SISCORE para la guía ${guia}`,
    );
    // Una novedad se gestiona en la pantalla de confirmación; lo demás (ver el rastreo de la guía) abre la búsqueda.
    window.open(variante === "novedad" ? URL_SISCORE_CONFIRMACION : URL_SISCORE_BUSQUEDA, "_blank", "noopener,noreferrer");
  }

  const clase =
    variante === "novedad"
      ? `inline-flex min-h-7 items-center rounded-md border border-border bg-card px-2.5 font-medium text-foreground hover:bg-muted ${anilloFoco}`
      : `inline-flex min-h-7 items-center rounded-md border border-border-control bg-card px-2.5 text-xs font-medium text-primario hover:bg-primario-suave ${anilloFoco}`;

  return (
    <button
      type="button"
      onClick={() => void abrir()}
      title={variante === "novedad" ? `Copiar guía ${guia} y abrir la confirmación de Servientrega en SISCORE (pestaña nueva)` : `Copiar guía ${guia} y abrir SISCORE en nueva pestaña`}
      className={clase}
    >
      {variante === "novedad" ? "Gestionar en SISCORE ↗" : "Abrir en SISCORE ↗"}
    </button>
  );
}
