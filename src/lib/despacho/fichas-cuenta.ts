// App de deliverys › una ficha por carga (30 dic 2026, pedido de María José). Un delivery con una sola cuenta y varios nombres en Envíos Delivery (Deimibel:
// «DEIMIBEL CIUDAD» y «DEIMIBEL ZONA 5») ve cada carga por separado, con sus pedidos, su efectivo y su propio cierre, como sus tableros de Monday. Despacho,
// Cobros de tiendas y la Reportería ya buscan el cierre por ese nombre y ese día. Quien tiene un solo nombre no nota nada.

import type { CuentaRepartidor } from "./cuenta-repartidor";
import { nombreRepartidor } from "./panel-repartidor";

export interface FichaCuenta {
  /** Su nombre en Envíos Delivery, como está en la cuenta: es la llave de sus filas y de su cierre. */
  courier: string;
  /** Lo que se lee en la app: «Ciudad», «Zona 5». */
  titulo: string;
  pedidos: number;
  /** El cierre de esa ficha en el día, si ya lo mandó. */
  cierre: "enviado" | "validado" | "devuelto" | null;
}

type FilaFicha = { courier: string | null; numero?: string | null };

const titular = (t: string) => t.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());

/** «DEIMIBEL ZONA 5» → «Zona 5»: se quita lo que comparten todos sus nombres. El nombre sin nada más queda «General». */
export function tituloFicha(courier: string, couriers: readonly string[]): string {
  const partes = couriers.map((c) => nombreRepartidor(c).split(" "));
  let comunes = 0;
  if (partes.length > 1) while (partes.every((p) => p[comunes] !== undefined && p[comunes] === partes[0][comunes])) comunes++;
  return titular(nombreRepartidor(courier).split(" ").slice(comunes).join(" ")) || "General";
}

/** Las fichas con pedidos en el día, en el orden de sus nombres. Vacía si la cuenta tiene un solo nombre. */
export function fichasDe(couriers: readonly string[], filas: readonly FilaFicha[], cierres: readonly { courier: string; estado: string }[] = []): FichaCuenta[] {
  if (couriers.length < 2) return [];
  const cuantos = new Map<string, number>();
  for (const f of filas) {
    if ((f.numero ?? "").trim().toUpperCase() === "CIERRE") continue;
    const k = nombreRepartidor(f.courier);
    cuantos.set(k, (cuantos.get(k) ?? 0) + 1);
  }
  const cierreDe = new Map(cierres.map((c) => [nombreRepartidor(c.courier), c.estado as FichaCuenta["cierre"]]));
  return couriers
    .map((courier) => ({ courier, titulo: tituloFicha(courier, couriers), pedidos: cuantos.get(nombreRepartidor(courier)) ?? 0, cierre: cierreDe.get(nombreRepartidor(courier)) ?? null }))
    .filter((f) => f.pedidos > 0)
    .sort((a, b) => a.titulo.localeCompare(b.titulo, "es", { numeric: true }));
}

/** La ficha que se mira: la pedida (si es suya y tiene pedidos) o la primera. */
export function fichaElegida(fichas: readonly FichaCuenta[], pedida: unknown): FichaCuenta | null {
  const clave = typeof pedida === "string" ? nombreRepartidor(pedida.slice(0, 80)) : "";
  return fichas.find((f) => nombreRepartidor(f.courier) === clave) ?? fichas[0] ?? null;
}

/** La cuenta trabajando solo con uno de sus nombres; si el nombre no es suyo, la cuenta como está. */
export function cuentaDeFicha(cuenta: CuentaRepartidor, courier: string | null | undefined): CuentaRepartidor {
  const clave = nombreRepartidor(courier);
  const suyo = clave ? cuenta.couriers.find((c) => nombreRepartidor(c) === clave) : undefined;
  return suyo ? { ...cuenta, courier: suyo, couriers: [suyo] } : cuenta;
}
