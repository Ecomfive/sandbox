import { redirect } from "next/navigation";
import { EntrarDeliveries } from "@/components/repartidor/entrar";
import { getUsuarioIdSesion } from "@/lib/auth";
import { cuentaDeRepartidor } from "@/lib/despacho/cuenta-repartidor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar · Deliveries" };

/**
 * La entrada de la app de los repartidores (28 dic 2026, pedido de María José): con la moto y «Deliveries», no con el logo del sistema. Usa el mismo
 * inicio de sesión (con su tope de intentos); una cuenta de repartidor llega a «Mi ruta». Quien ya tiene sesión de repartidor pasa directo.
 */
export default async function PaginaEntrarDeliveries() {
  const usuarioId = await getUsuarioIdSesion();
  if (usuarioId && (await cuentaDeRepartidor(usuarioId))) redirect("/repartidor");
  return <EntrarDeliveries />;
}
