"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { NOMBRE_METODO, plata, TIPOS_INGRESO, type Metodo } from "@/lib/conciliacion/cobros-tiendas";
import type { ComprobanteVista, LineaVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { RESPONSABLES } from "@/lib/reporteria/cobros";
import { ajustarCobro, conciliarCobroAMano, desconciliarCobro, elegirDeudoraCobro, observarCobro, otroIngresoCobro, revisarPedidosCobro, volverACruzarCobro, type PedidoPorConfirmar } from "./actions";
import { gruposDe, PedidosPorTienda, textoDeGrupos, type GrupoTienda } from "./pedidos-por-tienda";
import { claseBoton, EnlacesPedido, EstadoLinea, ORIGEN_COMPROBANTE, VerComprobante } from "./piezas";

type Forma = "mano" | "ajuste" | "observacion" | "otro" | "desconciliar" | null;
type Respuesta = { error: string } | { diferencia: number } | { ok: true } | { pedidos: number; pagados: string[] };
const DEUDORA = "Elige qué tienda le debe este dinero";

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-border px-4 py-3">
      <h3 className="m-0 text-sm font-semibold">{titulo}</h3>
      {children}
    </section>
  );
}

const dato = (etiqueta: string, valor: ReactNode) =>
  valor ? (
    <div key={etiqueta} className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="m-0 min-w-0 text-right break-words">{valor}</dd>
    </div>
  ) : null;

/** Una línea del banco: su comprobante, con qué cruzó, sus pedidos y lo que se puede hacer con ella. */
export function DetalleLinea({ l, cuenta, comprobantes, tiendas, puedeEscribir, alAcreditar }: { l: LineaVista; cuenta: string; comprobantes: ComprobanteVista[]; tiendas: { id: string; nombre: string }[]; puedeEscribir: boolean; alAcreditar: () => void }) {
  const [forma, setForma] = useState<Forma>(null);
  const [error, setError] = useState<string | null>(null);
  const [diferencia, setDiferencia] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  // «Conciliar a mano» (30 dic 2026): la tienda se elige, y antes de confirmar se ven los pedidos y la suma contra lo que entró.
  const [grupos, setGrupos] = useState<GrupoTienda[]>([]);
  const [revision, setRevision] = useState<{ pedidos: PedidoPorConfirmar[]; suma: number; diferencia: number } | null>(null);
  const router = useRouter();
  const { mostrarToast } = useToast();
  const hecha = l.estado === "conciliado" || l.estado === "otro_ingreso";
  // Lo que se cerró en la otra pestaña no tiene registro aquí: se deshace allá.
  const deAlla = hecha && !l.metodo && !l.tipoIngreso;
  const esperado = l.pedidos.reduce((t, p) => t + p.esperado, 0);
  const cobrado = l.pedidos.reduce((t, p) => t + p.cobrado, 0);

  const abrir = (f: Forma) => {
    setForma((antes) => (antes === f ? null : f));
    if (f === "mano") setGrupos(gruposDe(l.pedidos, l.tienda));
    setRevision(null);
    setError(null);
    setDiferencia(null);
  };

  async function mandar(accion: () => Promise<Respuesta>, hecho: string, acredita = false) {
    setEnviando(true);
    setError(null);
    try {
      const r = await accion();
      if ("error" in r) return setError(r.error);
      if ("diferencia" in r) return setDiferencia(r.diferencia);
      setForma(null);
      setDiferencia(null);
      mostrarToast("pagados" in r && r.pagados.length ? `${hecho} ${r.pagados.join(", ")} ${r.pagados.length === 1 ? "sigue" : "siguen"} «Pagado» en Shopify.` : hecho, "success");
      if (acredita) alAcreditar();
      else router.refresh();
    } catch {
      setError("Se cortó la conexión. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  async function revisar() {
    if (grupos.some((g) => g.numeros.trim() && !g.tienda)) return setError("Elige la tienda de los pedidos.");
    setEnviando(true);
    setError(null);
    const r = await revisarPedidosCobro(l.id, textoDeGrupos(grupos)).catch(() => ({ error: "Se cortó la conexión. Vuelve a intentarlo." }));
    setEnviando(false);
    if ("error" in r) return setError(r.error);
    setRevision(r);
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "");
    if (forma === "mano") {
      if (!revision) return void revisar();
      void mandar(() => conciliarCobroAMano(l.id, textoDeGrupos(grupos), v("motivo"), revision.diferencia !== 0 || diferencia !== null), "Línea conciliada a mano.", true);
    }
    if (forma === "ajuste") void mandar(() => ajustarCobro(l.id, v("motivo")), "Línea conciliada con el ajuste.", true);
    if (forma === "otro") void mandar(() => otroIngresoCobro(l.id, v("tipo"), v("tienda"), v("motivo")), "Quedó como otro ingreso.");
    if (forma === "desconciliar") void mandar(() => desconciliarCobro(l.id, v("motivo")), "Línea desconciliada: sus pedidos vuelven a «no acreditado».");
    if (forma === "observacion") void mandar(() => observarCobro(l.id, `${v("pedido")} ${v("tienda")}`, v("responsable"), v("texto")), "Observación guardada. Se sigue en la Reportería.");
  }

  const boton = (f: Exclude<Forma, null>, texto: string) => (
    <button type="button" aria-expanded={forma === f} onClick={() => abrir(f)} className={`${claseBoton} ${forma === f ? "border-foreground" : ""}`}>
      {texto}
    </button>
  );
  const motivo = (
    <label className="flex flex-col gap-1">
      <span className={labelClass}>Motivo</span>
      <textarea name="motivo" required maxLength={300} rows={2} className={fieldClass} />
    </label>
  );

  return (
    <article aria-label={`Entrada de ${plata(l.monto)}`} className="flex flex-col rounded-xl border border-border bg-card">
      <header className="flex flex-col gap-1 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-xl font-semibold tabular-nums">{plata(l.monto)}</h2>
          <EstadoLinea estado={l.estado} />
        </div>
        <p className="m-0 text-sm break-words">{l.descripcion}</p>
        <p className="m-0 text-xs text-muted-foreground">{[cuenta, `${l.fecha.slice(8, 10)}/${l.fecha.slice(5, 7)}/${l.fecha.slice(0, 4)}`, l.referencia && `ref. ${l.referencia}`].filter(Boolean).join(" · ")}</p>
      </header>

      {(l.comprobantes.length > 0 || !hecha) && (
        <Bloque titulo={comprobantes.length > 1 ? `Comprobantes (${comprobantes.length})` : "Comprobante"}>
          {comprobantes.length ? (
            comprobantes.map((c) => (
              <div key={c.id} className="flex flex-col gap-2 text-sm">
                <dl className="m-0 flex flex-col gap-1">
                  {dato("De", ORIGEN_COMPROBANTE[c.origen])}
                  {dato("Pedido", c.pedido && `#${c.pedido}`)}
                  {dato("Monto", c.lectura?.monto !== null && c.lectura?.monto !== undefined && plata(c.lectura.monto))}
                  {dato("Cuenta", c.lectura?.cuenta)}
                  {dato("A nombre de", c.lectura?.titular)}
                  {dato("Fecha", c.lectura?.fecha && [`${c.lectura.fecha.slice(8, 10)}/${c.lectura.fecha.slice(5, 7)}/${c.lectura.fecha.slice(0, 4)}`, c.lectura.hora].filter(Boolean).join(" "))}
                  {dato("Confirmación", c.lectura?.confirmacion ?? c.lectura?.autorizacion ?? c.lectura?.secuencia)}
                </dl>
                <div>
                  <VerComprobante id={c.id} pdf={c.pdf} nombre={c.pedido ? `pedido ${c.pedido}` : plata(c.lectura?.monto ?? l.monto)} />
                </div>
              </div>
            ))
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Sin comprobante.</p>
          )}
        </Bloque>
      )}

      <Bloque titulo="Con qué cruzó">
        <p className="m-0 text-sm break-words">
          {l.metodo && <b className="font-medium">{NOMBRE_METODO[l.metodo as Metodo] ?? l.metodo}. </b>}
          {l.tipoIngreso && <b className="font-medium">{l.tipoIngreso}{l.tienda ? ` de ${l.tienda}` : ""}. </b>}
          {l.motivo}
        </p>
        {l.cobros > 0 && <p className="m-0 text-sm text-muted-foreground">{l.cobros} {l.cobros === 1 ? "cobro" : "cobros"} del reporte.</p>}
        {l.ajuste !== null && l.ajuste !== 0 && <p className="m-0 text-sm">Ajuste aceptado: <b className="font-medium tabular-nums">{l.ajuste > 0 ? "+" : "−"}{plata(Math.abs(l.ajuste))}</b></p>}
        {l.avisos.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
            {l.avisos.map((a) => (
              <li key={a} className="flex gap-2">
                <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
                <span className="min-w-0 break-words">
                  {a}
                  {puedeEscribir && a.startsWith(DEUDORA) && (
                    <span className="mt-1.5 flex flex-wrap gap-2">
                      {tiendas.filter((t) => !a.endsWith(` de ${t.nombre}`)).map((t) => (
                        <button key={t.id} type="button" disabled={enviando} onClick={() => mandar(() => elegirDeudoraCobro(l.id, t.id), `Quedó anotado que ${t.nombre} lo debe.`)} className={claseBoton}>
                          Lo debe {t.nombre}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {l.por && <p className="m-0 text-xs text-muted-foreground">{l.delExcel ? "Del Excel · " : ""}{l.por}</p>}
      </Bloque>

      {l.pedidos.length > 0 && (
        <Bloque titulo={`${l.pedidos[0].propuesto ? "Pedidos que cobraría" : "Pedidos"} (${l.pedidos.length})`}>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Pedidos de esta línea">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="py-1 pr-2 text-left font-medium">Pedido</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Esperado</th>
                  <th scope="col" className="px-2 py-1 text-right font-medium">Cobrado</th>
                  <th scope="col" className="py-1 pl-2 text-right font-medium">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {l.pedidos.map((p) => (
                  <tr key={p.ordenId} className="border-t border-border/60 align-top">
                    <td className="py-2 pr-2">
                      <span className="font-medium">#{p.numero}</span> <span className="text-muted-foreground">{p.tienda}</span>
                      <EnlacesPedido p={p} />
                      <span className={`block text-xs ${p.error ? "text-destructive" : "text-muted-foreground"}`}>{p.propuesto ? "" : p.error ? `Sin acreditar: ${p.error}` : p.pagado ? "Acreditado y pagado" : p.acreditado ? "Acreditado" : "Falta acreditarlo en Shopify"}</span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{plata(p.esperado)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{plata(p.cobrado)}</td>
                    <Diferencia n={p.cobrado - p.esperado} />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-semibold">
                  <th scope="row" className="py-2 pr-2 text-left">Total</th>
                  <td className="px-2 py-2 text-right tabular-nums">{plata(esperado)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{plata(cobrado)}</td>
                  <Diferencia n={cobrado - esperado} />
                </tr>
              </tfoot>
            </table>
          </div>
        </Bloque>
      )}

      {puedeEscribir && !deAlla && (
        <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
          <div className="flex flex-wrap gap-2">
            {!hecha && boton("mano", "Conciliar a mano")}
            {!hecha && l.conPropuesta && boton("ajuste", "Ajuste")}
            {!hecha && boton("otro", "Otro ingreso")}
            {boton("observacion", "Observación")}
            {!hecha && l.motivo.startsWith("Desconciliada") && (
              <button type="button" disabled={enviando} onClick={() => mandar(() => volverACruzarCobro(l.id), "Se mirará en el próximo cruce.")} className={claseBoton}>
                Volver a cruzar
              </button>
            )}
            {hecha && boton("desconciliar", "Desconciliar")}
          </div>
          {forma && (
            <form key={forma} onSubmit={enviar} className="flex flex-col gap-3 rounded-lg border border-border p-3">
              {forma === "mano" && (
                <PedidosPorTienda
                  lineaId={l.id}
                  grupos={grupos}
                  tiendas={tiendas}
                  revision={revision}
                  entro={l.monto}
                  alCambiar={(g) => {
                    setGrupos(g);
                    setRevision(null);
                    setError(null);
                  }}
                />
              )}
              {forma === "ajuste" && (
                <>
                {Math.round(l.monto * 100) === Math.round(esperado * 100) ? (
                  <p className="m-0 text-sm">El monto coincide con sus pedidos: al guardar, confirmas que es su comprobante.</p>
                ) : (
                  <p className="m-0 text-sm">
                  Entraron {plata(l.monto)} y los pedidos valen {plata(esperado)}: se acepta una diferencia de <b className="font-semibold">{l.monto < esperado ? "−" : "+"}{plata(Math.abs(l.monto - esperado))}</b>.
                </p>
                )}
                </>
              )}
              {forma === "otro" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className={labelClass}>Qué es</span>
                    <select name="tipo" required defaultValue="" className={fieldClass}>
                      <option value="" disabled>Elige</option>
                      {TIPOS_INGRESO.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className={labelClass}>Tienda</span>
                    <select name="tienda" required defaultValue="" className={fieldClass}>
                      <option value="" disabled>Elige</option>
                      {tiendas.map((t) => (
                        <option key={t.id} value={t.id}>{t.nombre}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {forma === "observacion" ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex flex-col gap-1">
                      <span className={labelClass}>Tienda</span>
                      <select name="tienda" required defaultValue={l.pedidos.length === 1 ? l.pedidos[0].tienda : (tiendas.find((t) => t.nombre === l.tienda)?.nombre ?? "")} className={fieldClass}>
                        <option value="" disabled>Elige</option>
                        {tiendas.map((t) => (
                          <option key={t.id}>{t.nombre}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={labelClass}>Pedido</span>
                      <input name="pedido" required defaultValue={l.pedidos.length === 1 ? l.pedidos[0].numero : ""} placeholder="148734" className={fieldClass} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className={labelClass}>Responsable</span>
                      <select name="responsable" required defaultValue="" className={fieldClass}>
                        <option value="" disabled>Elige</option>
                        {Object.entries(RESPONSABLES).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className={labelClass}>Observación</span>
                    <textarea name="texto" required minLength={3} maxLength={1000} rows={3} className={fieldClass} />
                  </label>
                </>
              ) : forma === "mano" && !revision ? null : (
                motivo
              )}
              {forma === "desconciliar" && l.pedidos.some((p) => p.pagado) && <p className="m-0 text-sm">Los que ya están «Pagado» en Shopify siguen así: allá no se puede quitar.</p>}
              {diferencia !== null && (
                <p role="alert" className="m-0 text-sm">
                  Los pedidos no suman lo que entró: hay una diferencia de <b className="font-semibold">{diferencia > 0 ? "+" : "−"}{plata(Math.abs(diferencia))}</b>. Si está bien, vuelve a confirmar.
                </p>
              )}
              {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => abrir(null)} disabled={enviando} className={`min-h-10 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground ${anilloFoco}`}>
                  Cancelar
                </button>
                <Button type="submit" disabled={enviando}>
                  {enviando ? "Guardando…" : diferencia !== null ? "Aceptar la diferencia" : { mano: !revision ? "Ver los pedidos" : revision.diferencia ? "Conciliar con esa diferencia" : "Conciliar", ajuste: Math.round(l.monto * 100) === Math.round(esperado * 100) ? "Confirmar" : "Aceptar el ajuste", otro: "Guardar", observacion: "Guardar", desconciliar: "Desconciliar" }[forma]}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function Diferencia({ n }: { n: number }) {
  const c = Math.round(n * 100) / 100;
  return <td className={`py-2 pl-2 text-right tabular-nums ${c ? "font-medium text-destructive" : "text-muted-foreground"}`}>{c ? `${c > 0 ? "+" : "−"}${plata(Math.abs(c))}` : "—"}</td>;
}
