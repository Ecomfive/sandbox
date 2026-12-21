import { PaginaPorPublicar } from "@/components/publicaciones/por-publicar/pagina-por-publicar";

export const metadata = { title: "Por publicar en Effi" };

export const dynamic = "force-dynamic";

/** Los productos activos que faltan por publicar en Effi del país de la barra (21 dic 2026, pedido de Alcides). */
export default function PorPublicarEffiPage() {
  return <PaginaPorPublicar plataforma="effi" />;
}
