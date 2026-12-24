import Link from "next/link";

/** «En Selección · TW-0001»: abre Selección de productos, el mismo panel para todos los países (24 dic 2026). */
export function EnlaceSeleccion({ codigo }: { codigo: string }) {
  return (
    <Link href="/seleccion-productos" className="et canal" title="Abrir Selección de productos">
      En Selección · {codigo} →
    </Link>
  );
}
