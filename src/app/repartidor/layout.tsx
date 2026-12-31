import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { ProveedorEspacio } from "@/components/espacio-contexto";
import { ProveedorPractica } from "@/components/repartidor/vista";
import { rangoDespacho } from "@/lib/despacho/datos";
import { enPractica } from "@/lib/despacho/practica";
import { cuentaRepartidorActual } from "@/lib/despacho/sesion-repartidor";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";

// Se instala en el celular como su propia app (24 nov 2026): «Agregar a la pantalla de inicio» abre el panel directo, sin Play Store. Su manifiesto
// (`public/repartidor.webmanifest`) reemplaza aquí al del sistema. Desde el 28 dic 2026 (pedido de María José) se llama «Deliveries» y su ícono es
// una moto de entregas en el morado de la app (`public/pwa/deliveries-*.png`, y `icon.png`/`apple-icon.png` de esta carpeta para la pestaña y el iPhone):
// el sistema se queda con el suyo.
export const metadata: Metadata = {
  title: "Mi ruta",
  manifest: "/repartidor.webmanifest",
  applicationName: "Deliveries",
  appleWebApp: { capable: true, title: "Deliveries", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#8a35c9" };

/**
 * El panel del repartidor (24 nov 2026) va aparte del sistema, como el portal del proveedor: sin menú, buscador, campana ni nada más, pensado para el
 * celular. Solo lo abre una cuenta de `despacho_repartidores` (cada página lo exige con `requireRepartidor`).
 */
export default async function LayoutRepartidor({ children }: { children: ReactNode }) {
  const cuenta = await cuentaRepartidorActual();
  const practica = !!cuenta && enPractica(cuenta, rangoDespacho(1).hoy);
  return (
    <ProveedorEspacio listas={await listasDelEspacio()}>
    <ToastProvider>
      <div className="min-h-dvh bg-[#ececee]">
        <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-[#fafafa] text-[#18181b]">{practica ? <ProveedorPractica>{children}</ProveedorPractica> : children}</div>
      </div>
    </ToastProvider>
    </ProveedorEspacio>
  );
}
