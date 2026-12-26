"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ChatIcon } from "@/lib/nav-icons";
import { RUTA_ZIP_LILIBOT, URL_BANDEJA_LILIBOT, urlChatLilibot } from "@/lib/tienda/lilibot";

/**
 * El chat del cliente en Oferta VE (28 dic 2026, pedido de Jhokser): la tienda atiende con Lilibot, cuyo panel no se puede incrustar y cuya API no deja leer los chats. El botón
 * abre su bandeja en otra pestaña y la extensión «Ecomfive · Lilibot» busca sola el número del cliente y abre la conversación. Sin la extensión, el número queda copiado para pegarlo en su buscador.
 */
export function ChatLilibot({ nombre, telefono }: { nombre: string | null; telefono: string | null }) {
  const { mostrarToast } = useToast();
  const url = urlChatLilibot(telefono);

  async function abrir() {
    if (!url) return;
    const numero = /ecomfive-buscar=(\d+)/.exec(url)?.[1] ?? "";
    // El número queda copiado por si la persona no tiene la extensión.
    try {
      await navigator.clipboard.writeText(numero);
    } catch {
      mostrarToast("Se abrió Lilibot, pero no se pudo copiar el número.", "destructive");
    }
    window.open(url, "_blank", "noopener");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold">
        <ChatIcon className="h-4 w-4 text-primario" aria-hidden="true" />
        WhatsApp{nombre ? ` · ${nombre}` : ""}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        {url ? (
          <Button type="button" onClick={abrir}>
            Abrir chat en Lilibot
          </Button>
        ) : (
          <>
            <p className="m-0 text-sm text-muted-foreground">Este pedido no trae un teléfono que sirva para buscar el chat.</p>
            <a href={URL_BANDEJA_LILIBOT} target="_blank" rel="noreferrer" className="text-sm font-medium text-primario underline underline-offset-2">
              Abrir la bandeja de Lilibot
            </a>
          </>
        )}
        <a href={RUTA_ZIP_LILIBOT} download className="text-xs text-muted-foreground underline underline-offset-2">
          Extensión que busca el número sola
        </a>
      </div>
    </div>
  );
}
