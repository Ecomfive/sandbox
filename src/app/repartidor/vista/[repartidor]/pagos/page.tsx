import { MisPagos } from "@/components/repartidor/mis-pagos";
import { NavRepartidor } from "@/components/repartidor/piezas";
import { datosPagos } from "../../../pagos/datos";
import { cuentaDeVista } from "../cuenta";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const dynamic = "force-dynamic";

/** Vista de demostración › Mis pagos: la semana del delivery en vivo, sin firmar nada. */
export default async function PaginaVistaPagos({ params }: { params: Promise<{ repartidor: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const datos = await datosPagos(cuenta);
  if (!datos) {
    return (
      <>
        <p className="m-4 rounded-lg bg-white p-4 text-sm">Este repartidor todavía no está en el control de envíos (Envíos Delivery › Control de envíos).</p>
        <div className="flex-1" />
        <NavRepartidor activa="pagos" />
      </>
    );
  }
  const porFirmar = datos.semanas.find((s) => s.estado === "enviada") ?? null;
  return (
    <MisPagos
      principal={await esEspacioPrincipal()}
      nombre={cuenta.nombre}
      porFirmar={porFirmar}
      porCerrar={datos.porCerrar}
      enCurso={datos.enCurso}
      anteriores={datos.semanas.filter((s) => s.id !== porFirmar?.id)}
      faltanDatos={!datos.delivery.nombreCompleto || !datos.delivery.cedula}
    />
  );
}
