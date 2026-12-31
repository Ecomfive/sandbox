"use client";

import { useState } from "react";
import { useIdioma } from "@/components/proveedor/idioma-contexto";
import { botonNormal, botonPrincipal, Foto } from "@/components/proveedor/piezas-proveedor";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import type { PedidoPortal } from "@/lib/proveedor/datos";
import { CLAVES_UNIDAD, faltaDeFicha, UNIDADES_CONTENIDO, validarEspecificaciones, type Especificaciones } from "@/lib/proveedor/especificaciones";
import { guardarFichaProducto } from "./actions";
import { useFotoReal } from "./usar-foto-real";

/** Lo que quedó guardado; `preview` es la foto recién subida, para verla sin recargar. */
export interface ResultadoFicha {
  especificaciones: Especificaciones;
  fotoRealRuta: string | null;
  preview: string | null;
}

const texto = (n: number | null) => (n === null ? "" : String(n));

/**
 * «Foto y especificaciones» (30 dic 2026, pedido de Hernán): la foto real del producto y, de una unidad con su empaque, el contenido neto, el peso y las medidas que pide Dropi. Con `paraEnviar`
 * se abrió desde «Marcar enviado»: hace falta todo y, al guardar, sigue con las cajas. Sin él se puede guardar a medias.
 */
export function PanelFicha({ p, fotoReal, paraEnviar, alCerrar, alTerminar }: { p: PedidoPortal; fotoReal: string | null; paraEnviar: boolean; alCerrar: () => void; alTerminar: (r: ResultadoFicha) => void }) {
  const { t, idioma, tr, error: errorEn } = useIdioma();
  const { mostrarToast } = useToast();
  const e = p.especificaciones;
  const [v, setV] = useState({
    contenidoCantidad: texto(e.contenidoCantidad),
    contenidoUnidad: (e.contenidoUnidad ?? "") as string,
    peso: texto(e.peso),
    largo: texto(e.largo),
    ancho: texto(e.ancho),
    alto: texto(e.alto),
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { foto, subiendo, elegirFoto } = useFotoReal(p.id, setError);
  const ocupado = subiendo || guardando;
  const poner = (campo: keyof typeof v, valor: string) => setV((x) => ({ ...x, [campo]: valor }));

  async function guardar() {
    setError(null);
    const leidas = validarEspecificaciones(v);
    if ("error" in leidas) return setError(errorEn(leidas.error));
    const falta = faltaDeFicha(foto?.ruta ?? p.fotoRealRuta, leidas);
    if (paraEnviar && falta.length) return setError(t.fichaFalta(falta.map((f) => t.fichaCampos[f])));
    setGuardando(true);
    const r = await guardarFichaProducto(p.id, { especificaciones: v, fotoRuta: foto?.ruta ?? null });
    setGuardando(false);
    if ("error" in r) return setError(errorEn(r.error));
    if (!paraEnviar) mostrarToast(t.fichaGuardada);
    alTerminar({ ...r, preview: foto?.preview ?? null });
  }

  const nombre = tr(p.producto);
  const medida = (campo: "peso" | "largo" | "ancho" | "alto", etiqueta: string) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={labelClass}>{etiqueta}</span>
      <input type="text" inputMode="decimal" value={v[campo]} onChange={(ev) => poner(campo, ev.target.value)} className={fieldClass} />
    </label>
  );
  return (
    <Ventana abierto alCerrar={() => !ocupado && alCerrar()} lado="derecha" ancho="md" titulo={<span className="text-base font-semibold">{nombre}</span>}>
      <div className="flex flex-col gap-4 p-4" lang={idioma === "zh" ? "zh-CN" : "es"}>
        {paraEnviar && <p className="m-0 rounded-md bg-muted px-3 py-2 text-[13px]">{t.fichaAntesDeEnviar}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Foto url={p.fotoReferencia} nombre={nombre} grande />
          <Foto url={foto?.preview ?? fotoReal} nombre={nombre} real grande />
        </div>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t.fotoProductoReal}</span>
          <input type="file" accept="image/*" disabled={ocupado} onChange={(ev) => void elegirFoto(ev.target.files?.[0])} className="text-[13px]" />
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {subiendo ? t.subiendoFoto : foto ? t.fotoLista : p.fotoRealRuta ? t.yaSubiste : t.pistaFoto}
          </span>
        </label>
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-semibold">{t.colEspecificaciones}</legend>
          <span className="text-xs text-muted-foreground">{t.fichaPista}</span>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>{t.contenidoNeto}</span>
              <input type="text" inputMode="decimal" data-enfocar placeholder={t.ejemploContenido} value={v.contenidoCantidad} onChange={(ev) => poner("contenidoCantidad", ev.target.value)} className={fieldClass} />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={labelClass}>{t.unidadContenido}</span>
              <select value={v.contenidoUnidad} onChange={(ev) => poner("contenidoUnidad", ev.target.value)} className={fieldClass}>
                <option value="">—</option>
                {CLAVES_UNIDAD.map((u) => (
                  <option key={u} value={u}>
                    {idioma === "zh" ? UNIDADES_CONTENIDO[u].zh : UNIDADES_CONTENIDO[u].es[1]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {medida("peso", t.pesoG)}
            {medida("largo", t.largoCm)}
            {medida("ancho", t.anchoCm)}
            {medida("alto", t.altoCm)}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={botonNormal} disabled={ocupado} onClick={alCerrar}>
            {t.cancelar}
          </button>
          <button type="button" className={botonPrincipal} disabled={ocupado} onClick={() => void guardar()}>
            {guardando ? t.guardando : paraEnviar ? t.guardarYSeguir : t.guardarFicha}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
