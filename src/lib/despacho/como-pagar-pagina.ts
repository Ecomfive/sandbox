// La pantalla «Cómo pagar» de la app del delivery (y de la vista de demostración): la pestaña inicial y a dónde vuelve. Solo servidor.
import { esGrupoPago, type GrupoPago } from "./como-pagar";

/** La pestaña inicial (`?g=`) y el «volver» (`?volver=`, solo dentro del panel: nada de enlaces de afuera). */
export function leerConsultaComoPagar(c: { g?: string; volver?: string }, base: string): { inicial: GrupoPago; volver: string | null } {
  const volver = typeof c.volver === "string" && c.volver.startsWith(`${base}/`) && !c.volver.includes("//") && c.volver.length < 300 ? c.volver : null;
  return { inicial: esGrupoPago(c.g) ? c.g : "oferfy_kenku", volver };
}
