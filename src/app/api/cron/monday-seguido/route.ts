import { PRESUPUESTO_MONDAY_MS } from "@/lib/tareas/definiciones";
import { manejarCron } from "@/lib/tareas/ruta";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
// Monday cada 30 minutos de día (1 dic 2026, pedido de Hernán: la lectura de una vez al día dejaba pedidos de ciudad con el estado de la mañana). Lee solo
// lo que cambió desde la última lectura; el trabajo se corta a los 150 s (`PRESUPUESTO_MONDAY_MS`) y lo que falta sigue en la próxima.
export const maxDuration = 300;

function atenderGet(request: Request) {
  return manejarCron(request, "monday", { repetir: true, presupuestoMs: PRESUPUESTO_MONDAY_MS });
}

export const GET = enCadaEspacio("monday-seguido", atenderGet);
