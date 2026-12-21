import { PaginaPorPublicar } from "@/components/publicaciones/por-publicar/pagina-por-publicar";

export const metadata = { title: "Por publicar en Droplatam" };

export const dynamic = "force-dynamic";

/** Los productos activos que faltan por publicar en Droplatam del país de la barra (21 dic 2026, pedido de Alcides). */
export default function PorPublicarDroplatamPage() {
  return <PaginaPorPublicar plataforma="droplatam" />;
}
