import { CargandoTienda } from "@/components/tienda/cargando-tienda";

// Velocidad (21 dic 2026): sin esto, al pasar de una pestaña a otra de Envíos Delivery la pantalla anterior se quedaba quieta hasta que llegaba la nueva.
export default function Cargando() {
  return <CargandoTienda etiqueta="Cargando los cambios y reembolsos" periodo={false} tarjetas={3} filas={10} />;
}
