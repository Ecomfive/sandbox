import { manejarCron } from "@/lib/tareas/ruta";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
// El trabajo se corta a los 45 s (`PRESUPUESTO_MS`) y lo que falta sigue en la próxima ejecución.
export const maxDuration = 60;

function atenderGet(request: Request) {
  return manejarCron(request, "efectivo-repartidores");
}

export const GET = enCadaEspacio("efectivo-repartidores", atenderGet);
