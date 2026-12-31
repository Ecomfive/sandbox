"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Campo } from "@/components/ui/campo-ficha";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { HistorialGenerico } from "@/components/ui/historial-generico";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { formatearFecha } from "@/lib/formato";
import { montoDePais } from "@/lib/moneda/simbolo";
import { AnalisisCompetenciaIcon, ComprasIcon, CopiarIcon, EtiquetaIcon, FotosIcon, MargenIcon, RayoIcon } from "@/lib/nav-icons";
import { plataformaDe } from "@/lib/plataformas";
import { avisosNombreProducto, formatearNombreProducto } from "@/lib/producto/nombre-producto";
import { contenidoParaNombre, textoContenido, textoEspecificaciones } from "@/lib/proveedor/especificaciones";
import { leerMonto, precioParaMargen } from "@/lib/publicaciones/calculadora";
import { MAX_NOMBRE_CREAR, MIN_DESCRIPCION_CREAR } from "@/lib/publicaciones/crear-dropi";
import { descripcionAHtml, medirDescripcion } from "@/lib/publicaciones/descripcion-dropi";
import { ETIQUETA_FALTA, margenBajo, redondearPrecio, resultadoDe, textoParaPublicar } from "@/lib/publicaciones/prepublicacion";
import type { DatosPagina, FilaPrepublicacion } from "@/lib/publicaciones/prepublicacion-datos";
import { etiquetaEtapa, numeroOC } from "../compras/def-compras";
import { decidirCompetidor, guardarDatos, guardarPrecio, obtenerHistorialPrepublicacion, publicarEnDropi, sugerirDescripcion, type RefPrepublicacion } from "./actions";
import { ETIQUETA_ESTADO, valorEstado, type FilaConMargen } from "./def-prepublicacion";
import { FotosPrepublicacion } from "./fotos-prepublicacion";
import { porciento, type ContextoPagina } from "./lista-prepublicacion";

export const claseSecundario = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
export const clasePrimario = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-primario px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`;
const entero = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 0 });

/** Corre una acción con su aviso y, si salió bien, vuelve a leer la página. */
function useAccion() {
  const [pendiente, empezar] = useTransition();
  const { mostrarToast } = useToast();
  const router = useRouter();
  const correr = (accion: () => Promise<{ error?: string }>, listo: string) =>
    empezar(async () => {
      try {
        const r = await accion();
        if (r.error) return mostrarToast(r.error, "destructive");
        mostrarToast(listo);
        router.refresh();
      } catch {
        mostrarToast("No se pudo guardar. Revisa la conexión e inténtalo de nuevo.", "destructive");
      }
    });
  return { pendiente, correr };
}

/** El precio de venta y el sugerido, con la utilidad y el margen al momento. */
function Precio({ f, datos, ctx, refPre, alCambio }: { f: FilaConMargen; datos: DatosPagina; ctx: ContextoPagina; refPre: RefPrepublicacion; alCambio: () => void }) {
  const plata = (n: number) => montoDePais(n, ctx.pais.codigo);
  const inicial = f.precio ?? f.sugerencia?.precio ?? null;
  const [precio, setPrecio] = useState(inicial === null ? "" : String(inicial));
  const [sugerido, setSugerido] = useState(String(f.precioSugerido ?? inicial ?? ""));
  // Mientras nadie escriba el sugerido, sigue al precio de venta.
  const [propio, setPropio] = useState(f.precioSugerido !== null && f.precioSugerido !== f.precio);
  const [confirmar, setConfirmar] = useState(false);
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const valor = leerMonto(precio);
  const valorSugerido = leerMonto(sugerido);
  const r = resultadoDe(valor, f.costo, datos.fulfillment.cuenta);
  const bajo = margenBajo(r?.margen, datos.margenMinimo);
  const minimo = f.costo === null ? null : precioParaMargen(f.costo, datos.fulfillment.cuenta, datos.margenMinimo);
  const competidor = f.masBarato?.equivalente ?? null;
  const cambiado = valor !== f.precio || valorSugerido !== f.precioSugerido;
  const enviado = !!f.envio && f.envio.estado !== "borrador";
  const fijo = !ctx.puedeEscribir || f.estado === "publicado" || enviado;

  function poner(texto: string) {
    setPrecio(texto);
    if (!propio) setSugerido(texto);
    setConfirmar(false);
  }
  function guardar(aprobar: boolean) {
    if (valor === null || valorSugerido === null) return mostrarToast("Escribe el precio de venta y el precio sugerido.", "destructive");
    empezar(async () => {
      try {
        const x = await guardarPrecio(refPre, { precio: valor, precioSugerido: valorSugerido, aprobar, aceptarMargenBajo: aprobar && confirmar });
        if (x.margenBajo) return setConfirmar(true);
        if (x.error) return mostrarToast(x.error, "destructive");
        setConfirmar(false);
        mostrarToast(x.aprobado ? "Precio aprobado" : "Precio guardado, falta aprobarlo");
        alCambio();
        router.refresh();
      } catch {
        mostrarToast("No se pudo guardar el precio. Inténtalo de nuevo.", "destructive");
      }
    });
  }

  const atajos = [
    { texto: "Sugerido por la regla", valor: f.sugerencia?.precio ?? null },
    { texto: "Igualar a la competencia", valor: competidor },
    { texto: `Mínimo del ${porciento(datos.margenMinimo)}`, valor: minimo === null ? null : redondearPrecio(minimo, datos.moneda) },
  ].filter((a): a is { texto: string; valor: number } => a.valor !== null);

  return (
    <Seccion icono={MargenIcon} titulo="Precio y margen">
      <dl className="m-0 grid grid-cols-3 gap-3 rounded-lg bg-muted/60 px-3 py-2.5 text-sm">
        <Dato nombre="Costo real" valor={f.costoRealUsd === null ? "Sin costo" : `US$${f.costoRealUsd.toFixed(2)}`} />
        <Dato nombre="Costo + 20 %" valor={f.costo === null ? "—" : plata(f.costo)} />
        <Dato nombre="Fulfillment" valor={datos.fulfillment.paga === "dropshipper" ? "No se descuenta" : datos.fulfillment.monto === null ? "Falta en Configuración" : plata(datos.fulfillment.monto)} />
      </dl>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Precio de venta" id="pp-precio" obligatorio>
          <input id="pp-precio" inputMode="decimal" autoComplete="off" disabled={fijo} value={precio} onChange={(e) => poner(e.target.value)} className={`${fieldClass} w-full text-lg font-semibold tabular-nums`} />
        </Campo>
        <Campo etiqueta="Precio sugerido" id="pp-sugerido" obligatorio>
          <input
            id="pp-sugerido"
            inputMode="decimal"
            autoComplete="off"
            disabled={fijo}
            value={sugerido}
            onChange={(e) => {
              setSugerido(e.target.value);
              setPropio(true);
            }}
            className={`${fieldClass} w-full text-lg font-semibold tabular-nums`}
          />
        </Campo>
      </div>
      {!fijo && (
        <div className="flex flex-wrap gap-1.5">
          {atajos.map((a) => (
            <button key={a.texto} type="button" onClick={() => poner(String(a.valor))} className={`min-h-8 rounded-full border border-border bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
              {a.texto} · <span className="tabular-nums">{plata(a.valor)}</span>
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite" className={`flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg border px-3 py-2.5 ${bajo ? "border-destructive/50 bg-destructive-soft" : "border-border bg-primario-suave"}`}>
        <span className="text-sm">
          Utilidad <strong className="text-lg tabular-nums">{r ? plata(r.utilidad) : "—"}</strong>
        </span>
        <span className="text-sm">
          Margen <strong className={`text-lg tabular-nums ${bajo ? "text-destructive" : "text-primario"}`}>{r ? porciento(r.margen) : "—"}</strong>
        </span>
        {bajo && <span className="w-full text-sm font-medium text-destructive">Por debajo del mínimo de {porciento(datos.margenMinimo)}.</span>}
        {!bajo && valor !== null && competidor !== null && (
          <span className="w-full text-xs text-muted-foreground">{valor === competidor ? "Igual a la competencia más baja." : `${plata(Math.abs(valor - competidor))} ${valor > competidor ? "más caro" : "más barato"} que la competencia más baja.`}</span>
        )}
      </div>
      {f.sugerencia?.motivo === "competencia_baja" && <p className="m-0 text-xs text-warning">La competencia vende tan bajo que igualarla deja menos del mínimo: se sugiere el precio más bajo que lo cumple.</p>}
      {f.sugerencia?.motivo === "sin_competencia" && <p className="m-0 text-xs text-muted-foreground">Sin competencia leída: la regla sugiere un margen del 60 % (entre 50 y 70 % o más).</p>}
      {f.aprobado && (
        <p className="m-0 text-xs text-muted-foreground">
          Aprobado por {f.aprobado.por}, {formatearFecha(f.aprobado.en)}.
          {f.aprobado.costo !== null && f.costo !== null && f.aprobado.costo !== f.costo && <strong className="font-semibold text-warning"> El costo era {plata(f.aprobado.costo)} y ahora es {plata(f.costo)}.</strong>}
        </p>
      )}
      {!fijo && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pendiente || f.costo === null} onClick={() => guardar(true)} className={clasePrimario}>
            {pendiente ? "Guardando..." : confirmar ? `Aprobar con ${r ? porciento(r.margen) : ""} de margen` : f.aprobado && !cambiado ? "Volver a aprobar" : "Aprobar precio"}
          </button>
          <button type="button" disabled={pendiente || !cambiado} onClick={() => guardar(false)} className={claseSecundario}>
            Guardar sin aprobar
          </button>
        </div>
      )}
      {enviado && <p className="m-0 text-xs text-muted-foreground">Ya se envió a Dropi: el precio se cambia en Gestión de IDs.</p>}
    </Seccion>
  );
}

function Dato({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{nombre}</dt>
      <dd className="m-0 font-semibold tabular-nums">{valor}</dd>
    </div>
  );
}

function Competencia({ f, datos, ctx, refPre }: { f: FilaPrepublicacion; datos: DatosPagina; ctx: ContextoPagina; refPre: RefPrepublicacion }) {
  const { pendiente, correr } = useAccion();
  const plata = (n: number) => montoDePais(n, ctx.pais.codigo);
  const nombre = plataformaDe(ctx.plataforma).nombre;
  return (
    <Seccion icono={AnalisisCompetenciaIcon} titulo={`Competencia en ${nombre}`}>
      {f.competidores.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">Nadie vende este producto en lo que se ha leído de {nombre}.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border p-0">
          {f.competidores.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- foto de la plataforma */}
              {c.foto ? <img src={c.foto} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" /> : <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-md border border-dashed border-border-control" />}
              <span className="min-w-0 flex-1 basis-40">
                <span className="line-clamp-2 text-sm">
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noreferrer" className={`rounded underline-offset-4 hover:underline ${anilloFoco}`}>
                      {c.nombre}
                    </a>
                  ) : (
                    c.nombre
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {c.proveedor}
                  {f.masBarato?.id === c.id && <span className="font-semibold text-primario"> · El más bajo con stock</span>}
                </span>
              </span>
              <span className="text-right text-sm tabular-nums">
                <span className="block font-semibold">{c.precio === null ? "Sin precio" : plata(c.precio)}</span>
                <span className="block text-xs text-muted-foreground">{c.stock === null ? "Stock sin leer" : c.stock > 0 ? `${entero(c.stock)} u.` : "Sin stock"}</span>
                {c.nota && c.equivalente !== null && c.equivalente !== c.precio && <span className="block text-xs text-muted-foreground">Equivale a {plata(c.equivalente)}</span>}
              </span>
              {ctx.puedeEscribir && (
                <span className="flex w-full items-center justify-end gap-1.5 text-xs">
                  {!c.mismo && <span className="mr-auto text-warning">Solo se parece: no cuenta para el precio</span>}
                  {!c.mismo && (
                    <button type="button" disabled={pendiente} onClick={() => correr(() => decidirCompetidor(refPre, c.id, "mismo"), "Cuenta como el mismo producto")} className={`min-h-8 rounded-md border border-border-control px-2.5 font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                      Es el mismo
                    </button>
                  )}
                  <button type="button" disabled={pendiente} onClick={() => correr(() => decidirCompetidor(refPre, c.id, "distinto"), "Ya no cuenta como competencia")} className={`min-h-8 rounded-md px-2.5 font-medium text-muted-foreground hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                    No es el mismo
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 text-xs text-muted-foreground">{datos.competenciaLeida ? `Leída el ${formatearFecha(datos.competenciaLeida)}.` : `Todavía no se ha leído el catálogo de ${nombre}.`}</p>
    </Seccion>
  );
}

const aTexto = (n: number | null) => (n === null ? "" : String(n));

function Datos({ f, datos, ctx, refPre, alCambio }: { f: FilaPrepublicacion; datos: DatosPagina; ctx: ContextoPagina; refPre: RefPrepublicacion; alCambio: () => void }) {
  const [nombre, setNombre] = useState(f.datos.nombre);
  const [descripcion, setDescripcion] = useState(f.datos.descripcion);
  const [categorias, setCategorias] = useState(f.datos.categorias);
  const [otra, setOtra] = useState("");
  const [m, setM] = useState({ peso: aTexto(f.datos.peso), largo: aTexto(f.datos.largo), ancho: aTexto(f.datos.ancho), alto: aTexto(f.datos.alto) });
  const [bodegaId, setBodegaId] = useState(f.bodegaId ?? datos.opciones.bodegas[0]?.id ?? null);
  const [sugiriendo, setSugiriendo] = useState(false);
  const { pendiente, correr } = useAccion();
  const { mostrarToast } = useToast();
  const comoDropi = ctx.plataforma === "dropi" || ctx.plataforma === "droplatam";
  const conRegla = formatearNombreProducto(nombre);
  const avisos = avisosNombreProducto(conRegla);
  const largo = conRegla.length;
  const medida = medirDescripcion(descripcionAHtml(descripcion));
  const fijo = !ctx.puedeEscribir || f.estado === "publicado" || (!!f.envio && f.envio.estado !== "borrador");
  // Lo que mandó el proveedor desde su portal: ya viene puesto si aquí no se había guardado otra cosa.
  const e = f.proveedor?.especificaciones ?? null;
  const delProveedor = textoEspecificaciones(e);
  const otras = !!e && (["peso", "largo", "ancho", "alto"] as const).some((k) => e[k] !== null && e[k] !== leerMonto(m[k]));
  const contenido = e && contenidoParaNombre(e);
  const sinPresentacion = !!contenido && !/\d\s*(cap|sg|gr|kg|ml|tabletas|gomitas|sobres|parches|piezas)\b/i.test(conRegla);
  const agregar = () => {
    const c = otra.trim().slice(0, 60);
    if (c && !categorias.includes(c)) setCategorias([...categorias, c].slice(0, 5));
    setOtra("");
  };

  async function sugerir() {
    setSugiriendo(true);
    try {
      const r = await sugerirDescripcion(refPre, { nombre: conRegla, categorias, foto: f.fotos[0] ?? null });
      if (r.descripcion) setDescripcion(r.descripcion);
      else mostrarToast(r.error ?? "No se pudo sugerir la descripción.", "destructive");
    } catch {
      mostrarToast("No se pudo sugerir la descripción. Inténtalo de nuevo.", "destructive");
    } finally {
      setSugiriendo(false);
    }
  }
  function guardar() {
    correr(async () => {
      const r = await guardarDatos(refPre, { nombre, descripcion, categorias, peso: leerMonto(m.peso), largo: leerMonto(m.largo), ancho: leerMonto(m.ancho), alto: leerMonto(m.alto), bodegaId });
      if (r.nombre) {
        setNombre(r.nombre);
        alCambio();
      }
      return r;
    }, "Datos guardados");
  }

  return (
    <Seccion icono={EtiquetaIcon} titulo="Nombre y datos">
      <fieldset disabled={fijo} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        {e && delProveedor && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
            <span>
              <span className="text-muted-foreground">Del proveedor ({numeroOC(f.proveedor!.numero)}):</span> <span className="font-medium tabular-nums">{delProveedor}</span>
            </span>
            {!fijo && (sinPresentacion || otras) && (
              <span className="flex flex-wrap gap-2">
                {sinPresentacion && (
                  <button type="button" onClick={() => setNombre(formatearNombreProducto(`${nombre} ${contenido}`))} className={claseSecundario}>
                    Poner «{contenido}» en el nombre
                  </button>
                )}
                {otras && (
                  <button
                    type="button"
                    onClick={() => setM({ peso: aTexto(e.peso ?? leerMonto(m.peso)), largo: aTexto(e.largo ?? leerMonto(m.largo)), ancho: aTexto(e.ancho ?? leerMonto(m.ancho)), alto: aTexto(e.alto ?? leerMonto(m.alto)) })}
                    className={claseSecundario}
                  >
                    Usar su peso y medidas
                  </button>
                )}
              </span>
            )}
          </div>
        )}
        <Campo etiqueta="Nombre público" id="pp-nombre" obligatorio>
          <input id="pp-nombre" value={nombre} maxLength={300} autoComplete="off" onChange={(e) => setNombre(e.target.value)} onBlur={() => conRegla && setNombre(conRegla)} className={`${fieldClass} w-full`} />
        </Campo>
        <div className="flex flex-col gap-0.5 text-xs">
          <p className={`m-0 tabular-nums ${comoDropi && largo > MAX_NOMBRE_CREAR ? "font-medium text-warning" : "text-muted-foreground"}`}>
            {comoDropi ? `${largo}/${MAX_NOMBRE_CREAR} caracteres${largo > MAX_NOMBRE_CREAR ? `: acórtalo, ${plataformaDe(ctx.plataforma).nombre} no admite más` : ""}` : `${largo} caracteres`}. Regla: Nombre + Marca + Presentación, sin tildes.
          </p>
          {nombre !== conRegla && conRegla && <p className="m-0 text-muted-foreground">Quedará así: {conRegla}</p>}
          {avisos.map((a) => (
            <p key={a} className="m-0 text-warning">
              {a}
            </p>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ["peso", "Peso (g)"],
              ["largo", "Largo (cm)"],
              ["ancho", "Ancho (cm)"],
              ["alto", "Alto (cm)"],
            ] as const
          ).map(([k, etiqueta]) => (
            <Campo key={k} etiqueta={etiqueta} id={`pp-${k}`} obligatorio>
              <input id={`pp-${k}`} inputMode="decimal" autoComplete="off" value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} className={`${fieldClass} w-full tabular-nums`} />
            </Campo>
          ))}
        </div>
        <Campo etiqueta="Categoría" id="pp-categoria" obligatorio>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...datos.opciones.categorias, ...categorias])].map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={categorias.includes(c)}
                onClick={() => setCategorias(categorias.includes(c) ? categorias.filter((x) => x !== c) : [...categorias, c].slice(0, 5))}
                className={`min-h-8 rounded-full border px-3 text-xs font-medium ${anilloFoco} ${categorias.includes(c) ? "border-primario bg-primario text-white" : "border-border bg-card hover:bg-muted"}`}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              id="pp-categoria"
              value={otra}
              maxLength={60}
              placeholder="Otra categoría. Ej: Mascotas"
              onChange={(e) => setOtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                agregar();
              }}
              className={`${fieldClass} min-w-0 flex-1`}
            />
            <button type="button" disabled={!otra.trim()} onClick={agregar} className={claseSecundario}>
              Agregar
            </button>
          </div>
        </Campo>
        <Campo etiqueta="Descripción" id="pp-descripcion" obligatorio>
          <textarea id="pp-descripcion" rows={6} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Qué es, para qué sirve, cómo se usa y qué trae. Empieza con «- » cada punto de una lista." className={`${fieldClass} w-full resize-y`} />
        </Campo>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={`m-0 text-xs tabular-nums ${comoDropi && !medida.cumple ? "text-warning" : "text-muted-foreground"}`}>
            {entero(medida.largo)} caracteres{comoDropi ? ` · mínimo ${MIN_DESCRIPCION_CREAR}` : ""}
          </p>
          <button type="button" disabled={sugiriendo} onClick={sugerir} className={claseSecundario}>
            {sugiriendo ? "Escribiendo..." : "Sugerir con IA"}
          </button>
        </div>
        {ctx.plataforma === "dropi" && datos.opciones.bodegas.length > 1 && (
          <Campo etiqueta="Bodega de Dropi" id="pp-bodega">
            <select id="pp-bodega" value={bodegaId ?? ""} onChange={(e) => setBodegaId(Number(e.target.value))} className={`${fieldClass} w-full`}>
              {datos.opciones.bodegas.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nombre}
                </option>
              ))}
            </select>
          </Campo>
        )}
        {!fijo && (
          <button type="button" disabled={pendiente} onClick={guardar} className={`${clasePrimario} self-start`}>
            {pendiente ? "Guardando..." : "Guardar nombre y datos"}
          </button>
        )}
      </fieldset>
    </Seccion>
  );
}

function Compras({ f }: { f: FilaPrepublicacion }) {
  const puedeCompras = usePuedeAbrir("compras");
  return (
    <Seccion icono={ComprasIcon} titulo="De dónde viene">
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
        {f.compras.map((c) => (
          <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span>
              {puedeCompras ? (
                <Link href={`/compras/lista?abrir=${c.id}`} className={`rounded font-medium underline underline-offset-4 ${anilloFoco}`}>
                  {numeroOC(c.numero)}
                </Link>
              ) : (
                <span className="font-medium">{numeroOC(c.numero)}</span>
              )}{" "}
              <span className="text-muted-foreground">
                {etiquetaEtapa(c.etapa)}
                {c.destinos.length > 0 && ` · ${c.destinos.join(", ")}`}
              </span>
            </span>
            <span className="text-muted-foreground tabular-nums">
              {entero(c.unidades)} u.{c.costoUsd !== null && ` · US$${c.costoUsd.toFixed(2)} c/u`}
              {c.llegada && ` · ${c.lugar === "en_camino" ? "llega" : "llegó"} ${formatearFecha(c.llegada)}`}
            </span>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}

function Publicar({ f, ctx, refPre, alCambio }: { f: FilaPrepublicacion; ctx: ContextoPagina; refPre: RefPrepublicacion; alCambio: () => void }) {
  const { pendiente, correr } = useAccion();
  const { mostrarToast } = useToast();
  const nombre = plataformaDe(ctx.plataforma).nombre;
  const gestion = (texto: string) =>
    ctx.rutaGestion ? (
      <Link href={ctx.rutaGestion} className={`rounded font-medium underline underline-offset-4 ${anilloFoco}`}>
        {texto}
      </Link>
    ) : (
      texto
    );

  async function copiar() {
    const plata = (n: number | null) => (n === null ? "—" : montoDePais(n, ctx.pais.codigo));
    try {
      await navigator.clipboard.writeText(textoParaPublicar({ ...f.datos, sku: f.codigo, presentacion: f.proveedor && textoContenido(f.proveedor.especificaciones), precio: plata(f.precio), precioSugerido: plata(f.precioSugerido), fotos: f.fotos }));
      mostrarToast("Datos copiados");
    } catch {
      mostrarToast("No se pudo copiar.", "destructive");
    }
  }

  return (
    <Seccion icono={RayoIcon} titulo={`Publicar en ${nombre}`}>
      {f.anteriores.length > 0 && !f.publicadoId && (
        <p className="m-0 rounded-lg bg-muted px-3 py-2 text-sm">
          Ya tuvo publicación aquí y hoy no está activa: ID {f.anteriores.slice(0, 5).join(", ")}. Puedes reactivarla en {gestion("Gestión de IDs")} en vez de crear otra.
        </p>
      )}
      {f.publicadoId ? (
        <p className="m-0 text-sm">
          Publicado con el ID <strong>{f.publicadoId}</strong>. Ya está en {gestion("Gestión de IDs")}.
        </p>
      ) : f.envio && f.envio.estado !== "borrador" ? (
        <p className={`m-0 text-sm ${f.envio.estado === "error" ? "text-destructive" : ""}`}>
          {f.envio.estado === "error" ? `Dropi no la aceptó: ${f.envio.error ?? "sin detalle"}. Corrígela en ` : "Espera «Aplicar en Dropi»: abre Dropi y pulsa el favorito. Con su ID pasa sola a "}
          {gestion("Gestión de IDs")}.
        </p>
      ) : (
        <>
          <p className="m-0 text-sm">
            {f.falta.length ? (
              <>
                Falta: {f.falta.map((x) => (x === "fotos" ? `fotos (${f.fotos.length}/3)` : x === "datos" ? f.faltanDatos.join(", ").toLowerCase() : ETIQUETA_FALTA[x])).join(" · ")}.
              </>
            ) : (
              "Todo listo."
            )}
          </p>
          {ctx.plataforma === "dropi" ? (
            ctx.puedePublicar ? (
              <button
                type="button"
                disabled={pendiente || f.falta.length > 0}
                onClick={() => correr(() => publicarEnDropi(refPre).then((r) => (r.error ? r : (alCambio(), r))), "Quedó pendiente: pulsa «Aplicar en Dropi» con Dropi abierto")}
                className={`${clasePrimario} self-start`}
              >
                {pendiente ? "Enviando..." : "Publicar en Dropi"}
              </button>
            ) : (
              <p className="m-0 text-xs text-muted-foreground">La publica quien puede modificar Gestión de IDs Dropi.</p>
            )
          ) : (
            <>
              <button type="button" onClick={copiar} className={`${claseSecundario} self-start`}>
                <CopiarIcon aria-hidden="true" className="h-4 w-4" />
                Copiar datos para {nombre}
              </button>
              <p className="m-0 text-xs text-muted-foreground">
                El sistema todavía no crea productos en {nombre}: publícalo allá con estos datos. Al leer la plataforma y vincular su ID en {gestion("Gestión de IDs")}, sale solo de aquí.
              </p>
            </>
          )}
        </>
      )}
    </Seccion>
  );
}

/** La ficha de un producto en Prepublicación: precio y competencia primero, después el nombre, las fotos, los datos y publicar. */
export function FichaPrepublicacion({ f, datos, ctx, alCerrar }: { f: FilaConMargen; datos: DatosPagina; ctx: ContextoPagina; alCerrar: () => void }) {
  const [version, setVersion] = useState(0);
  const alCambio = () => setVersion((v) => v + 1);
  const refPre: RefPrepublicacion = { pais: ctx.pais.codigo, plataforma: ctx.plataforma, skuId: f.id };
  const fijo = !ctx.puedeEscribir || f.estado === "publicado" || (!!f.envio && f.envio.estado !== "borrador");
  return (
    <Ventana abierto alCerrar={alCerrar} titulo={f.datos.nombre} lado="derecha" ancho="lg">
      <div className="flex flex-col gap-1 border-b border-border px-5 py-3 text-xs text-muted-foreground">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="font-mono font-semibold text-foreground">{f.codigo}</span>
          <CodigosProducto numero={f.numero} barras={f.barras} />
        </span>
        <span>
          <span className="font-semibold text-primario">{ETIQUETA_ESTADO[valorEstado(f)]}</span> · {plataformaDe(ctx.plataforma).nombre} {ctx.pais.nombre}
          {f.producto !== f.datos.nombre && ` · En Compras: ${f.producto}`}
        </span>
      </div>
      <div className="flex flex-col divide-y divide-border p-5">
        <Precio f={f} datos={datos} ctx={ctx} refPre={refPre} alCambio={alCambio} />
        <Competencia f={f} datos={datos} ctx={ctx} refPre={refPre} />
        <Seccion icono={FotosIcon} titulo="Fotos">
          <FotosPrepublicacion f={f} fijo={fijo} refPre={refPre} alCambio={alCambio} />
        </Seccion>
        <Datos f={f} datos={datos} ctx={ctx} refPre={refPre} alCambio={alCambio} />
        <Publicar f={f} ctx={ctx} refPre={refPre} alCambio={alCambio} />
        <Compras f={f} />
      </div>
      <HistorialGenerico id={f.id} codigoPais={ctx.pais.codigo} version={version} obtener={() => obtenerHistorialPrepublicacion(refPre)} />
    </Ventana>
  );
}
