// Panel del repartidor: la sesión de una cuenta de repartidor. Toda página y acción del panel empieza con `requireRepartidor` o
// `cuentaRepartidorActual`; el repartidor (y su nombre en Envíos Delivery) sale de la base, nunca de lo que mande el navegador. Solo servidor.

import { redirect } from "next/navigation";
import { cache } from "react";
import { getUsuarioIdSesion, getUsuarioSesion } from "@/lib/auth";
import { RUTA_PANEL_REPARTIDOR, cuentaDeRepartidor, type CuentaRepartidor } from "./cuenta-repartidor";

/** La cuenta de repartidor de la sesión, tenga o no la clave temporal. No se exporta: afuera se usa una de las tres de abajo. */
const cuentaRepartidorDeSesion = cache(async (): Promise<CuentaRepartidor | null> => {
  const usuarioId = await getUsuarioIdSesion();
  return usuarioId ? cuentaDeRepartidor(usuarioId) : null;
});

/**
 * La cuenta de repartidor con sesión en esta petición (o null). La guardia de toda acción y ruta del panel.
 *
 * Clave temporal (auditoría de seguridad, 7 dic 2026): mientras la cuenta tenga la clave que le dio un administrador, devuelve null,
 * igual que sin sesión. Antes solo las páginas mostraban «elige tu clave» y las acciones (entregar, cierre, firmar…) se podían llamar
 * directo con la temporal. Lo único que puede hacer hasta elegirla es `cambiarClaveRepartidor` (con `cuentaRepartidorParaCambiarClave`)
 * y cerrar sesión.
 */
export const cuentaRepartidorActual = cache(async (): Promise<CuentaRepartidor | null> => {
  const cuenta = await cuentaRepartidorDeSesion();
  if (!cuenta || (await repartidorConClaveTemporal())) return null;
  return cuenta;
});

/** Solo para `cambiarClaveRepartidor`: la cuenta de la sesión aunque tenga la clave temporal (auditoría de seguridad, 7 dic 2026). */
export async function cuentaRepartidorParaCambiarClave(): Promise<CuentaRepartidor | null> {
  return cuentaRepartidorDeSesion();
}

/** Si entra con la clave temporal que le dio un administrador (`app_metadata.clave_temporal`): el panel le pide elegir la suya. */
export async function repartidorConClaveTemporal(): Promise<boolean> {
  return (await getUsuarioSesion())?.app_metadata?.clave_temporal === true;
}

/**
 * Para las páginas del panel: sin sesión va a entrar; con sesión del equipo (no de repartidor), al sistema. Con la clave temporal
 * (auditoría de seguridad, 7 dic 2026) va a «Mi ruta» (`/repartidor`), que muestra «elige tu clave»; solo una página que muestre ella
 * misma esa pantalla pasa `{ conClaveTemporal: true }` y revisa `repartidorConClaveTemporal()` antes de cargar nada.
 */
export async function requireRepartidor(opciones?: { conClaveTemporal?: boolean }): Promise<CuentaRepartidor> {
  const cuenta = await cuentaRepartidorDeSesion();
  // Sin sesión, a la entrada de «Deliveries» (28 dic 2026: con su ícono, no con el del sistema).
  if (!cuenta) redirect((await getUsuarioIdSesion()) ? "/" : "/repartidor/entrar");
  if (!opciones?.conClaveTemporal && (await repartidorConClaveTemporal())) redirect(RUTA_PANEL_REPARTIDOR);
  return cuenta;
}
