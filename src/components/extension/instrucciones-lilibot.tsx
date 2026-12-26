import { InstalarExtension } from "./instalar-extension";
import { PASOS_INSTALAR_EXTENSION_LILIBOT, PASOS_USAR_EXTENSION_LILIBOT, RUTA_ZIP_LILIBOT, VERSION_EXTENSION_LILIBOT } from "@/lib/tienda/lilibot";

/**
 * Cómo instalar y usar la extensión «Ecomfive · Lilibot» (28 dic 2026, pedido de Jhokser): en todas las pantallas de pedidos y chats de Venezuela, plegado, como las instrucciones de las
 * demás extensiones. `abierto`: se muestra desplegado.
 */
export function InstruccionesLilibot({ abierto = false }: { abierto?: boolean }) {
  return (
    <InstalarExtension
      abierto={abierto}
      titulo="Chats de Lilibot: instalar la extensión y cómo usarla"
      rutaZip={RUTA_ZIP_LILIBOT}
      version={VERSION_EXTENSION_LILIBOT}
      pasosInstalar={PASOS_INSTALAR_EXTENSION_LILIBOT}
      pasosCadaVez={PASOS_USAR_EXTENSION_LILIBOT}
      queHace="abrir el chat de un cliente"
      nota="Sin la extensión el botón abre la bandeja igual y deja el número copiado para pegarlo en el buscador. Si tu Chrome es de la empresa y no deja activar el «Modo de desarrollador», avísale a quien lo administra."
    />
  );
}
