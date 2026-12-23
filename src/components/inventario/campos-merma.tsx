"use client";

import { fieldClassSm, labelClassSm } from "@/components/ui/field";
import { tiendasDeDiferencia, esSinRetiro, etiquetaLargaOrigen, origenesDe } from "@/lib/wms/diferencias";
import { useListasEspacio } from "@/components/espacio-contexto";

/** Origen y tienda que asume: lo que Finanzas necesita de una baja, de unas retenidas perdidas o de las dañadas de antes. */
export function CamposMerma({ origen, tienda, alCambiar }: { origen: string; tienda: string; alCambiar: (d: { origen: string; tienda: string }) => void }) {
  const { principal } = useListasEspacio();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Origen</span>
        <select value={origen} onChange={(e) => alCambiar({ origen: e.target.value, tienda })} required className={fieldClassSm}>
          <option value="">Elige el origen</option>
          {origenesDe("PA").filter((o) => !esSinRetiro(o.id)).map((o) => (
            <option key={o.id} value={o.id}>
              {etiquetaLargaOrigen(o.id)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClassSm}>Tienda que la asume</span>
        <select value={tienda} onChange={(e) => alCambiar({ origen, tienda: e.target.value })} required className={fieldClassSm}>
          <option value="">Elige la tienda</option>
          {tiendasDeDiferencia(principal, true).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
