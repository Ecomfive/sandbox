import { BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { PlantillasVista } from "./plantillas-vista";

export const metadata = { title: "Plantillas de WhatsApp" };

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Confirmación › Plantillas (5 dic 2026): lista, crea y envía a aprobación de Meta
 * las plantillas de WhatsApp de cada tienda conectada a iComfly.
 */
export default async function PlantillasConfirmacionPage({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const usuario = await requireModulo("tienda-confirmacion");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas, tienda, faltaMigracion } = await tiendasDeLaPersona(
    supabase,
    pais.id,
    sp.tienda,
  );
  const elegida = tienda ?? tiendas[0] ?? null;

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Plantillas de WhatsApp" oculto>
        Crea y revisa el estado de las plantillas de WhatsApp en iComfly y Meta para las tiendas de {pais.nombre}.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda
            ruta="/tienda-pedidos/confirmacion/plantillas"
            tiendas={tiendas}
            tiendaId={elegida?.id ?? null}
            sinTodas
            enlaces={[
              {
                texto: "Por atender",
                href: rutaCon("/tienda-pedidos/confirmacion/por-atender", {
                  tienda: elegida?.id,
                }),
                activo: false,
              },
              {
                texto: "Confirmación",
                href: rutaCon("/tienda-pedidos/confirmacion", {
                  tienda: elegida?.id,
                }),
                activo: false,
              },
              {
                texto: "Plantillas",
                href: rutaCon("/tienda-pedidos/confirmacion/plantillas", {
                  tienda: elegida?.id,
                }),
                activo: true,
              },
            ]}
          />
          <PlantillasVista
            tiendas={tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))}
            tiendaId={elegida?.id ?? ""}
            puedeEscribir={!usuario.modulosSoloLectura.includes("tienda-confirmacion")}
          />
        </>
      )}
    </Pagina>
  );
}
