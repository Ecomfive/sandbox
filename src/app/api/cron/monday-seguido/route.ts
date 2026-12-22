import { manejarCron } from "@/lib/tareas/ruta";
import { enEspacioPrincipal } from "@/lib/espacios/actual";

export const dynamic = "force-dynamic";
// Monday cada 30 minutos de día (1 dic 2026, pedido de Hernán: la lectura de una vez al día dejaba pedidos de ciudad con el estado de la mañana). Lee solo
// lo que cambió desde la última lectura; el trabajo se corta a los 45 s y lo que falta sigue en la próxima.
export const maxDuration = 60;

function atenderGet(request: Request) {
  return manejarCron(request, "monday", { repetir: true });
}

export const GET = enEspacioPrincipal(atenderGet);
