"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  CORTE_CPA,
  CORTE_CTR,
  CORTE_SIN_COMPRAS,
  CPA_PRIORIDAD_ALTA,
  CPA_WINNER,
  ETIQUETA_PRIORIDAD,
  GASTO_TEST_COMPLETO,
  DIAS_LECTURA_TEST,
  alertaCorte,
  cupoRestante,
  esTestOlvidado,
  prioridadDe,
  type Tope,
  type UsoMes,
} from "@/lib/productos-test/automatico";
import { guardarTopeTesting, leerTestsAhora } from "./actions";

export interface TestEnCurso {
  id: string;
  nombre: string;
  campanaUrl: string | null;
  fechaTest: string | null;
  leidoEn: string | null;
  error: string | null;
  gasto: number | null;
  compras: number | null;
  cpa: number | null;
  ctr: number | null;
  hookRate: number | null;
  cvr: number | null;
}

export interface TestDecidido {
  id: string;
  nombre: string;
  estado: string;
  decididoEn: string;
  gasto: number | null;
  compras: number | null;
  cpa: number | null;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const usd = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("es-CR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-CR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);

function haceCuanto(iso: string | null): string {
  if (!iso) return "sin leer todavía";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "leído recién";
  if (min < 60) return `leído hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `leído hace ${h} h` : `leído hace ${Math.round(h / 24)} d`;
}

const celda = "border-b border-border px-3 py-2 text-[13px]";
const th = "border-b border-border bg-muted px-3 py-2 text-left text-[11px] font-semibold tracking-[0.05em] text-muted-foreground uppercase";
const buscar = (nombre: string) => `/productos-test/productos?buscar=${encodeURIComponent(nombre)}`;

export function VistaEnCurso({
  hoy,
  enCurso,
  decididos,
  mes,
  uso,
  tope,
  topeCambiadoPor,
  falta1019,
  puedeEscribir,
}: {
  hoy: string;
  enCurso: TestEnCurso[];
  decididos: TestDecidido[];
  mes: string;
  uso: UsoMes;
  tope: Tope;
  topeCambiadoPor: string | null;
  falta1019: boolean;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [leyendo, iniciarLectura] = useTransition();
  const [guardando, iniciarGuardado] = useTransition();
  const [editandoTope, setEditandoTope] = useState(false);
  const restante = cupoRestante(uso, tope);
  const nombreMes = MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
  // Los olvidados (más de DIAS_LECTURA_TEST días en «Testeando») no cuentan: ya no se leen ni se pausan.
  const paraPausar = enCurso.filter((t) => !esTestOlvidado(t.fechaTest, hoy) && t.gasto !== null && alertaCorte({ gasto: t.gasto, compras: t.compras ?? 0, cpa: t.cpa, ctr: t.ctr }));

  function leer() {
    iniciarLectura(async () => {
      try {
        const r = await leerTestsAhora();
        const partes = [`${r.leidos} de ${r.tests} leídos`];
        if (r.decididos.length) partes.push(`${r.decididos.length} decididos`);
        if (r.errores.length) partes.push(`${r.errores.length} con error`);
        mostrarToast(r.tests ? partes.join(" · ") : "No hay tests en «Testeando» con link de campaña.", r.errores.length ? "destructive" : undefined);
        router.refresh();
      } catch (e) {
        mostrarToast(e instanceof Error ? e.message : "No se pudo leer Meta.", "destructive");
      }
    });
  }

  function guardarTope(formData: FormData) {
    iniciarGuardado(async () => {
      try {
        await guardarTopeTesting(formData);
        setEditandoTope(false);
        router.refresh();
      } catch (e) {
        mostrarToast(e instanceof Error ? e.message : "No se pudo guardar el cupo.", "destructive");
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {falta1019 && (
        <p className="rounded-[10px] border border-privado/40 bg-privado/5 px-4 py-3 text-sm">
          Falta correr la migración <b>1019</b>: hasta entonces el sistema no puede leer los tests de Meta ni guardar el cupo.
        </p>
      )}

      {/* El cupo del mes */}
      <section aria-labelledby="t-cupo" className="rounded-[10px] border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 id="t-cupo" className="text-sm font-semibold">
            Cupo de {nombreMes}
          </h2>
          {puedeEscribir && !editandoTope && (
            <Button variant="ghost" onClick={() => setEditandoTope(true)} disabled={falta1019}>
              {tope.tests === null && tope.gasto === null ? "Poner tope" : "Cambiar tope"}
            </Button>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            <b className="tabular-nums">{uso.tests}</b>
            {tope.tests !== null && <span className="text-muted-foreground"> de {tope.tests}</span>} tests
          </span>
          <span>
            <b className="tabular-nums">{usd(uso.gasto)}</b>
            {tope.gasto !== null && <span className="text-muted-foreground"> de {usd(tope.gasto)}</span>} gastados
          </span>
          {uso.tests > 0 && <span className="text-muted-foreground">promedio {usd(uso.gasto / uso.tests)} por test</span>}
          {restante.agotado && <span className="font-semibold text-privado">Cupo agotado: no lances más tests este mes</span>}
          {!restante.agotado && (restante.tests !== null || restante.gasto !== null) && (
            <span className="text-muted-foreground">
              Quedan {restante.tests !== null ? `${restante.tests} tests` : ""}
              {restante.tests !== null && restante.gasto !== null ? " y " : ""}
              {restante.gasto !== null ? usd(restante.gasto) : ""}
            </span>
          )}
        </div>
        {tope.tests === null && tope.gasto === null && !editandoTope && (
          <p className="mt-1 text-xs text-muted-foreground">Sin tope. Con un tope, el equipo ve cuánto queda y se testea solo lo de más probabilidad (en Selección).</p>
        )}
        {topeCambiadoPor && !editandoTope && <p className="mt-1 text-xs text-muted-foreground">Tope puesto por {topeCambiadoPor}.</p>}
        {editandoTope && (
          <form action={guardarTope} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Tests al mes
              <input name="tests_mes" inputMode="numeric" defaultValue={tope.tests ?? ""} placeholder="Sin tope" className="w-28 rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Gasto al mes (USD)
              <input name="gasto_mes" inputMode="decimal" defaultValue={tope.gasto ?? ""} placeholder="Sin tope" className="w-32 rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground" />
            </label>
            <Button type="submit" disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setEditandoTope(false)}>
              Cancelar
            </Button>
          </form>
        )}
      </section>

      {/* Los tests corriendo */}
      <section aria-labelledby="t-curso" className="min-w-0 rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 id="t-curso" className="text-sm font-semibold">
              Tests corriendo <span className="text-muted-foreground tabular-nums">({enCurso.length})</span>
              {paraPausar.length > 0 && <span className="ml-2 rounded-full bg-privado px-2 py-0.5 text-xs text-white">{paraPausar.length} para pausar</span>}
            </h2>
            <p className="text-xs text-muted-foreground">Los que están en «Testeando» con el link de su campaña. El sistema los lee de Meta cada 15 minutos.</p>
          </div>
          {puedeEscribir && (
            <Button variant="secondary" onClick={leer} disabled={leyendo || falta1019}>
              {leyendo ? "Leyendo Meta..." : "Leer ahora"}
            </Button>
          )}
        </div>
        {enCurso.length === 0 ? (
          <p className="border-t border-border px-4 py-8 text-center text-sm text-muted-foreground">
            No hay tests corriendo. Cuando lances uno, ponlo en «Testeando» y pega el link de la campaña de Ads Manager.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Producto</th>
                  <th className={`${th} text-right`}>Gasto</th>
                  <th className={`${th} text-right`}>Compras</th>
                  <th className={`${th} text-right`}>CPA</th>
                  <th className={`${th} text-right`}>CTR</th>
                  <th className={`${th} text-right`}>Hook</th>
                  <th className={th}>Qué hacer</th>
                </tr>
              </thead>
              <tbody>
                {enCurso.map((t) => {
                  const alerta = t.gasto === null || esTestOlvidado(t.fechaTest, hoy) ? null : alertaCorte({ gasto: t.gasto, compras: t.compras ?? 0, cpa: t.cpa, ctr: t.ctr });
                  return (
                    <tr key={t.id} className={alerta ? "bg-privado/5" : undefined}>
                      <td className={celda}>
                        <Link href={buscar(t.nombre)} className="font-medium hover:underline">
                          {t.nombre}
                        </Link>
                        <div className="text-xs text-muted-foreground" suppressHydrationWarning>
                          {haceCuanto(t.leidoEn)}
                          {t.campanaUrl && (
                            <>
                              {" · "}
                              <a href={t.campanaUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                                campaña
                              </a>
                            </>
                          )}
                        </div>
                      </td>
                      <td className={`${celda} text-right tabular-nums`}>{usd(t.gasto)}</td>
                      <td className={`${celda} text-right tabular-nums`}>{t.compras ?? "—"}</td>
                      <td className={`${celda} text-right tabular-nums`}>{usd(t.cpa)}</td>
                      <td className={`${celda} text-right tabular-nums`}>{pct(t.ctr)}</td>
                      <td className={`${celda} text-right tabular-nums`}>{pct(t.hookRate)}</td>
                      <td className={`${celda} max-w-80`}>
                        {esTestOlvidado(t.fechaTest, hoy) ? (
                          <span className="text-xs text-muted-foreground">Lleva más de {DIAS_LECTURA_TEST} días en «Testeando»: el sistema ya no lo lee. Ciérralo a mano (Winner o Fallido).</span>
                        ) : t.error ? (
                          <span className="text-xs text-destructive">{t.error}</span>
                        ) : alerta ? (
                          <span className="text-xs">
                            <b className="text-privado">Pausar en Meta.</b> {alerta}
                          </span>
                        ) : t.gasto === null ? (
                          <span className="text-xs text-muted-foreground">Esperando la primera lectura</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Va bien: dejarlo correr</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Lo que el sistema ya decidió */}
      <section aria-labelledby="t-decididos" className="min-w-0 rounded-[10px] border border-border bg-card">
        <div className="px-4 py-3">
          <h2 id="t-decididos" className="text-sm font-semibold">
            Decididos por el sistema <span className="font-normal text-muted-foreground">(últimos 7 días)</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Con {usd(GASTO_TEST_COMPLETO)} gastados, o con la campaña pausada perdiendo, el test pasa solo a Winner (CPA menor a {usd(CPA_WINNER)}) o a Fallido.
          </p>
        </div>
        {decididos.length === 0 ? (
          <p className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">Todavía no decidió ninguno.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Producto</th>
                  <th className={th}>Resultado</th>
                  <th className={th}>Prioridad</th>
                  <th className={`${th} text-right`}>Gasto</th>
                  <th className={`${th} text-right`}>Compras</th>
                  <th className={`${th} text-right`}>CPA</th>
                </tr>
              </thead>
              <tbody>
                {decididos.map((t) => {
                  const winner = t.estado === "winner" || t.estado === "enviado_a_compras";
                  const prioridad = winner ? prioridadDe(t.cpa) : null;
                  return (
                    <tr key={t.id}>
                      <td className={celda}>
                        <Link href={buscar(t.nombre)} className="font-medium hover:underline">
                          {t.nombre}
                        </Link>
                      </td>
                      <td className={celda}>{winner ? <b className="text-privado">Winner</b> : t.estado === "fallido" ? "Fallido" : t.estado}</td>
                      <td className={celda}>{prioridad ? ETIQUETA_PRIORIDAD[prioridad] : "—"}</td>
                      <td className={`${celda} text-right tabular-nums`}>{usd(t.gasto)}</td>
                      <td className={`${celda} text-right tabular-nums`}>{t.compras ?? "—"}</td>
                      <td className={`${celda} text-right tabular-nums`}>{usd(t.cpa)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Las reglas, a la vista */}
      <section className="rounded-[10px] border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <h2 className="mb-1 text-sm font-semibold text-foreground">Cuándo pausar</h2>
        <ul className="list-disc space-y-0.5 pl-5">
          <li>
            Con {usd(CORTE_CTR.gasto)} gastados y CTR menor a {CORTE_CTR.ctrMenorA} %.
          </li>
          <li>Con {usd(CORTE_SIN_COMPRAS.gasto)} gastados y ninguna compra.</li>
          <li>
            Con {usd(CORTE_CPA.gasto)} gastados y CPA mayor a {usd(CORTE_CPA.cpaMayorA)}.
          </li>
        </ul>
        <p className="mt-1">
          Salen de 611 tests reales (jun–oct 2026): juntas ahorran cerca de un cuarto del gasto y casi no pierden winners. Prioridad del winner: ALTA con CPA menor a {usd(CPA_PRIORIDAD_ALTA)}, Normal de {usd(CPA_PRIORIDAD_ALTA)} a {usd(CPA_WINNER)}.
        </p>
      </section>
    </div>
  );
}
