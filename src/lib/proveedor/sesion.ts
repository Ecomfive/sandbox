// Portal del proveedor: la sesión de una cuenta del portal. Toda página y acción del portal empieza con `requireProveedor` o
// `cuentaProveedorActual`; el proveedor sale de la base, nunca de lo que mande el navegador. Solo servidor.

import { redirect } from "next/navigation";
import { cache } from "react";
import { getUsuarioIdSesion, getUsuarioSesion } from "@/lib/auth";
import { RUTA_PORTAL_PROVEEDOR, cuentaDeProveedor, type CuentaProveedor } from "./cuenta";

/** La cuenta del portal de la sesión, tenga o no la clave temporal. No se exporta: afuera se usa una de las tres de abajo. */
const cuentaProveedorDeSesion = cache(async (): Promise<CuentaProveedor | null> => {
  const usuarioId = await getUsuarioIdSesion();
  return usuarioId ? cuentaDeProveedor(usuarioId) : null;
});

/**
 * La cuenta del portal con sesión en esta petición (o null). La guardia de toda acción del portal.
 *
 * Clave temporal (auditoría de seguridad, 7 dic 2026): mientras la cuenta tenga la clave que le dio un administrador, devuelve null,
 * igual que sin sesión. Antes solo la página mostraba «elige tu clave» y las acciones se podían llamar directo con la temporal. Lo
 * único que puede hacer hasta elegirla es `cambiarClaveProveedor` (con `cuentaProveedorParaCambiarClave`) y cerrar sesión.
 */
export const cuentaProveedorActual = cache(async (): Promise<CuentaProveedor | null> => {
  const cuenta = await cuentaProveedorDeSesion();
  if (!cuenta || (await tieneClaveTemporal())) return null;
  return cuenta;
});

/** Solo para `cambiarClaveProveedor`: la cuenta del portal de la sesión aunque tenga la clave temporal (auditoría de seguridad, 7 dic 2026). */
export async function cuentaProveedorParaCambiarClave(): Promise<CuentaProveedor | null> {
  return cuentaProveedorDeSesion();
}

/**
 * Si la cuenta todavía entra con la clave temporal que le dio un administrador (marca `clave_temporal` en el `app_metadata` de su
 * usuario: la pone `cuenta-actions.ts` y la quita `cambiarClaveProveedor`). Mientras la tenga, el portal le pide elegir su clave.
 */
export async function tieneClaveTemporal(): Promise<boolean> {
  return (await getUsuarioSesion())?.app_metadata?.clave_temporal === true;
}

/**
 * Para las páginas del portal: sin sesión va a entrar; con sesión del equipo (no de proveedor), al sistema. Con la clave temporal
 * (auditoría de seguridad, 7 dic 2026) va a la página principal del portal, que muestra «elige tu clave»; esa página, y solo una página
 * que muestre ella misma esa pantalla, pasa `{ conClaveTemporal: true }` y revisa `tieneClaveTemporal()` antes de cargar nada.
 */
export async function requireProveedor(opciones?: { conClaveTemporal?: boolean }): Promise<CuentaProveedor> {
  const cuenta = await cuentaProveedorDeSesion();
  if (!cuenta) redirect((await getUsuarioIdSesion()) ? "/" : "/login");
  if (!opciones?.conClaveTemporal && (await tieneClaveTemporal())) redirect(RUTA_PORTAL_PROVEEDOR);
  return cuenta;
}
