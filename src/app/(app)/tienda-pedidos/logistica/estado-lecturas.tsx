import { formatearTiempoRelativo } from "@/lib/formato";

/** Pasado este tiempo sin una lectura de SISCORE, una tienda se marca como desactualizada: sus pedidos de interior dejan de moverse. */
const HORAS_VIEJA = 24;

/**
 * Cuándo se leyó Servientrega (SISCORE) por última vez en cada tienda (31 dic 2026, pedido de Jhokser: Oferfy llevaba 4 días sin leerse y nadie lo veía; los
 * «sin movimiento» eran guías ya entregadas en SISCORE). Una tienda con su última lectura de hace más de un día sale con un punto rojo. Solo las tiendas que
 * ya tuvieron alguna lectura. Un punto y no una caja de color.
 */
export function EstadoLecturasSiscore({ tiendas, lecturas }: { tiendas: { id: string; nombre: string }[]; lecturas: { tienda_id: string; fin: string }[] }) {
  const ultima = new Map<string, string>();
  for (const l of lecturas) if (l.fin && !ultima.has(l.tienda_id)) ultima.set(l.tienda_id, l.fin);
  const filas = tiendas
    .filter((t) => ultima.has(t.id))
    .map((t) => {
      const fin = ultima.get(t.id) as string;
      return { id: t.id, nombre: t.nombre, cuando: formatearTiempoRelativo(fin), vieja: Date.now() - Date.parse(fin) > HORAS_VIEJA * 3_600_000 };
    });
  if (!filas.length) return null;
  return (
    <ul aria-label="Última lectura de Servientrega por tienda" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <li className="font-medium">Servientrega leído:</li>
      {filas.map((f) => (
        <li key={f.id} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${f.vieja ? "bg-destructive" : "bg-success"}`} />
          <span className={f.vieja ? "font-semibold text-foreground" : undefined}>{f.nombre}</span>
          <span>{f.cuando}</span>
          {f.vieja && <span className="font-semibold text-destructive">desactualizado: actualiza con la cuenta de {f.nombre}</span>}
        </li>
      ))}
    </ul>
  );
}
