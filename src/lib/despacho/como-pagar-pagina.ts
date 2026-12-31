// La pantalla «Cómo pagar» de la app del delivery (y de la vista de demostración): la pestaña inicial y a dónde vuelve. Solo servidor.
import { esGrupoPago, tiendasDeConsulta, type GrupoPago } from "./como-pagar";

/** De qué pedido viene (`?t=` sus tiendas y `?g=` su cuenta; null desde el menú) y el «volver» (`?volver=`, solo dentro del panel: nada de enlaces de afuera). */
export function leerConsultaComoPagar(c: { g?: string; t?: string; volver?: string }, base: string): { delPedido: { tiendas: string[]; grupo: GrupoPago } | null; volver: string | null } {
  const volver = typeof c.volver === "string" && c.volver.startsWith(`${base}/`) && !c.volver.includes("//") && c.volver.length < 300 ? c.volver : null;
  const tiendas = tiendasDeConsulta(c.t);
  return { delPedido: volver || tiendas.length ? { tiendas, grupo: esGrupoPago(c.g) ? c.g : "oferfy_kenku" } : null, volver };
}
