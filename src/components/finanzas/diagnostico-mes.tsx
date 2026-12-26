import Link from "next/link";
import { TablaComparacionAF4 } from "@/components/af4/tabla-comparacion-af4";
import { anilloFoco } from "@/components/ui/field";
import { mesCorto, mesLargo } from "@/lib/af4/fecha";
import { dinero, porcentaje, type Moneda } from "@/lib/af4/formato";
import { ACCION_PASO, MIN_MESES_HABITUAL, type Diagnostico, type Paso } from "@/lib/finanzas/diagnostico";

const ESTADO: Record<Paso["estado"], { texto: string; punto: string }> = {
  bien: { texto: "Bien", punto: "bg-success" },
  falla: { texto: "Revisar", punto: "bg-destructive" },
  sin_historia: { texto: "Sin historia", punto: "bg-muted-foreground" },
};
const puntos = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)} pp`);

/** El diagnóstico del último mes terminado: el primer punto que falla y una sola acción. */
export function DiagnosticoMes({ d, moneda, puedeAbrir }: { d: Diagnostico; moneda: Moneda; puedeAbrir: (modulo: string) => boolean }) {
  const { primero } = d;
  const accion = primero ? ACCION_PASO[primero.clave] : null;
  const faltaHistoria = d.mesesHabitual < MIN_MESES_HABITUAL;
  // Con los libros en duda, lo de abajo no se puede leer.
  const enDuda = primero?.clave === "confianza";
  return (
    <TablaComparacionAF4
      id="titulo-diagnostico"
      titulo={`Diagnóstico de ${mesLargo(d.mes)}`}
      detalle={`% de los ingresos · margen EBITDA ${porcentaje(d.margenEbitda)}`}
      ariaLabel="Diagnóstico del mes: cada costo sobre los ingresos contra lo habitual"
      columnas={[
        { clave: "estado", etiqueta: "Estado", numerica: false },
        { clave: "mes", etiqueta: mesCorto(d.mes) },
        { clave: "ref", etiqueta: "Habitual", atenuada: true },
        { clave: "dif", etiqueta: "Diferencia" },
        { clave: "monto", etiqueta: "Vale en el mes" },
      ]}
      filas={d.pasos.map((p) => {
        const e = enDuda && p.clave !== "confianza" ? { texto: "En duda", punto: "bg-muted-foreground" } : ESTADO[p.estado];
        return {
          clave: p.clave,
          etiqueta: p.clave === "confianza" && d.mesAnterior ? `${p.etiqueta} (contra ${mesCorto(d.mesAnterior)})` : p.etiqueta,
          celdas: [
            <span key="e" className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${e.punto}`} />
              {e.texto}
            </span>,
            porcentaje(p.actual),
            porcentaje(p.referencia),
            puntos(p.puntos),
            p.estado === "falla" && p.monto > 0 && !enDuda ? dinero(p.monto, moneda) : "—",
          ],
        };
      })}
      pie={
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-3 py-2.5 text-sm">
          <p className="font-medium">
            {accion && primero ? `${primero.clave === "confianza" ? "" : `${primero.etiqueta}: `}${accion.texto}.` : faltaHistoria ? `Faltan meses para comparar: se necesitan ${MIN_MESES_HABITUAL} anteriores.` : "Nada se salió de lo habitual."}
          </p>
          {accion && puedeAbrir(accion.modulo) && (
            <Link href={accion.href(d.mes)} className={`rounded-sm font-medium text-primario underline underline-offset-4 ${anilloFoco}`}>
              {accion.enlace}
            </Link>
          )}
        </div>
      }
    />
  );
}
