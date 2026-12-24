import { Bandera } from "@/components/paises/bandera";
import { PAISES_NAV } from "@/lib/nav-data";

export const nombreDePais = (codigo: string | null): string | null => (codigo ? (PAISES_NAV.find((p) => p.codigo === codigo)?.nombre ?? codigo) : null);

/** De dónde vino un producto de Selección: la bandera y el país, y debajo (o al lado) su proveedor. */
export function OrigenProducto({ pais, proveedor, enLinea = false }: { pais: string | null; proveedor: string | null; enLinea?: boolean }) {
  if (!pais && !proveedor) return <span className="text-muted-foreground">{enLinea ? "Agregado a mano" : "—"}</span>;
  return (
    <span className={enLinea ? "inline-flex flex-wrap items-center gap-x-1.5" : "flex max-w-[14rem] flex-col leading-tight"}>
      {pais && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Bandera codigo={pais} />
          {nombreDePais(pais)}
        </span>
      )}
      {proveedor && (
        <span className={enLinea ? "" : "truncate text-xs text-muted-foreground"} title={proveedor}>
          {enLinea ? `· Proveedor ${proveedor}` : proveedor}
        </span>
      )}
    </span>
  );
}
