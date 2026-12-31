import { Seccion } from "@/components/ui/seccion-ficha";
import { ProductoIcon } from "@/lib/nav-icons";
import { textoContenido, textoEspecificaciones, textoMedidas, textoPeso, type Especificaciones } from "@/lib/proveedor/especificaciones";

/** «Especificaciones» en la ficha de una compra: lo que anotó el proveedor de una unidad con su empaque (30 dic 2026, pedido de Hernán). Solo se ve: las cambia él en su portal. */
export function EspecificacionesCompra({ e }: { e: Especificaciones | null }) {
  if (!e || !textoEspecificaciones(e)) return null;
  const filas = [
    ["Contenido neto", textoContenido(e)],
    ["Peso", textoPeso(e)],
    ["Largo × ancho × alto", textoMedidas(e)],
  ] as const;
  return (
    <div className="px-5">
      <Seccion icono={ProductoIcon} titulo="Especificaciones del proveedor">
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          {filas.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="contents">
              <dt className="text-muted-foreground">{etiqueta}</dt>
              <dd className="m-0 font-semibold tabular-nums">{valor ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </Seccion>
    </div>
  );
}
