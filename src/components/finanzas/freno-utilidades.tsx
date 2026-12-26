import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { TablaComparacionAF4 } from "@/components/af4/tabla-comparacion-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { KpiGroup } from "@/components/ui/kpi-card";
import { diaMes, hoyPanama } from "@/lib/af4/fecha";
import { dinero, dineroKpi } from "@/lib/af4/formato";
import { calcularFreno, type Freno } from "@/lib/finanzas/caja-minima";
import { cargarProyeccion } from "@/lib/finanzas/cargar-proyeccion";
import { cargarRentaPorApartar } from "@/lib/finanzas/cargar-renta";
import { armarProyeccion } from "@/lib/finanzas/proyeccion-caja";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Cuánto se puede repartir hoy a los socios sin que la caja baje de su mínimo en los próximos 30 días. Solo avisa: no bloquea un
 * retiro. Las cifras de caja se muestran solo a quien abre Proyección de caja. Se carga aparte, dentro de un `Suspense`.
 */
export async function FrenoUtilidades({ saldoSocios, verCaja }: { saldoSocios: number; verCaja: boolean }) {
  const supabase = createServiceClient();
  const hoy = hoyPanama();
  const [datos, impuesto] = await Promise.all([cargarProyeccion(supabase, hoy), cargarRentaPorApartar(supabase, hoy).catch(() => null)]);
  const falta =
    "error" in datos
      ? datos.error
      : datos.fuenteCaja === "sin_caja"
        ? "Falta cargar la caja de hoy en Proyección de caja."
        : datos.config.cajaMinima <= 0
          ? "Falta la caja mínima: el libro no tiene gastos fijos con qué calcularla. Escríbela en Proyección de caja › Supuestos."
          : impuesto === null
            ? "No se pudo estimar el impuesto del año."
            : null;
  if (falta || "error" in datos) {
    return (
      <EstadoVacioAF4 titulo="No se puede decir cuánto repartir" accion={verCaja ? { href: "/proyeccion-caja", etiqueta: "Abrir Proyección de caja" } : undefined}>
        {falta}
      </EstadoVacioAF4>
    );
  }
  const proyeccion = armarProyeccion(
    datos.lineas.filter((l) => l.concepto !== "dividendos"),
    datos.semanas,
    datos.cajaHoy,
  );
  const minima = datos.config.cajaMinima;
  const f = calcularFreno({ proyeccion, hoy, cajaMinima: minima, impuesto: impuesto ?? 0, saldoSocios });
  return (
    <VistaFreno
      f={f}
      cuando={f.semanaMasBaja === null ? "hoy" : `semana del ${diaMes(datos.semanas[f.semanaMasBaja])}`}
      minima={minima}
      minimaCalculada={datos.config.cajaMinimaManual === null}
      impuesto={impuesto ?? 0}
      saldoSocios={saldoSocios}
      verCaja={verCaja}
    />
  );
}

/** Lo que se dibuja, ya calculado. */
export function VistaFreno({
  f,
  cuando,
  minima,
  minimaCalculada,
  impuesto,
  saldoSocios,
  verCaja,
}: {
  f: Freno;
  cuando: string;
  minima: number;
  minimaCalculada: boolean;
  impuesto: number;
  saldoSocios: number;
  verCaja: boolean;
}) {
  const alcanza = f.falta <= 0;
  return (
    <>
      <KpiGroup titulo="Antes de repartir · próximos 30 días · USD">
        <FilaKpiAF4>
          <KpiAF4
            titulo="Se puede repartir hasta"
            destacado
            tono={f.repartible > 0 ? "success" : alcanza ? "neutral" : "destructive"}
            valor={dineroKpi(f.repartible)}
            subtexto={
              !alcanza
                ? verCaja
                  ? `Faltan ${dinero(f.falta)} de caja`
                  : "La caja no alcanza"
                : f.limite === "saldo"
                  ? "Todo lo que los socios tienen a favor"
                  : "Lo que aguanta la caja"
            }
          />
          <KpiAF4 titulo="A favor de los socios" valor={dineroKpi(saldoSocios)} />
        </FilaKpiAF4>
      </KpiGroup>
      {verCaja && (
        <TablaComparacionAF4
          id="titulo-freno"
          titulo="De dónde sale"
          detalle="USD"
          ariaLabel="Cálculo de lo que se puede repartir"
          columnas={[{ clave: "monto", etiqueta: "Monto" }]}
          filas={[
            { clave: "caja", etiqueta: `Caja más baja (${cuando}), con ${dinero(f.mercancia)} de compras ya restadas`, celdas: [dinero(f.cajaMasBaja)] },
            { clave: "minima", etiqueta: `Caja mínima ${minimaCalculada ? "calculada" : "escrita a mano"}`, celdas: [dinero(-minima)] },
            { clave: "renta", etiqueta: "Impuesto sobre la renta por apartar", celdas: [dinero(-impuesto)] },
            { clave: "libre", etiqueta: alcanza ? "Libre" : "Falta", peso: "total", celdas: [dinero(f.cajaMasBaja - minima - impuesto)] },
          ]}
        />
      )}
    </>
  );
}
