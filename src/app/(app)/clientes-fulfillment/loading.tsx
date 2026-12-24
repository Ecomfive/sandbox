import { CargandoTienda } from "@/components/tienda/cargando-tienda";

export default function CargandoClientesFulfillment() {
  return <CargandoTienda etiqueta="Cargando los clientes de fulfillment" periodo={false} tarjetas={0} filas={3} columnas={3} />;
}
