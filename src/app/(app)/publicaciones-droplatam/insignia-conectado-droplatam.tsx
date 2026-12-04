import { Tooltip } from "@/components/ui/tooltip";
import { ConectadoIcon, DesconectadoIcon } from "@/lib/nav-icons";

/**
 * Si el producto está en Droplatam, como el de Gestión de IDs Drop y Effi (4 dic 2026): el cable conectado en verde si la última lectura de la
 * lista de Droplatam lo encontró, o el enchufe desconectado en rojo si ya no aparece (se eliminó en Droplatam). El estado sale al pasar el cursor y lo leen
 * los lectores de pantalla (no depende solo del color: el ícono cambia). En la fila y en la ficha.
 */
export function InsigniaConectadoDroplatam({ conectado }: { conectado: boolean }) {
  const texto = conectado ? "Conectado con Droplatam" : "Ya no aparece en Droplatam: se eliminó allá";
  const Icono = conectado ? ConectadoIcon : DesconectadoIcon;
  return (
    <Tooltip texto={texto}>
      <span role="img" aria-label={texto} className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${conectado ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive"}`}>
        <Icono className="h-3.5 w-3.5" />
      </span>
    </Tooltip>
  );
}
