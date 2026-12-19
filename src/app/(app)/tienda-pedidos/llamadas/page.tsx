import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { LlamadaPrueba } from "./llamada-prueba";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { ConexionZadarma } from "./conexion-zadarma";
import { RegistroDeLlamadas } from "./registro-llamadas";

export const metadata = { title: "Llamadas" };
export const dynamic = "force-dynamic";

/**
 * Gestión de tienda › Llamadas (19 dic 2026, pedido de Hernán): las llamadas a clientes con la central de Zadarma del país (Costa Rica primero; Panamá cuando sus claves estén en
 * Vercel): el registro de llamadas (quién llamó, a qué pedido, si contestó y cuánto duró) y la conexión con Zadarma.
 */
export default async function LlamadasPage() {
  const usuario = await requireModulo("tienda-pedidos");
  const pais = await getPaisActual(createServiceClient());
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Llamadas" oculto>
        Las llamadas a clientes con la central de Zadarma del país.
      </EncabezadoPagina>
      <RegistroDeLlamadas />
      <ConexionZadarma pais={pais.nombre} />
      {esAdministrador(usuario) && <LlamadaPrueba />}
    </Pagina>
  );
}
