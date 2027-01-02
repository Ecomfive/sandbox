import { ColaAtencion } from "@/components/hoy/cola-atencion";
import { TarjetaProductoTest } from "@/components/hoy/tarjeta-producto-test";
import { FiltroFechas } from "@/components/filtro-fechas";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { resolverPeriodo } from "@/lib/dashboard/periodo";
import { armarCola, obtenerResumenTest } from "@/lib/hoy";
import { getPaisActual } from "@/lib/pais";
import { obtenerPendientesHoy } from "@/lib/pendientes-hoy";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata = { title: "Hoy" };

export const dynamic = "force-dynamic";

/**
 * Desempeño › Hoy: lo que el equipo tiene que atender, cada cosa con su botón al módulo donde se resuelve. Las tarjetas de ventas, operaciones, conciliación,
 * dropshippers y proveedores rastreados se quitaron el 1 ene 2027 (pedido de Hernán): las cifras están en Desempeño › Proveeduría.
 */
export default async function Home({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("dashboard");
  const sp = await searchParams;
  const uno = (k: string) => (typeof sp[k] === "string" ? sp[k] : undefined);
  // El periodo es solo el de «Producto en test».
  const periodo = resolverPeriodo({ preset: uno("preset"), desde: uno("desde"), hasta: uno("hasta") });
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const [pendientes, resumenTest] = await Promise.all([
    obtenerPendientesHoy(supabase, pais.id),
    usuario.modulos.includes("productos-test") ? obtenerResumenTest(supabase, pais.id, periodo.desde, periodo.hasta) : null,
  ]);
  const cola = armarCola(pendientes, usuario.modulos);

  return (
    <Pagina ancho="ancha">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <EncabezadoPagina titulo="Hoy" oculto>
          {pais.nombre}
          {resumenTest && ` — Producto en test: ${periodo.etiqueta.toLowerCase()}`}
        </EncabezadoPagina>
        {resumenTest && <FiltroFechas />}
      </div>
      {cola.length > 0 || resumenTest ? (
        <div className={`mt-4 grid grid-cols-1 items-start gap-5 ${cola.length > 0 && resumenTest ? "min-[1000px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
          <ColaAtencion filas={cola} />
          {resumenTest && <TarjetaProductoTest resumen={resumenTest} periodo={periodo.etiqueta} />}
        </div>
      ) : (
        <div className="mt-4 rounded-[10px] border border-border bg-card">
          <EstadoVacio mensaje="Tus módulos no tienen pendientes que se junten aquí." />
        </div>
      )}
    </Pagina>
  );
}
