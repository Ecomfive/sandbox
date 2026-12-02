import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** «Mapeo con Dropi» se quitó (2 dic 2026, pedido de María José): Dropi ya está en el sistema. Los enlaces viejos van a la hoja. */
export default function MapeoRetirado() {
  redirect("/costos-mercancia");
}
