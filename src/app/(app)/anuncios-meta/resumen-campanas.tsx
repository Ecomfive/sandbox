import { MEZCLA_DE_ANGULOS } from "@/lib/meta-ads/atributos-video";
import Link from "next/link";
import { conSigno, conSignoCompacto, CPA_TOPE_PREDETERMINADO, dolaresEnteros, GASTO_MINIMO_CONFIABLE } from "@/lib/meta-ads/metricas";
import { NOMBRE_ETAPA, type Etapa } from "@/lib/meta-ads/nombre";
import type { CampanaVista } from "@/lib/meta-ads/vistas";
import { NOMBRE_VEREDICTO, resultadoDe, veredictoDe, type Veredicto } from "./def-campanas";
import { Anillo, BarraApilada, coloresDeAngulos, Leyenda, TarjetaMeta } from "./graficas";
import { TemasDeTacticas } from "./cuales";
import { COLOR_VEREDICTO, LeyendaDeVeredictos } from "./campanas-por-veredicto";

const EXPLICA_VEREDICTO: Record<Veredicto, string> = {
  deja: `Gastó $${GASTO_MINIMO_CONFIABLE} o más y dejó más de lo que se gastó en anuncios: con los costos reales de su producto (venta, producto, envíos y operativo de lo que llega) o, si todavía no se conocen, contra su CPA tope.`,
  pierde: `Gastó $${GASTO_MINIMO_CONFIABLE} o más y dejó menos de lo que se gastó en anuncios: con los costos reales de su producto o, si todavía no se conocen, contra su CPA tope.`,
  poca_data: `Gastó menos de $${GASTO_MINIMO_CONFIABLE} en estas fechas: todavía no alcanza para decir si funciona. Elige un periodo más largo (30 días, 3 meses…) para que sumen más datos.`,
  sin_gasto: "Existe en la cuenta pero no gastó nada en estas fechas (pausada, archivada o sin entregas).",
};
const COLOR_ETAPA: Record<Etapa | "sin", string> = { testing: "var(--azul)", venta: "var(--primario)", escala: "var(--success)", retargeting: "var(--warning)", sin: "var(--grafica-5)" };

/**
 * Arriba de Campañas: cómo van todas las campañas del periodo de un vistazo — cuántas dejan ganancia o pierden, cuánto se gastó y qué dejó, en qué etapa están y de qué ángulos están hechas
 * (el de cada una es el que usan la mayoría de sus videos; las que no tienen uno dominante van en «Mezcla de ángulos»).
 */
export function ResumenCampanas({ campanas }: { campanas: CampanaVista[] }) {
  const veredictos: Record<Veredicto, number> = { deja: 0, pierde: 0, poca_data: 0, sin_gasto: 0 };
  for (const c of campanas) veredictos[veredictoDe(c)]++;
  const gasto = campanas.reduce((s, c) => s + c.r.gasto, 0);
  const sinTope = campanas.filter((c) => !c.topeDefinido && c.r.gasto > 0).length;
  const compras = campanas.reduce((s, c) => s + c.r.compras, 0);
  const total = campanas.reduce((s, c) => s + resultadoDe(c).valor, 0);
  const conCostos = campanas.filter((c) => c.r.gasto > 0 && resultadoDe(c).base === "costos").length;
  const conGasto = campanas.filter((c) => c.r.gasto > 0).length;
  const etapas: Record<Etapa | "sin", number> = { testing: 0, venta: 0, escala: 0, retargeting: 0, sin: 0 };
  for (const c of campanas) etapas[c.etapa ?? "sin"]++;
  const partesEtapa = (Object.keys(etapas) as (Etapa | "sin")[]).filter((k) => etapas[k] > 0).map((k) => ({ nombre: k === "sin" ? "Sin etapa" : NOMBRE_ETAPA[k], valor: etapas[k], color: COLOR_ETAPA[k] }));
  const angulos = new Map<string, number>();
  for (const c of campanas) if (c.angulo) angulos.set(c.angulo, (angulos.get(c.angulo) ?? 0) + 1);
  const mezcla = angulos.get(MEZCLA_DE_ANGULOS) ?? 0;
  const colores = coloresDeAngulos(campanas);
  const partesAngulo = [...angulos]
    .filter(([n]) => n !== MEZCLA_DE_ANGULOS)
    .sort((a, b) => b[1] - a[1])
    .map(([nombre, valor]) => ({ nombre, valor, color: colores.get(nombre) ?? "var(--grafica-5)" }));
  if (mezcla > 0) partesAngulo.push({ nombre: MEZCLA_DE_ANGULOS, valor: mezcla, color: "var(--grafica-5)" });
  const sinAngulo = campanas.filter((c) => !c.angulo).length;
  // De qué son las campañas clasificadas con una táctica general: los temas de sus videos, con en cuántas campañas sale cada uno.
  const temas = partesAngulo.flatMap((p) => {
    const cuenta = new Map<string, number>();
    for (const c of campanas) if (c.angulo === p.nombre) for (const d of c.angulos.find((a) => a.angulo === p.nombre)?.detalles ?? []) cuenta.set(d, (cuenta.get(d) ?? 0) + 1);
    const lista = [...cuenta].sort((a, b) => b[1] - a[1]);
    if (!lista.length) return [];
    return [{ nombre: p.nombre, texto: `${lista.slice(0, 5).map(([d, n]) => `${d} (${n} ${n === 1 ? "campaña" : "campañas"})`).join(", ")}${lista.length > 5 ? ` y ${lista.length - 5} temas más` : ""}` }];
  });
  if (campanas.length === 0) return null;
  const tipos = Object.keys(veredictos) as Veredicto[];
  return (
    <section aria-label="Resumen de las campañas" className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <TarjetaMeta titulo="Cómo van" derecha={`${campanas.length} campañas`} id="resumen-veredictos">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <Anillo
            tamano={112}
            grosor={13}
            etiqueta={`Campañas: ${tipos.map((v) => `${veredictos[v]} ${NOMBRE_VEREDICTO[v].toLowerCase()}`).join(", ")}`}
            partes={tipos.map((v) => ({ nombre: NOMBRE_VEREDICTO[v], valor: veredictos[v], color: COLOR_VEREDICTO[v] }))}
            centro={
              <>
                <span title={conSigno(total)} className={`text-lg font-semibold tabular-nums ${total >= 0 ? "text-success" : "text-destructive"}`}>
                  {conSignoCompacto(total)}
                </span>
                <span className="text-[11px] text-muted-foreground">estimado</span>
              </>
            }
          />
          <div className="flex min-w-[10rem] flex-1 flex-col gap-2">
            <LeyendaDeVeredictos campanas={campanas} explica={EXPLICA_VEREDICTO} enCampanas />
            <p className="m-0 text-xs text-muted-foreground tabular-nums">
              {dolaresEnteros(gasto)} gastados · {compras} compras
            </p>
            {conGasto > 0 && (
              <p className="m-0 text-xs text-muted-foreground">
                {conCostos === conGasto ? "Todas" : `${conCostos} de ${conGasto}`} con los costos reales de su producto{conCostos === conGasto ? "." : "; el resto, contra su CPA tope."}
              </p>
            )}
            {sinTope > 0 && (
              <p className="m-0 flex items-start gap-2 text-xs text-muted-foreground">
                <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--warning)" }} />
                <span>
                  {sinTope} {sinTope === 1 ? "campaña usa" : "campañas usan"} el CPA tope general de ${CPA_TOPE_PREDETERMINADO} (más bajo si su producto envía o entrega peor):{" "}
                  <Link href="/anuncios-meta/cuentas" className="font-medium text-foreground underline underline-offset-2">
                    ver los CPA tope
                  </Link>
                </span>
              </p>
            )}
          </div>
        </div>
      </TarjetaMeta>

      <TarjetaMeta titulo="Etapa y ángulos" derecha="Cuántas campañas hay en cada uno" id="resumen-mezcla">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="m-0 text-xs font-medium text-muted-foreground">Etapa</p>
            <BarraApilada partes={partesEtapa} alto={14} conPorcentaje etiqueta={`Campañas por etapa: ${partesEtapa.map((p) => `${p.valor} ${p.nombre}`).join(", ")}`} />
            <Leyenda partes={partesEtapa.map((p) => ({ nombre: p.nombre, color: p.color, texto: String(p.valor) }))} />
          </div>
          <div className="flex flex-col gap-2">
            <p className="m-0 text-xs font-medium text-muted-foreground">Ángulo con que se clasifica cada campaña</p>
            {partesAngulo.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">Todavía no hay videos con ángulo. Analízalos en Videos.</p>
            ) : (
              <>
                <BarraApilada partes={partesAngulo} alto={14} conPorcentaje etiqueta={`Campañas por ángulo: ${partesAngulo.map((p) => `${p.valor} ${p.nombre}`).join(", ")}`} />
                <Leyenda partes={partesAngulo.map((p) => ({ nombre: p.nombre, color: p.color, texto: String(p.valor) }))} />
                <TemasDeTacticas temas={temas} />
                {sinAngulo > 0 && <p className="m-0 text-xs text-muted-foreground">{sinAngulo} {sinAngulo === 1 ? "campaña sin ángulo" : "campañas sin ángulo"} (sus videos todavía no se analizaron).</p>}
              </>
            )}
          </div>
        </div>
      </TarjetaMeta>
    </section>
  );
}
