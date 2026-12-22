import { PaginaRetiros } from "@/components/retiros-bodega/pagina-retiros";
import { requireModulo } from "@/lib/auth";

export const metadata = { title: "Retiros de bodega" };

export const dynamic = "force-dynamic";

/** Inventario despacho › Retiros de bodega (11 dic 2026, migración 1017): despacho ve y descarga las órdenes, y sube las suyas cuando le va a mandar mercancía a inventario (22 dic 2026). */
export default async function RetirosDeBodegaDespachoPage() {
  const usuario = await requireModulo("despacho-pedir-inventario");
  return <PaginaRetiros puedeSubir={!usuario.modulosSoloLectura.includes("despacho-pedir-inventario")} desdeDespacho soloDe={usuario.id} />;
}
