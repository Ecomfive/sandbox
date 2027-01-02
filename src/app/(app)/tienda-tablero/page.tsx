import { redirect } from "next/navigation";
import { rutaCon } from "@/components/tienda/barra-tienda";

/** «Tablero de tiendas» se juntó con el Dashboard de tienda (1 ene 2027, pedido de Hernán): un enlace o favorito viejo llega a «Todas las tiendas» con su periodo. */
export default async function TableroTiendasPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams;
  const uno = (k: string) => (typeof sp[k] === "string" ? sp[k] : undefined);
  redirect(rutaCon("/tienda-dashboard", { periodo: uno("periodo"), desde: uno("desde"), hasta: uno("hasta") }));
}
