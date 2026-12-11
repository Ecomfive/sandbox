import Link from "next/link";
import { AvisoSoloPais } from "@/components/plataformas/aviso-solo-pais";

import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { paisesDropiDe, puedeActualizarDropi } from "@/lib/dropi-actualizar/partes";
import { PAIS_DE_DROPLATAM } from "@/lib/droplatam/lectura";
import { formatearFechaHora } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { formatoMonto } from "@/lib/publicaciones/moneda";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarDatosDroplatam } from "./datos-droplatam";
import { ListaPublicacionesDroplatam } from "./lista-publicaciones-droplatam";
import { TableroDroplatam } from "./tablero-droplatam";

export const metadata = { title: "Gestión de IDs Droplatam" };

export const dynamic = "force-dynamic";

/**
 * Los productos de ECOMFIVE en Droplatam (mx.droplatam.com.br, México: Dropi México con otra marca; 4 dic 2026, pedido de Hernán): tablero arriba y lista de filas debajo,
 * con las piezas de Gestión de IDs Dunamixfy. Se leen desde la pestaña de Droplatam con la cuenta de proveedor ECOMFIVE («Actualizar datos», lectores `droplatam_mx` y
 * `droplatam_ventas_mx`). El sistema solo lee Droplatam: lo único que se guarda aquí es el vínculo con Producto, que confirma una persona.
 */
export default async function PublicacionesDroplatamPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("publicaciones-droplatam");
  const { abrir } = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  if (pais.codigo !== PAIS_DE_DROPLATAM) {
    const permitidos = usuario.paisesPermitidos;
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Gestión de IDs Droplatam" oculto />
        <AvisoSoloPais plataforma="droplatam" paisPermitido={permitidos === null || permitidos.includes(PAIS_DE_DROPLATAM)} />
      </Pagina>
    );
  }
  const datos = await cargarDatosDroplatam(supabase, pais, usuario);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("publicaciones-droplatam");
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Gestión de IDs Droplatam" oculto />
      {datos.faltaMigracion && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 1004 (Droplatam).
        </p>
      )}
      <TableroDroplatam publicaciones={datos.publicaciones} />
      <div className="-mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-xs text-muted-foreground">
          {datos.ultimaLectura ? `Última lectura de Droplatam: ${formatearFechaHora(datos.ultimaLectura)}. ` : ""}
          {datos.ventasLeidas ? `Ventas leídas: ${formatearFechaHora(datos.ventasLeidas)}. ` : "Las ventas salen con la primera lectura de ventas de Droplatam. "}
          {datos.fulfillmentPaga === "dropshipper"
            ? "El fulfillment lo paga el dropshipper: el margen se calcula con el costo de cada producto en Gestión de IDs Dropi, sin fulfillment."
            : datos.fulfillment === null
            ? "El margen se calcula sin fulfillment: ponlo en Configuración › Plataformas del país, en la fila «Droplatam»."
            : `Margen con el costo de cada producto en Gestión de IDs Dropi y el fulfillment de Droplatam (${formatoMonto(datos.fulfillment, datos.moneda)}).`}{" "}
          El stock es el de la cuenta ECOMFIVE en Droplatam.
        </p>
        {puedeActualizarDropi(usuario) && paisesDropiDe(usuario.paisesPermitidos).includes("mx") && (
          <Link href="/publicaciones-dropi/actualizar" className="text-sm font-medium text-azul hover:underline">
            Actualizar desde Droplatam
          </Link>
        )}
      </div>
      <ListaPublicacionesDroplatam
        publicaciones={datos.publicaciones}
        moneda={datos.moneda}
        codigoPais={pais.codigo}
        nombrePais={pais.nombre}
        puedeEscribir={puedeEscribir}
        puedeVerCompras={esAdministrador(usuario)}
        abrirInicial={typeof abrir === "string" ? abrir : null}
        vacio="Todavía no hay productos de Droplatam: falta la primera lectura."
      />
    </Pagina>
  );
}
