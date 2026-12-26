import { Suspense } from "react";
import { BarraTienda, FaltaMigracionTienda, SinTiendas, rutaCon } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { InstruccionesLilibot } from "@/components/extension/instrucciones-lilibot";
import { PAIS_DE_LILIBOT } from "@/lib/tienda/lilibot";
import { Skeleton, SkeletonTable } from "@/components/ui/skeleton";
import { compartida } from "@/lib/compartir-lectura";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { cargarPorAtender } from "@/lib/tienda/por-atender-datos";
import { esAdministrador } from "@/lib/permisos/acceso";
import { PorAtenderLista } from "./por-atender";
import { PrenderIAConfirmados } from "./prender-ia";

export const metadata = { title: "Chats por atender" };

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ahoraMismo = () => Date.now();

/**
 * Confirmación › Por atender (30 nov 2026, pedido de Jhokser): los chats de WhatsApp de la tienda elegida que esperan a una persona, del que más lleva esperando al que menos: «Sin responder» y «Bot desactivado». Cada persona ve solo sus
 * tiendas (`tiendas_permitidas`). Mismo permiso que Confirmación.
 */
export default async function PorAtenderPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const supabase = createServiceClient();
  // La sesión y el país a la vez (21 dic 2026, velocidad).
  const [usuario, sp, pais] = await Promise.all([requireModulo("tienda-confirmacion"), searchParams, getPaisActual(supabase)]);
  const { tiendas, tienda, limitado, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  const miradas = tienda ? [tienda] : tiendas;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Chats por atender" oculto>
        Los chats de WhatsApp de las tiendas de {pais.nombre} que esperan a una persona.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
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
          {pais.codigo === PAIS_DE_LILIBOT && <InstruccionesLilibot />}
          {esAdministrador(usuario) && !usuario.modulosSoloLectura.includes("tienda-confirmacion") && <PrenderIAConfirmados tiendaId={tienda?.id ?? null} />}
          {/* La barra sale enseguida y la lista llega cuando iComfly contesta (21 dic 2026, velocidad: antes la página entera esperaba a iComfly). */}
          <Suspense key={miradas.map((t) => t.id).join(",")} fallback={<CargandoLista />}>
            <ListaPorAtender
              miradas={miradas}
              codigoPais={pais.codigo}
              tiendas={tiendas.map((t) => ({ id: t.id, nombre: t.nombre }))}
              tiendaElegida={tienda?.id ?? null}
              puedeEscribir={!usuario.modulosSoloLectura.includes("tienda-confirmacion")}
            />
          </Suspense>
        </>
      )}
    </Pagina>
  );
}

function CargandoLista() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-live="polite" aria-label="Leyendo los chats de WhatsApp">
      <div className="flex gap-2">
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-9 w-36" />
      </div>
      <SkeletonTable filas={6} columnas={4} />
    </div>
  );
}

/** Lo calculado hace menos de 5 s se comparte entre quienes miran las mismas tiendas: una sola consulta a iComfly. */
async function ListaPorAtender({ miradas, codigoPais, tiendas, tiendaElegida, puedeEscribir }: { miradas: { id: string; nombre: string }[]; codigoPais: string; tiendas: { id: string; nombre: string }[]; tiendaElegida: string | null; puedeEscribir: boolean }) {
  const supabase = createServiceClient();
  const clave = `por-atender|${codigoPais}|${miradas.map((t) => t.id).sort().join(",")}`;
  const datos = await compartida(clave, 5_000, () => cargarPorAtender(supabase, miradas, ahoraMismo(), codigoPais));
  return <PorAtenderLista datos={datos} tiendas={tiendas} tiendaElegida={tiendaElegida} codigoPais={codigoPais} variasTiendas={miradas.length > 1} puedeEscribir={puedeEscribir} />;
}
