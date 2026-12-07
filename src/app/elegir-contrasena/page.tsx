import Image from "next/image";
import { redirect } from "next/navigation";
import { cerrarSesion } from "@/app/login/actions";
import { getCuentaParaCambiarContrasena, getUsuarioIdSesion, irADosPasosSiFalta } from "@/lib/auth";
import { RUTA_PANEL_REPARTIDOR, cuentaDeRepartidor } from "@/lib/despacho/cuenta-repartidor";
import { RUTA_PORTAL_PROVEEDOR, cuentaDeProveedor } from "@/lib/proveedor/cuenta";
import { ElegirContrasena } from "./elegir-contrasena";

export const dynamic = "force-dynamic";

/**
 * Quien entra con la contraseña temporal que le dio un administrador (Usuarios y roles) llega aquí desde cualquier página del sistema
 * (el layout de `(app)` y `requireModulo` lo mandan) y elige la suya antes de seguir. Sin la marca de temporal, va al inicio.
 *
 * Auditoría de seguridad, 7 dic 2026: hasta elegirla, `getUsuarioActual` no le da ningún módulo (tampoco en rutas de API ni acciones), así
 * que esta página no pide módulo: usa `getCuentaParaCambiarContrasena` (perfil activo y dos pasos al día). Primero los dos pasos, después
 * la contraseña; una cuenta del portal del proveedor o de repartidor vuelve a lo suyo (cambian su clave allí).
 */
export default async function ElegirContrasenaPage() {
  const usuarioId = await getUsuarioIdSesion();
  if (!usuarioId) redirect("/login");
  const cuenta = await getCuentaParaCambiarContrasena();
  if (!cuenta) {
    await irADosPasosSiFalta();
    if (await cuentaDeProveedor(usuarioId)) redirect(RUTA_PORTAL_PROVEEDOR);
    if (await cuentaDeRepartidor(usuarioId)) redirect(RUTA_PANEL_REPARTIDOR);
    // Suspendida o sin perfil: a entrar (la página de entrada no manda a nadie de vuelta aquí).
    redirect("/login");
  }
  if (!cuenta.claveTemporal) redirect("/");

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-10">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-8 shadow-sm">
        <Image src="/brand/ecomfive-rojo.png" alt="Ecomfive" width={161} height={44} className="mx-auto h-8 w-auto" />
        <h1 className="mt-6 mb-0 text-center text-xl font-semibold tracking-tight">Elige tu contraseña</h1>
        <p className="mt-1 mb-6 text-center text-sm text-muted-foreground">
          Entraste con una contraseña temporal. Cámbiala por una que solo tú conozcas para seguir.
        </p>
        <ElegirContrasena />
        <form action={cerrarSesion} className="mt-4 text-center">
          <button type="submit" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
            Cerrar sesión
          </button>
        </form>
      </div>
    </main>
  );
}
