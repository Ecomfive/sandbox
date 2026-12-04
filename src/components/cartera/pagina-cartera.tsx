// Página de una cartera (Server Component): comprueba el permiso, carga los documentos y arma los indicadores. La usan
// /cuentas-por-cobrar y /cuentas-por-pagar.

import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { hoyPanama, inicioDeMes } from "@/lib/af4/fecha";
import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarCartera } from "@/lib/finanzas/cargar-cartera";
import { MODULO_DE_CLASE, resumirCartera, type Clase } from "@/lib/finanzas/cxc-cxp";
import { VistaCartera } from "./vista-cartera";

const NOMBRES_PAIS: Record<string, string> = { PA: "Panamá", CR: "Costa Rica", MX: "México", VE: "Venezuela", CO: "Colombia", HN: "Honduras", GT: "Guatemala", SV: "El Salvador", NI: "Nicaragua" };

/** `pais`: el país que se ve (`?pais=CR`); «todos» o vacío = todos. */
export async function PaginaCartera({ clase, pais }: { clase: Clase; pais?: string }) {
  const modulo = MODULO_DE_CLASE[clase];
  const usuario = await requireModulo(modulo);
  const titulo = clase === "cobrar" ? "Cuentas por cobrar" : "Cuentas por pagar";
  const hoy = hoyPanama();
  // Lo que se deben los países del grupo no va aquí (son las finanzas de Panamá): está en Tesorería › Préstamos del grupo › Entre países.
  const datos = await cargarCartera(createServiceClient(), clase, hoy, { conGrupo: false });
  if ("error" in datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo={titulo} imprimir={false} />
        <EstadoVacioAF4 titulo={`No se pudieron leer las ${titulo.toLowerCase()}`}>{datos.error}</EstadoVacioAF4>
      </Pagina>
    );
  }
  // Un país a la vez (o todos): cada país trabaja lo suyo, así lo de Panamá no se mezcla con lo de Costa Rica o México.
  const conteo = new Map<string, number>();
  for (const f of datos.filas) if (f.estado === "pendiente" || f.estado === "parcial") conteo.set(f.pais, (conteo.get(f.pais) ?? 0) + 1);
  const codigos = [...new Set(datos.filas.map((f) => f.pais))].sort((a, b) => (a === "PA" ? -1 : b === "PA" ? 1 : a.localeCompare(b)));
  const paisElegido = pais && /^[A-Z]{2}$/.test(pais) && codigos.includes(pais) ? pais : null;
  const filas = paisElegido ? datos.filas.filter((f) => f.pais === paisElegido) : datos.filas;
  const paises = codigos.map((c) => ({ codigo: c, nombre: NOMBRES_PAIS[c] ?? c, abiertos: conteo.get(c) ?? 0 }));
  const resumen = resumirCartera(
    filas.map((f) => ({ contraparte: f.contraparte, monto: f.monto, fecha: f.fecha, vencimiento: f.vencimiento, estado_manual: f.estadoManual, abonos: f.abonos })),
    hoy,
  );
  // La antigüedad se calcula a hoy: los datos llegan hasta el último documento cargado.
  const ultimo = filas.reduce<string | null>((a, f) => (f.fecha && (!a || f.fecha > a) ? f.fecha : a), null);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo={titulo} datosHasta={ultimo ? inicioDeMes(ultimo) : null} />
      <VistaCartera
        clase={clase}
        filas={filas}
        resumen={resumen}
        paises={paises}
        paisElegido={paisElegido}
        conSegmentos={datos.conSegmentos}
        unidades={datos.unidades}
        cuentas={datos.cuentas}
        contrapartes={datos.contrapartes}
        puedeEscribir={!usuario.modulosSoloLectura.includes(modulo)}
      />
    </Pagina>
  );
}
