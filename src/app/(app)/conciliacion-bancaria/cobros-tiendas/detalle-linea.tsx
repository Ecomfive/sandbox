"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { centavos, NOMBRE_METODO, plata, TIPOS_INGRESO, type Metodo } from "@/lib/conciliacion/cobros-tiendas";
import { filaDeLinea, opcionesDeDiferencia, type ComoDiferencia } from "@/lib/conciliacion/cobros-vista";
import type { ComprobanteVista, LineaVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { RESPONSABLES } from "@/lib/reporteria/cobros";
import { ajustarCobro, desconciliarCobro, elegirDeudoraCobro, observarCobro, otroIngresoCobro, volverACruzarCobro } from "./actions";
import { ConciliarAMano } from "./conciliar-a-mano";
import { Bloque, claseBoton, dato, ElegirDiferencia, EstadoDeFila, ORIGEN_COMPROBANTE, TablaPedidos, VerComprobante } from "./piezas";

type Forma = "mano" | "ajuste" | "observacion" | "otro" | "desconciliar" | null;
type Respuesta = { error: string } | { diferencia: number } | { ok: true } | { pedidos: number; pagados: string[] };
const DEUDORA = "Elige qué tienda le debe este dinero";

/** Una línea del banco: su comprobante, con qué cruzó, sus pedidos y lo que se puede hacer con ella. */
export function DetalleLinea({ l, cuenta, comprobantes, tiendas, puedeEscribir, abrirMano = false, separaTiendas, alAcreditar }: { l: LineaVista; cuenta: string; comprobantes: ComprobanteVista[]; tiendas: { id: string; nombre: string }[]; puedeEscribir: boolean; abrirMano?: boolean; separaTiendas: boolean; alAcreditar: () => void }) {
  const [forma, setForma] = useState<Forma>(abrirMano && puedeEscribir && !(l.estado === "conciliado" || l.estado === "otro_ingreso") ? "mano" : null);
  const [error, setError] = useState<string | null>(null);
  const [diferencia, setDiferencia] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [como, setComo] = useState<ComoDiferencia | null>(null);
  const router = useRouter();
  const { mostrarToast } = useToast();
  const hecha = l.estado === "conciliado" || l.estado === "otro_ingreso";
  // Lo que se cerró en la otra pestaña no tiene registro aquí: se deshace allá.
  const deAlla = hecha && !l.metodo && !l.tipoIngreso;
  const esperado = l.pedidos.reduce((t, p) => t + (p.propuesto ? p.falta : p.esperado), 0);
  const opciones = opcionesDeDiferencia((centavos(l.monto) - centavos(esperado)) / 100, l.pedidos.length);

  const abrir = (f: Forma) => {
    setForma((antes) => (antes === f ? null : f));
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

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "");
    if (forma === "ajuste") void mandar(() => ajustarCobro(l.id, v("motivo"), como ?? "diferencia"), "Línea conciliada con el ajuste.", true);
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
    <article aria-label={`Entrada de ${plata(l.monto)}`} className="flex flex-col">
      <header className="flex flex-col gap-1 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-xl font-semibold tabular-nums">{plata(l.monto)}</h2>
          <EstadoDeFila estado={filaDeLinea(l, cuenta).estado} />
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

      {l.pedidos.length > 0 && <TablaPedidos pedidos={l.pedidos} titulo={l.pedidos[0].propuesto ? "Pedidos que cobraría" : "Pedidos"} puedeEscribir={puedeEscribir} />}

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
          {forma === "mano" && <ConciliarAMano destino={{ linea: l.id }} entro={l.monto} pedidos={l.pedidos} tienda={l.tienda} tiendas={tiendas} separaTiendas={separaTiendas} alCerrar={() => abrir(null)} alGuardar={alAcreditar} />}
          {forma && forma !== "mano" && (
            <form key={forma} onSubmit={enviar} className="flex flex-col gap-3 rounded-lg border border-border p-3">
              {forma === "ajuste" && (
                <>
                {Math.round(l.monto * 100) === Math.round(esperado * 100) ? (
                  <p className="m-0 text-sm">El monto coincide con sus pedidos: al guardar, confirmas que es su comprobante.</p>
                ) : (
                  <p className="m-0 text-sm">
                  Entraron {plata(l.monto)} y {opciones.length ? "al pedido le faltan" : "los pedidos valen"} {plata(esperado)}: {opciones.length ? "la diferencia es de" : "se acepta una diferencia de"} <b className="font-semibold">{l.monto < esperado ? "−" : "+"}{plata(Math.abs(l.monto - esperado))}</b>.
                </p>
                )}
                {opciones.length > 0 && <ElegirDiferencia opciones={opciones} valor={como} alElegir={setComo} />}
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
              ) : (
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
                  {enviando ? "Guardando…" : diferencia !== null ? "Aceptar la diferencia" : { ajuste: Math.round(l.monto * 100) === Math.round(esperado * 100) ? "Confirmar" : opciones.length ? "Guardar" : "Aceptar el ajuste", otro: "Guardar", observacion: "Guardar", desconciliar: "Desconciliar" }[forma]}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}
