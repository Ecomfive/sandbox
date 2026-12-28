import { TablaComparacionAF4 } from "@/components/af4/tabla-comparacion-af4";
import { fechaHora } from "@/lib/af4/fecha";
import { entero } from "@/lib/af4/formato";
import { conProblema, type FilaConexion, type TonoTablero } from "@/lib/monday/conexion";
import type { ConexionMonday } from "@/lib/monday/conexion-servidor";

const PUNTO: Record<TonoTablero, string> = { ok: "bg-success", error: "bg-destructive", aviso: "bg-warning", neutro: "bg-muted-foreground" };

function Estado({ tono, texto }: { tono: TonoTablero; texto: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${PUNTO[tono]}`} />
      {texto}
    </span>
  );
}

/** Con qué usuario de Monday se conecta el sistema y cómo va la lectura de cada tablero (quien administra las integraciones). */
export function ConexionMonday({ conexion, filas }: { conexion: ConexionMonday; filas: FilaConexion[] }) {
  const problemas = conProblema(filas).length;
  const usuario = conexion.usuario;
  const conectado = usuario ? `Conectado como ${usuario.nombre}${usuario.correo ? ` · ${usuario.correo}` : ""}` : "No se pudo saber con qué usuario se conecta";
  return (
    <TablaComparacionAF4
      id="titulo-monday-conexion"
      titulo="Conexión con Monday"
      detalle={`${conectado}${problemas ? ` · ${problemas} con problema` : ""}`}
      ariaLabel="Estado de lectura de cada tablero de Monday"
      etiquetaConcepto="Tablero"
      columnas={[
        { clave: "t", etiqueta: "Tipo", numerica: false },
        { clave: "e", etiqueta: "Estado", numerica: false },
        { clave: "u", etiqueta: "Última lectura", numerica: false },
        { clave: "i", etiqueta: "Ítems" },
        { clave: "d", etiqueta: "Qué pasa", numerica: false },
      ]}
      filas={
        filas.length
          ? filas.map((f) => ({
              clave: f.id,
              etiqueta: f.nombre,
              celdas: [
                f.tipo,
                <Estado key="e" tono={f.tono} texto={f.etiqueta} />,
                f.ultimaLectura ? fechaHora(f.ultimaLectura) : "—",
                entero(f.items),
                f.detalle ? <span key="d" className="block max-w-[34rem] whitespace-normal text-left">{f.detalle}</span> : "",
              ],
            }))
          : [{ clave: "nada", etiqueta: "Sin tableros registrados", celdas: ["", "", "", "", ""] }]
      }
      pie={
        conexion.error ? (
          <p role="alert" className="m-0 flex items-start gap-2 px-4 py-3 text-sm">
            <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" />
            <span>No se pudo comprobar la conexión con Monday: {conexion.error}</span>
          </p>
        ) : undefined
      }
    />
  );
}
