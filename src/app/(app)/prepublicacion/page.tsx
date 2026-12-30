import { SelectorPlataforma } from "@/components/plataformas/selector-plataforma";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { getPlataformaActual } from "@/lib/plataforma-actual";
import { GESTION_IDS, plataformasDePais } from "@/lib/plataformas";
import { cargarCambiosDropi } from "@/lib/publicaciones/cambios-dropi";
import { PAISES_PREPUBLICACION } from "@/lib/publicaciones/prepublicacion";
import { cargarPrepublicacion } from "@/lib/publicaciones/prepublicacion-datos";
import { createServiceClient } from "@/lib/supabase/server";
import { BarraAplicarDropi } from "../publicaciones-dropi/barra-aplicar-dropi";
import { ListaPrepublicacion } from "./lista-prepublicacion";

export const metadata = { title: "Prepublicación" };
export const dynamic = "force-dynamic";
// Generar una foto con IA corre como acción de esta página y puede tardar más de un minuto.
export const maxDuration = 300;

/**
 * Operaciones › Productos y canales (30 dic 2026, pedido de Hernán): lo que viene en camino o acaba de llegar de Compras y todavía no está publicado en la plataforma del país. Aquí se fija
 * el precio, se arman el nombre, las fotos y los datos, y en Dropi se publica; con su ID pasa solo a Gestión de IDs.
 */
export default async function PrepublicacionPage() {
  const usuario = await requireModulo("prepublicacion");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  if (!PAISES_PREPUBLICACION.includes(pais.codigo)) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Prepublicación" oculto />
        <p className="m-0 rounded-xl border border-border bg-card px-4 py-3 text-sm">Prepublicación es de Panamá, Costa Rica y México: elige uno de esos países arriba.</p>
      </Pagina>
    );
  }
  const plataforma = await getPlataformaActual(pais.codigo);
  const plataformas = plataformasDePais(pais.codigo);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("prepublicacion");
  const puedePublicar = puedeEscribir && usuario.modulos.includes("publicaciones-dropi") && !usuario.modulosSoloLectura.includes("publicaciones-dropi");
  const conBarra = plataforma === "dropi" && puedePublicar;
  const [datos, cola] = await Promise.all([
    cargarPrepublicacion(supabase, pais, plataforma),
    conBarra ? cargarCambiosDropi(supabase, pais.id) : null,
  ]);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Prepublicación" oculto />
      {datos.faltaMigracion && (
        <p role="alert" className="m-0 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          Se ve la lista, pero todavía no se puede guardar: falta correr en Supabase la migración 1263.
        </p>
      )}
      {plataformas.length > 1 && <SelectorPlataforma plataforma={plataforma} plataformas={plataformas} />}
      {conBarra && <BarraAplicarDropi pendientes={cola?.pendientes ?? 0} />}
      <ListaPrepublicacion
        key={`${pais.codigo}-${plataforma}`}
        datos={datos}
        plataforma={plataforma}
        pais={{ codigo: pais.codigo, nombre: pais.nombre }}
        rutaGestion={usuario.modulos.includes(GESTION_IDS[plataforma].modulo) ? GESTION_IDS[plataforma].ruta : null}
        puedeEscribir={puedeEscribir}
        puedePublicar={puedePublicar}
      />
    </Pagina>
  );
}
