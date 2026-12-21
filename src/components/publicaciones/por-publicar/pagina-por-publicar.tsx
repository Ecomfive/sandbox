import { AvisoSoloPais } from "@/components/plataformas/aviso-solo-pais";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { GESTION_IDS, plataformaDe, plataformaDisponible, type PlataformaId } from "@/lib/plataformas";
import { cargarPorPublicar } from "@/lib/publicaciones/por-publicar-datos";
import { createServiceClient } from "@/lib/supabase/server";
import { ListaPorPublicar } from "./lista-por-publicar";

/**
 * La pestaña «Por publicar» de cada Gestión de IDs (21 dic 2026, pedido de Alcides): la misma página para Dropi, Drop, Effi, Dunamixfy y Droplatam, con el país
 * de la barra. Solo lee: publicar se hace en «Publicaciones» de la gestión o en la plataforma.
 */
export async function PaginaPorPublicar({ plataforma }: { plataforma: PlataformaId }) {
  const usuario = await requireModulo(GESTION_IDS[plataforma].modulo);
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const nombre = plataformaDe(plataforma).nombre;
  const titulo = `Por publicar en ${nombre}`;
  if (!plataformaDisponible(plataforma, pais.codigo)) {
    const codigo = plataformaDe(plataforma).paises?.[0] ?? "";
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo={titulo} oculto />
        <AvisoSoloPais plataforma={plataforma} paisPermitido={usuario.paisesPermitidos === null || usuario.paisesPermitidos.includes(codigo)} />
      </Pagina>
    );
  }
  const filas = await cargarPorPublicar(supabase, pais, plataforma);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo={titulo} oculto />
      <ListaPorPublicar filas={filas} plataforma={plataforma} nombrePais={pais.nombre} puedeEscribir={!usuario.modulosSoloLectura.includes(GESTION_IDS[plataforma].modulo)} />
    </Pagina>
  );
}
