"use client";

import { useState } from "react";
import { useIdioma } from "@/components/proveedor/idioma-contexto";
import { botonNormal, botonPrincipal, Foto } from "@/components/proveedor/piezas-proveedor";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import type { PedidoPortal } from "@/lib/proveedor/datos";
import { MAX_NOTAS_PRODUCTO } from "@/lib/proveedor/especificaciones";
import { guardarFichaProducto } from "./actions";
import { useFotoReal } from "./usar-foto-real";

/** Lo que quedó guardado; `preview` es la foto recién subida, para verla sin recargar. */
export interface ResultadoFicha {
  notasProducto: string | null;
  fotoRealRuta: string | null;
  preview: string | null;
}

/** «Notas del producto»: un solo campo libre (31 dic 2026, pedido de Hernán: el proveedor no tiene tiempo de llenar peso y medidas). */
export function CampoNotas({ valor, alCambiar, obligatorio = false }: { valor: string; alCambiar: (v: string) => void; obligatorio?: boolean }) {
  const { t } = useIdioma();
  return (
    <label className="flex flex-col gap-1">
      <span className={labelClass}>
        {t.notasProducto}
        {obligatorio && <span aria-hidden="true"> *</span>}
      </span>
      <textarea value={valor} maxLength={MAX_NOTAS_PRODUCTO} rows={3} required={obligatorio} onChange={(e) => alCambiar(e.target.value)} placeholder={t.ejemploNotas} className={fieldClass} />
    </label>
  );
}

/** La foto real y las notas de un pedido ya cotizado, en producción o enviado: se completan o se corrigen cuando quiera, sin nada obligatorio. */
export function PanelFicha({ p, fotoReal, alCerrar, alTerminar }: { p: PedidoPortal; fotoReal: string | null; alCerrar: () => void; alTerminar: (r: ResultadoFicha) => void }) {
  const { t, idioma, tr, error: errorEn } = useIdioma();
  const { mostrarToast } = useToast();
  const [notas, setNotas] = useState(p.notasProducto ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { foto, subiendo, elegirFoto } = useFotoReal(p.id, setError);
  const ocupado = subiendo || guardando;

  async function guardar() {
    setError(null);
    setGuardando(true);
    const r = await guardarFichaProducto(p.id, { notas, fotoRuta: foto?.ruta ?? null });
    setGuardando(false);
    if ("error" in r) return setError(errorEn(r.error));
    mostrarToast(t.fichaGuardada);
    alTerminar({ ...r, preview: foto?.preview ?? null });
  }

  const nombre = tr(p.producto);
  return (
    <Ventana abierto alCerrar={() => !ocupado && alCerrar()} lado="derecha" ancho="md" titulo={<span className="text-base font-semibold">{nombre}</span>}>
      <div className="flex flex-col gap-4 p-4" lang={idioma === "zh" ? "zh-CN" : "es"}>
        <div className="grid grid-cols-2 gap-2">
          <Foto url={p.fotoReferencia} nombre={nombre} grande />
          <Foto url={foto?.preview ?? fotoReal} nombre={nombre} real grande />
        </div>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t.fotoProductoReal}</span>
          <input type="file" accept="image/*" disabled={ocupado} onChange={(ev) => void elegirFoto(ev.target.files?.[0])} className="text-[13px]" />
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {subiendo ? t.subiendoFoto : foto ? t.fotoLista : fotoReal ? t.yaSubiste : t.pistaFoto}
          </span>
        </label>
        <CampoNotas valor={notas} alCambiar={setNotas} />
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
            {guardando ? t.guardando : t.guardarFicha}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
