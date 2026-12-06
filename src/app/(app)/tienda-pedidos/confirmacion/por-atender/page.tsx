import { BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { cargarPorAtender } from "@/lib/tienda/por-atender-datos";
import { PorAtenderLista } from "./por-atender";

export const metadata = { title: "Chats por atender" };

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ahoraMismo = () => Date.now();

/**
 * Confirmación › Por atender (30 nov 2026, pedido de Jhokser): los chats de WhatsApp de la tienda elegida que esperan a una persona, del que más lleva esperando al que menos: «Sin responder» y «Bot desactivado». Cada persona ve solo sus
 * tiendas (`tiendas_permitidas`). Mismo permiso que Confirmación.
 */
export default async function PorAtenderPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("tienda-confirmacion");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas, tienda, limitado, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  const miradas = tienda ? [tienda] : tiendas;
  const datos = faltaMigracion || !tiendas.length ? null : await cargarPorAtender(supabase, miradas, ahoraMismo(), pais.codigo);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Chats por atender" oculto>
        Los chats de WhatsApp de las tiendas de {pais.nombre} que esperan a una persona.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !datos ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda
            ruta="/tienda-pedidos/confirmacion/por-atender"
            tiendas={tiendas}
            tiendaId={tienda?.id ?? null}
            sinTodas={limitado}
            enlaces={[
              { texto: "Por atender", href: rutaCon("/tienda-pedidos/confirmacion", { tienda: tienda?.id }), activo: true },
              { texto: "Plantillas", href: rutaCon("/tienda-pedidos/confirmacion/plantillas", { tienda: tienda?.id }), activo: false },
            ]}
          />
          <PorAtenderLista
            datos={datos}
            tiendas={tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))}
            tiendaElegida={tienda?.id ?? null}
            codigoPais={pais.codigo}
            variasTiendas={miradas.length > 1}
            puedeEscribir={!usuario.modulosSoloLectura.includes("tienda-confirmacion")}
          />
        </>
      )}
    </Pagina>
  );
}
