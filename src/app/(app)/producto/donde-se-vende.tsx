"use client";

import { useEffect, useState } from "react";
import { MonedaCompetencia } from "@/components/competencia/moneda-competencia";
import { BloqueCompetencia, FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { Bandera } from "@/components/paises/bandera";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { precioEn } from "@/lib/competencia/analisis";
import { NOMBRE_PLATAFORMA } from "@/lib/competencia/donde-se-vende";
import { formatearFecha } from "@/lib/formato";
import { guardarMercado, guardarPalabrasClave, obtenerDondeSeVende, type DondeSeVendeDatos, type PaisEnVenta } from "./donde-se-vende-actions";

const campo = `w-full rounded-md border border-border-control bg-card px-2 py-1 text-sm disabled:opacity-60 ${anilloFoco}`;
const columnas = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @2xl:grid-cols-[130px_minmax(0,1fr)_110px_140px_90px]";
const DIAS_VIEJO = 7;

const enlaceAnuncios = (pais: string, busqueda: string) =>
  `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${pais}&q=${encodeURIComponent(busqueda)}&search_type=keyword_exact_phrase&media_type=all`;

const cuantos = (anunciantes: string) => anunciantes.split(",").filter((a) => a.trim()).length;
/** «Ninguno» anotado a mano: se miró la biblioteca de anuncios y no hay nadie. */
const ninguno = (anunciantes: string) => /^ning[uú]n[oa]?$/i.test(anunciantes.trim());
const textoAnuncian = (anunciantes: string) => (!anunciantes ? "sin revisar" : ninguno(anunciantes) ? "ninguno" : `${cuantos(anunciantes)} anunciante${cuantos(anunciantes) === 1 ? "" : "s"}`);
const viejo = (fecha: string) => Date.now() - Date.parse(fecha) > DIAS_VIEJO * 86_400_000;

/** El resumen de arriba: si alguien vende el mismo, en qué países se ha leído y en cuáles falta. */
function resumen(paises: PaisEnVenta[]) {
  const leidos = paises.filter((p) => p.propuesta !== "falta_leer");
  const faltan = paises.filter((p) => p.propuesta === "falta_leer");
  const conEl = leidos.filter((p) => p.items.some((i) => i.mismo));
  return {
    titulo: !leidos.length ? "Todavía no hay catálogos leídos" : conEl.length ? `Ya lo venden en ${conEl.map((p) => p.nombre).join(", ")}` : "Nadie vende el mismo producto",
    detalle: [leidos.length ? `en lo que se ha leído (${leidos.map((p) => p.nombre).join(", ")}).` : "", faltan.length ? `Faltan ${faltan.map((p) => p.nombre).join(", ")}.` : ""].filter(Boolean).join(" "),
  };
}

/**
 * «Dónde se vende» de la ficha de un producto (17 dic 2026, pedido de Hernán): país por país y plataforma por plataforma, quién lo
 * tiene ya o algo parecido, quién lo anuncia, la decisión de cada país (pedir o no pedir, que le avisa a Compras) y las unidades del primer pedido.
 */
export function DondeSeVende({ skuId, puedeEscribir }: { skuId: string; puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const [datos, setDatos] = useState<DondeSeVendeDatos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [comparando, setComparando] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    // Cada uso lleva `key={skuId}`: con otro producto el bloque se vuelve a montar vacío.
    let vigente = true;
    obtenerDondeSeVende(skuId)
      .then((r) => {
        if (!vigente) return;
        if (r.error !== undefined) setError(r.error);
        else setDatos(r.datos ?? null);
      })
      .catch(() => vigente && setError("No se pudo buscar en la competencia."));
    return () => {
      vigente = false;
    };
  }, [skuId, vuelta]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!datos) return <p className="text-sm text-muted-foreground">Buscando en la competencia…</p>;

  const puede = puedeEscribir && !datos.faltaMigracion;
  const guardarClave = async (texto: string) => {
    if (texto.trim() === datos.palabrasClave) return;
    const r = await guardarPalabrasClave(skuId, texto).catch(() => ({ error: "No se pudo guardar." }));
    if (r.error) return mostrarToast(r.error, "destructive");
    mostrarToast("Palabra clave guardada");
    setVuelta((v) => v + 1);
  };
  const guardar = async (codigo: string, cambios: Parameters<typeof guardarMercado>[2], local: Partial<PaisEnVenta>) => {
    const r = await guardarMercado(skuId, codigo, cambios).catch(() => ({ error: "No se pudo guardar." }));
    if (r.error) return mostrarToast(r.error, "destructive");
    setDatos((d) => d && { ...d, paises: d.paises.map((p) => (p.codigo === codigo ? { ...p, ...local } : p)) });
    mostrarToast("Guardado");
  };
  const alternar = (codigo: string) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (n.has(codigo)) n.delete(codigo);
      else n.add(codigo);
      return n;
    });
  const { titulo, detalle } = resumen(datos.paises);

  return (
    <div className="@container flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Palabra clave para buscar parecidos (separa con comas; «-palabra» quita resultados)</span>
        <input
          key={datos.palabrasClave}
          type="text"
          defaultValue={datos.palabrasClave}
          disabled={!puede}
          maxLength={200}
          placeholder="Ej.: maca, maca negra -shampoo"
          onBlur={(e) => void guardarClave(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${campo} max-w-xl`}
        />
      </label>
      {datos.faltaMigracion && <p className="m-0 text-xs text-muted-foreground">Falta correr la migración 1037: se ve la competencia, pero todavía no se puede guardar.</p>}

      <p className="m-0 rounded-lg bg-primario-suave px-3 py-2 text-sm">
        <b>{titulo}</b> {detalle}
      </p>

      <div className="border-b border-border">
        <div aria-hidden="true" className={`${columnas} hidden border-t border-border px-1 py-1.5 text-xs text-muted-foreground @2xl:grid`}>
          <span>País</span>
          <span>Plataformas (lo que hay)</span>
          <span>Anuncian en Meta</span>
          <span>Decisión</span>
          <span>Pedido (u.)</span>
        </div>
        {datos.paises.map((p) => {
          const abierto = abiertos.has(p.codigo);
          const leido = p.propuesta !== "falta_leer";
          return (
            <div key={p.codigo} className="border-t border-border">
              <div className={`${columnas} px-1 py-2`}>
                <button type="button" aria-expanded={abierto} onClick={() => alternar(p.codigo)} className={`flex items-center gap-2 rounded-md text-left text-sm font-semibold hover:text-primario ${anilloFoco}`}>
                  <span aria-hidden="true" className="text-xs text-muted-foreground">{abierto ? "▾" : "▸"}</span>
                  <Bandera codigo={p.codigo} />
                  {p.nombre}
                </button>
                <span className="order-last col-span-2 flex flex-wrap gap-1 @2xl:order-none @2xl:col-span-1">
                  {p.plataformas.map((x) => {
                    const nombre = NOMBRE_PLATAFORMA[x.plataforma];
                    const caja = "rounded-md border px-1.5 py-0.5 text-xs";
                    if (x.plataforma === "droplatam")
                      return (
                        <span key={x.plataforma} title="Droplatam usa el mismo catálogo que Dropi México" className={`${caja} border-border text-muted-foreground`}>
                          {nombre}: en Dropi
                        </span>
                      );
                    if (!x.leido)
                      return (
                        <span key={x.plataforma} className={`${caja} border-dashed border-border-control text-muted-foreground`}>
                          {nombre}: sin lectura
                        </span>
                      );
                    const total = x.mismos + x.parecidos;
                    return (
                      <span
                        key={x.plataforma}
                        title={`Leído el ${formatearFecha(x.leido)}${viejo(x.leido) ? " (atrasado)" : ""}`}
                        className={`${caja} tabular-nums ${x.mismos ? "border-primario bg-primario text-white" : total ? "border-primario bg-primario-suave text-primario" : "border-border"}`}
                      >
                        {nombre}{" "}
                        {x.mismos ? `${x.mismos} igual${x.mismos === 1 ? "" : "es"}${x.parecidos ? ` · ${x.parecidos}` : ""}` : total}
                        {viejo(x.leido) && " · atrasado"}
                      </span>
                    );
                  })}
                </span>
                <span className="hidden text-sm text-muted-foreground @2xl:block">{textoAnuncian(p.anunciantes)}</span>
                <select
                  aria-label={`Decisión para ${p.nombre}`}
                  value={p.decision ?? ""}
                  disabled={!puede}
                  onChange={(e) => {
                    const decision = (e.target.value || null) as PaisEnVenta["decision"];
                    void guardar(p.codigo, { decision }, { decision });
                  }}
                  className={`rounded-full border px-2 py-0.5 text-center text-xs font-medium ${anilloFoco} ${
                    p.decision === "pedir" ? "border-primario bg-primario text-white" : p.decision === "no_pedir" ? "border-border-control bg-card" : "border-dashed border-primario bg-card text-primario"
                  }`}
                >
                  <option value="" className="bg-card text-foreground">Sin decidir</option>
                  <option value="pedir" className="bg-card text-foreground">Pedir</option>
                  <option value="no_pedir" className="bg-card text-foreground">No pedir</option>
                </select>
                <span className="hidden @2xl:block">
                  {(p.decision === "pedir" || p.cantidad !== null) && (
                    <input
                      key={p.cantidad ?? "vacio"}
                      type="text"
                      inputMode="numeric"
                      aria-label={`Unidades del primer pedido en ${p.nombre}`}
                      placeholder="u."
                      defaultValue={p.cantidad ?? ""}
                      disabled={!puede}
                      onBlur={(e) => {
                        const t = e.target.value.trim();
                        const cantidad = t ? Number(t) : null;
                        if (cantidad === p.cantidad) return;
                        void guardar(p.codigo, { cantidad }, { cantidad });
                      }}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      className={campo}
                    />
                  )}
                </span>
              </div>

              {abierto && (
                <div className="flex flex-col gap-2 bg-muted px-3 py-2">
                  {p.propios > 0 && <p className="m-0 text-xs text-muted-foreground">Nosotros ya tenemos {p.propios === 1 ? "1 publicación" : `${p.propios} publicaciones`} que coincide{p.propios === 1 ? "" : "n"} en este país.</p>}
                  {!leido && <p className="m-0 text-sm text-muted-foreground">Todavía no se ha leído ningún catálogo de este país.</p>}
                  {leido && !p.items.length && <p className="m-0 text-sm text-muted-foreground">Ningún producto igual ni parecido en los catálogos leídos.</p>}
                  {p.items.length > 0 && (
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {p.items.slice(0, 30).map((i) => (
                        <li key={`${i.plataforma}-${i.id}`} className="flex items-center gap-3">
                          <FotoAmpliable url={i.foto} nombre={i.nombre} tam="h-11 w-11" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{i.nombre}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {i.mismo ? "Mismo producto · " : ""}
                              {NOMBRE_PLATAFORMA[i.plataforma]} ·{" "}
                              {i.url ? (
                                <a
                                  href={i.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={i.alProducto ? "Abrir el producto en su plataforma" : "Abrir la página de este proveedor en su plataforma"}
                                  className="font-medium text-primario underline"
                                >
                                  {i.proveedor} ↗
                                </a>
                              ) : (
                                i.proveedor
                              )}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums">
                            {precioEn(i.precio, p.moneda)}
                            <span className="block text-xs text-muted-foreground">stock {i.stock ?? "—"} · vendido {i.vendido7} / {i.vendido30}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.items.length > 30 && <p className="m-0 text-xs text-muted-foreground">Se muestran 30 de {p.items.length}: afina la palabra clave.</p>}

                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      Quién lo anuncia (separado por comas){p.anunciantesFecha ? ` · visto el ${formatearFecha(p.anunciantesFecha)}` : ""} ·{" "}
                      <a href={enlaceAnuncios(p.codigo, datos.busqueda)} target="_blank" rel="noopener noreferrer" className="text-primario underline">
                        Ver en la biblioteca de anuncios
                      </a>
                    </span>
                    <input
                      key={p.anunciantes}
                      type="text"
                      defaultValue={p.anunciantes}
                      disabled={!puede}
                      maxLength={500}
                      onBlur={(e) => {
                        const anunciantes = e.target.value.trim();
                        if (anunciantes !== p.anunciantes) void guardar(p.codigo, { anunciantes }, { anunciantes, anunciantesFecha: anunciantes ? new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" }) : null });
                      }}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      className={campo}
                    />
                  </label>
                  <label className="flex flex-col gap-1 @2xl:hidden">
                    <span className="text-xs text-muted-foreground">Unidades del primer pedido</span>
                    <input
                      key={p.cantidad ?? "vacio"}
                      type="text"
                      inputMode="numeric"
                      defaultValue={p.cantidad ?? ""}
                      disabled={!puede}
                      onBlur={(e) => {
                        const t = e.target.value.trim();
                        const cantidad = t ? Number(t) : null;
                        if (cantidad !== p.cantidad) void guardar(p.codigo, { cantidad }, { cantidad });
                      }}
                      className={`${campo} max-w-32`}
                    />
                  </label>

                  {p.items.some((i) => i.plataforma === "dropi") && (
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        aria-expanded={comparando === p.codigo}
                        onClick={() => setComparando(comparando === p.codigo ? null : p.codigo)}
                        className={`self-start rounded-md px-1.5 py-0.5 text-xs text-primario hover:bg-card ${anilloFoco}`}
                      >
                        {comparando === p.codigo ? "Ocultar la comparación de Dropi" : "Comparar precios e historial en Dropi"}
                      </button>
                      {comparando === p.codigo && (
                        <div className="rounded-lg bg-card p-3">
                          <MonedaCompetencia moneda={p.moneda} pais={p.codigo}>
                            <BloqueCompetencia skuId={skuId} pais={p.codigo} />
                          </MonedaCompetencia>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
