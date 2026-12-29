import { PlantillaSolicitud } from "@/components/despacho/plantilla-solicitud";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModuloEscritura } from "@/lib/auth";
import { hoyPanama } from "@/lib/postventa/datos";

export const metadata = { title: "Nueva solicitud" };

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cambios y reembolsos › Nueva solicitud: la plantilla única (28 dic 2026, pedido de María José). Se abre desde la ficha del pedido («Cambios, reembolsos
 * y complementos», con `?orden=`) con el pedido ya puesto, o directo escribiendo la tienda y el número.
 */
export default async function NuevaSolicitudPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  await requireModuloEscritura("despacho-cambios");
  const sp = await searchParams;
  const ordenId = typeof sp.orden === "string" && UUID.test(sp.orden) ? sp.orden : null;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Nueva solicitud">
        La llena atención al cliente: la tienda y el pedido, qué solicitud es, los productos, el motivo, el responsable y las pruebas. Después Despacho la valida.
      </EncabezadoPagina>
      <PlantillaSolicitud hoy={hoyPanama()} inicial={{ ordenId, tienda: null, pedido: null }} />
    </Pagina>
  );
}
