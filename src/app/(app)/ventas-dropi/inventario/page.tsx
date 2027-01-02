import { Leyenda, Pila } from "@/components/desempeno/graficas";
import { Cifras, Nota, Tabla, Tarjeta, dolares, entero, pct, unaLista } from "@/components/desempeno/piezas";
import type { Tono } from "@/components/desempeno/tonos";
import { FRANJAS, NOMBRE_PAIS, crucesEntrePaises, franjaDe, partePct, plataEnStock, porReponer, resumirInventario, type Franja } from "@/lib/desempeno/proveeduria";
import { conEnCamino } from "../datos-proveeduria";
import { MarcoProveeduria, Nombre } from "../marco";
import { prepararProveeduria, type Busqueda } from "../preparar";

export const metadata = { title: "Inventario · Proveeduría" };
export const dynamic = "force-dynamic";

const TONO: Record<Franja, Tono> = { agota: "gris", sano: "suave", lento: "medio", quieto: "fuerte" };
const Falta = ({ children }: { children: string }) => <b className="font-semibold text-destructive">{children}</b>;
const Camino = ({ unidades }: { unidades: number }) => (unidades > 0 ? <>{entero(unidades)}</> : <Falta>Nada</Falta>);
const CUANTOS_REPONER = 15;

/** Desempeño › Proveeduría › Inventario: ¿dónde está parada la plata? Con los costos de compra; quien no los ve en Compras, lo mira en unidades. */
export default async function InventarioProveeduriaPage({ searchParams }: { searchParams: Busqueda }) {
  const { usuario, supabase, verCostos, paises, marco } = await prepararProveeduria(searchParams);
  const pregunta = verCostos ? "¿Dónde está parada la plata?" : "¿Dónde está parado el stock?";
  if (!paises.length) return <MarcoProveeduria pregunta={pregunta} {...marco}>{null}</MarcoProveeduria>;
  const porPais = await Promise.all(paises.map(async (p) => ({ codigo: p.codigo, productos: await conEnCamino(supabase, usuario, p) })));
  const todos = porPais.flatMap((p) => p.productos.map((x) => ({ ...x, pais: p.codigo })));
  const varios = paises.length > 1;
  const r = resumirInventario(todos);
  const valores = verCostos ? r.plata : r.unidades;
  const texto = (n: number) => (verCostos ? dolares(n) : `${entero(n)} unid.`);
  const total = Object.values(valores).reduce((t, v) => t + v, 0);
  const reponer = porReponer(todos);
  const sinCompra = reponer.filter((p) => p.camino <= 0).length;
  const peso = (p: (typeof todos)[number]) => (verCostos ? (plataEnStock(p) ?? 0) : p.stock);
  const parados = todos
    .filter((p) => ["lento", "quieto"].includes(franjaDe(p) ?? "") && peso(p) > 0)
    .sort((a, b) => peso(b) - peso(a))
    .slice(0, 10);
  const cruces = crucesEntrePaises(porPais);

  return (
    <MarcoProveeduria pregunta={pregunta} {...marco}>
      <Cifras
        cifras={[
          { titulo: verCostos ? "Plata en stock publicado" : "Stock publicado", valor: texto(total), detalle: verCostos ? "al costo de compra" : "en todas las plataformas" },
          { titulo: verCostos ? "Lenta o quieta" : "Lento o quieto", valor: pct(partePct(valores.lento + valores.quieto, total)), detalle: texto(valores.lento + valores.quieto) },
          { titulo: "Por agotarse", valor: entero(reponer.length), detalle: `${entero(reponer.filter((p) => p.stock <= 0).length)} ya están en cero` },
          { titulo: "Sin compra en camino", valor: entero(sinCompra), detalle: "de los que se agotan" },
        ]}
      />
      <Tarjeta titulo={verCostos ? "Dónde está la plata del inventario" : "Dónde está el stock"} nota={`Stock publicado en ${unaLista(paises.map((p) => p.nombre))}`}>
        <Pila etiqueta="Stock por días que alcanza" partes={FRANJAS.map((f) => ({ etiqueta: f.etiqueta, valor: valores[f.id], texto: `${f.etiqueta}, ${texto(valores[f.id])}`, tono: TONO[f.id] }))} />
        <Leyenda partes={FRANJAS.map((f) => ({ etiqueta: f.etiqueta, tono: TONO[f.id], valor: texto(valores[f.id]) }))} />
        {verCostos && r.sinCosto > 0 && (
          <Nota>
            {r.sinCosto === 1 ? "1 producto lento o quieto no tiene" : `${entero(r.sinCosto)} productos lentos o quietos no tienen`} costo en Compras, así que el monto real es mayor.
          </Nota>
        )}
      </Tarjeta>
      <Tarjeta titulo="Reponer ya" nota={`${entero(reponer.length)} productos que se venden y alcanzan para menos de 15 días`} sinMargen>
        <Tabla
          etiqueta="Productos por reponer"
          vacio="Nada por agotarse."
          columnas={[{ titulo: "Producto" }, { titulo: "Netas 30 días", derecha: true }, { titulo: "Stock", derecha: true }, { titulo: "Alcanza", derecha: true }, { titulo: "En camino", derecha: true }]}
          filas={reponer.slice(0, CUANTOS_REPONER).map((p, i) => ({
            clave: `${p.pais}-${p.sku ?? p.nombre}-${i}`,
            celdas: [
              <Nombre key="n" texto={p.nombre} pais={varios ? p.pais : null} />,
              entero(p.netas30),
              entero(p.stock),
              p.stock <= 0 ? <Falta key="d">Agotado</Falta> : <span key="d" className={(p.diasInventario ?? 0) < 7 ? "text-destructive" : "text-warning"}>{(p.diasInventario ?? 0) < 1 ? "Menos de 1 día" : `${p.diasInventario} ${p.diasInventario === 1 ? "día" : "días"}`}</span>,
              <Camino key="c" unidades={p.camino} />,
            ],
          }))}
        />
        {reponer.length > CUANTOS_REPONER && <Nota enTabla>Aquí salen los {CUANTOS_REPONER} que más venden. Todos, con cuánto pedir de cada uno, en Compras › Reponer.</Nota>}
      </Tarjeta>
      <Tarjeta titulo={verCostos ? "Plata parada" : "Stock parado"} nota={verCostos ? "Los 10 productos con más dinero detenido" : "Los 10 productos con más unidades detenidas"} sinMargen>
        <Tabla
          etiqueta="Productos con stock lento o quieto"
          vacio="Nada detenido."
          columnas={[{ titulo: "Producto" }, { titulo: "Stock", derecha: true }, { titulo: "Netas 30 días", derecha: true }, { titulo: "Alcanza", derecha: true }, ...(verCostos ? [{ titulo: "Plata", derecha: true }] : [])]}
          filas={parados.map((p, i) => ({
            clave: `${p.pais}-${p.sku ?? p.nombre}-${i}`,
            celdas: [
              <Nombre key="n" texto={p.nombre} pais={varios ? p.pais : null} />,
              entero(p.stock),
              entero(p.netas30),
              p.netas30 <= 0 || p.diasInventario === null ? "Sin ventas" : `${entero(p.diasInventario)} días`,
              ...(verCostos ? [<b key="p" className="font-semibold">{dolares(peso(p))}</b>] : []),
            ],
          }))}
        />
        {parados.some((p) => p.netas30 < 0) && <Nota enTabla>Netas en negativo: volvió más de lo que se vendió en esos días.</Nota>}
      </Tarjeta>
      {cruces.length > 0 && (
        <Tarjeta titulo="El mismo producto, otra realidad" nota="Falta en un país y sobra en otro, últimos 30 días" sinMargen>
          <Tabla
            etiqueta="El mismo producto en varios países"
            vacio=""
            columnas={[{ titulo: "Producto" }, { titulo: "País" }, { titulo: "Netas", derecha: true }, { titulo: "Stock", derecha: true }, { titulo: "En camino", derecha: true }]}
            filas={cruces.flatMap((c) =>
              c.filas.map((f, i) => ({
                clave: `${c.sku}-${f.pais}`,
                celdas: [i === 0 ? <Nombre key="n" texto={c.nombre} /> : <span key="n" className="sr-only">{c.nombre}</span>, NOMBRE_PAIS[f.pais], entero(f.netas30), f.stock <= 0 ? <Falta key="s">0</Falta> : entero(f.stock), <Camino key="c" unidades={f.camino} />],
              })),
            )}
          />
          <Nota enTabla>Antes de comprar más, conviene mirar qué sobra en otro país.</Nota>
        </Tarjeta>
      )}
    </MarcoProveeduria>
  );
}
