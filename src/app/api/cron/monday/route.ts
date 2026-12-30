import { PRESUPUESTO_MONDAY_MS } from "@/lib/tareas/definiciones";
import { manejarCron } from "@/lib/tareas/ruta";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
// El trabajo se corta a los 150 s (`PRESUPUESTO_MONDAY_MS`) y lo que falta sigue en la próxima ejecución.
export const maxDuration = 300;

function atenderGet(request: Request) {
  return manejarCron(request, "monday", { presupuestoMs: PRESUPUESTO_MONDAY_MS });
}

export const GET = enCadaEspacio("monday", atenderGet);
