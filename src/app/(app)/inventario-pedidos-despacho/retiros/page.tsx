import { PaginaRetiros } from "@/components/retiros-bodega/pagina-retiros";
import { requirePanel } from "@/lib/auth";

export const metadata = { title: "Retiros de bodega" };

export const dynamic = "force-dynamic";

/** Comunicación despacho › Retiros de bodega (11 dic 2026, migración 1017): quien pide los retiros sube la orden (PDF o imagen) y despacho la ve y la descarga. */
export default async function RetirosDeBodegaPage() {
  const usuario = await requirePanel("/inventario-pedidos-despacho", "inventario-pedidos-despacho");
  return <PaginaRetiros puedeSubir={!usuario.modulosSoloLectura.includes("inventario-pedidos-despacho")} />;
}
