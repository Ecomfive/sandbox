import { Seccion } from "@/components/ui/seccion-ficha";
import { ProductoIcon } from "@/lib/nav-icons";

/** «Especificaciones» en la ficha de una compra: las notas del producto que escribió el proveedor. Solo se ven: las cambia él en su portal. */
export function EspecificacionesCompra({ notas }: { notas: string | null }) {
  if (!notas) return null;
  return (
    <div className="px-5">
      <Seccion icono={ProductoIcon} titulo="Especificaciones del proveedor">
        <p className="m-0 text-[13px] whitespace-pre-line">{notas}</p>
      </Seccion>
    </div>
  );
}
