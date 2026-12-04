import type { ReactNode } from "react";
import { BarraVista, ProveedorVista } from "@/components/repartidor/vista";
import { nombreRepartidor } from "@/lib/despacho/panel-repartidor";
import { baseVista, cuentaDeVista, repartidoresParaVista } from "./cuenta";

export const metadata = { title: "Mi ruta · demostración" };

/** La vista de demostración del panel del repartidor (4 dic 2026): la franja de aviso con el selector de delivery y las pantallas en modo «solo ver». */
export default async function LayoutVistaRepartidor({ children, params }: { children: ReactNode; params: Promise<{ repartidor: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const repartidores = await repartidoresParaVista();
  const actual = repartidores.find((r) => nombreRepartidor(r.nombre) === nombreRepartidor(cuenta.courier))?.nombre ?? cuenta.courier;
  const lista = repartidores.some((r) => r.nombre === actual) ? repartidores : [{ nombre: actual, pedidos: 0 }, ...repartidores];
  return (
    <ProveedorVista base={baseVista(cuenta.courier)}>
      <BarraVista actual={actual} repartidores={lista} />
      {children}
    </ProveedorVista>
  );
}
