import { Columnas } from "@/components/desempeno/graficas";
import { Barra, Cambio, Cifras, Enlace, Nota, Tabla, Tarjeta, entero, pct, unaLista } from "@/components/desempeno/piezas";
import { compararMes, diaCorto, mesAnterior, nombreMes, partePct, queCaen, queSuben, sumarUnidades, type CodigoPais, type ProductoPais } from "@/lib/desempeno/proveeduria";
import { MarcoProveeduria, Nombre, mesDeLaPagina } from "../marco";
import { prepararProveeduria, type Busqueda } from "../preparar";

export const metadata = { title: "Ventas · Proveeduría" };
export const dynamic = "force-dynamic";

type DePais = ProductoPais & { pais: CodigoPais };

function Movidos({ lista, varios }: { lista: DePais[]; varios: boolean }) {
  if (!lista.length) return <p className="m-0 py-4 text-center text-sm text-muted-foreground">Ningún producto cambió lo suficiente.</p>;
  const mayor = Math.max(...lista.map((p) => Math.abs(p.netas30 - p.antes)));
  return (
    <ul className="m-0 list-none p-0">
      {lista.map((p, i) => {
        const d = p.netas30 - p.antes;
        return (
          <li key={`${p.pais}-${p.sku ?? p.nombre}-${i}`} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-x-2.5 gap-y-1 py-1.5 text-[13px] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_150px]">
            <Nombre texto={p.nombre} pais={varios ? p.pais : null} />
            <span className="max-sm:col-span-2 max-sm:row-start-2">
              <Barra valor={Math.abs(d) / mayor} />
            </span>
            <span className="text-right whitespace-nowrap tabular-nums">
              <b className={`font-semibold ${d < 0 ? "text-destructive" : "text-success"}`}>{`${d < 0 ? "−" : "+"}${entero(Math.abs(d))}`}</b>{" "}
              <span className="text-muted-foreground">{`${entero(p.antes)} → ${entero(p.netas30)}`}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Desempeño › Proveeduría › Ventas: ¿qué crece y qué cae? */
export default async function VentasProveeduriaPage({ searchParams }: { searchParams: Busqueda }) {
  const { sp, paises, marco } = await prepararProveeduria(searchParams);
  const pregunta = "¿Qué crece y qué cae?";
  if (!paises.length) return <MarcoProveeduria pregunta={pregunta} {...marco}>{null}</MarcoProveeduria>;
  const { mes, meses, corte } = mesDeLaPagina(sp, paises);
  const comps = paises.map((p) => compararMes(p.ventas.serie, mes, p.ventas.corte));
  const a = sumarUnidades(comps.map((c) => c.actual));
  const b = sumarUnidades(comps.map((c) => c.anterior));
  const enCurso = comps.some((c) => c.enCurso);
  const varios = paises.length > 1;
  const N = nombreMes(mes);
  const productos: DePais[] = paises.flatMap((p) => p.ventas.productos.map((x) => ({ ...x, pais: p.codigo })));
  // Los países pueden ir un día desfasados: se suman por fecha y la gráfica llega al último día leído.
  const porDia = new Map<string, number>();
  for (const p of paises) for (const d of p.ventas.serie.dias) porDia.set(d.dia, (porDia.get(d.dia) ?? 0) + d.netas);
  const dias = [...porDia].sort(([x], [y]) => x.localeCompare(y)).slice(-90);
  const plataformas = paises.flatMap((p) => p.ventas.plataformas.map((x) => ({ ...x, pais: p.codigo }))).sort((x, y) => y.netas30 - x.netas30);
  const mayor = Math.max(1, ...plataformas.map((p) => p.netas30));
  const atrasadas = plataformas.filter((p) => p.hasta && Date.parse(corte) - Date.parse(p.hasta) >= 3 * 86_400_000);

  return (
    <MarcoProveeduria pregunta={pregunta} {...marco} mes={{ mes, meses }}>
      <Cifras
        cifras={[
          { titulo: `Pedidas, ${N}${enCurso ? " hasta hoy" : ""}`, valor: entero(a.pedidas), detalle: <><Cambio actual={a.pedidas} antes={b.pedidas} /> frente a {enCurso ? "los mismos días de " : ""}{nombreMes(mesAnterior(mes))}</> },
          { titulo: "Netas", valor: entero(a.netas), detalle: "lo que queda sin cancelar ni volver" },
          { titulo: "Canceladas", valor: pct(partePct(a.canceladas, a.pedidas)), detalle: `de lo pedido en ${N}` },
          { titulo: "Volvieron", valor: pct(partePct(a.volvieron, a.pedidas)), detalle: `registradas en ${N}; algunas son de pedidos de ${nombreMes(mesAnterior(mes))}` },
        ]}
      />
      <Tarjeta titulo="Unidades netas por día" nota={`Últimos 90 días, ${unaLista(paises.map((p) => p.nombre))}`}>
        <Columnas
          etiqueta="Unidades netas por día"
          datos={dias.map(([dia, v]) => ({ valores: [v], texto: `${diaCorto(dia)}: ${entero(v)} netas` }))}
          eje={[dias[0], dias[Math.floor(dias.length / 2)], dias.at(-1)!].map(([dia]) => diaCorto(dia))}
        />
      </Tarjeta>
      <div className="grid gap-3.5 min-[860px]:grid-cols-2">
        <Tarjeta titulo="Lo que más sube" nota="Últimos 30 días frente a los 30 anteriores">
          <Movidos lista={queSuben(productos).slice(0, 8)} varios={varios} />
        </Tarjeta>
        <Tarjeta titulo="Lo que más cae" nota="Últimos 30 días frente a los 30 anteriores">
          <Movidos lista={queCaen(productos).slice(0, 8)} varios={varios} />
        </Tarjeta>
      </div>
      <Tarjeta titulo="Por plataforma" nota="Netas de los últimos 30 días" sinMargen>
        <Tabla
          etiqueta="Netas por plataforma"
          vacio="Sin ventas leídas."
          columnas={[{ titulo: "Plataforma" }, { titulo: "Netas", derecha: true }, { titulo: "Antes", derecha: true }, { titulo: "Cambio", derecha: true }, { titulo: "Peso" }]}
          filas={plataformas.map((p) => ({
            clave: `${p.pais}-${p.nombre}`,
            celdas: [<Nombre key="n" texto={p.nombre} pais={varios ? p.pais : null} />, entero(p.netas30), entero(p.antes), <Cambio key="c" actual={p.netas30} antes={p.antes} />, <span key="b" className="block min-w-28"><Barra valor={p.netas30 / mayor} /></span>],
          }))}
        />
        {atrasadas.length > 0 && <Nota enTabla>Van atrasadas: {unaLista(atrasadas.map((p) => `${p.nombre} (leída hasta el ${diaCorto(p.hasta!)})`))}. Sus últimos días salen en cero hasta actualizar los datos.</Nota>}
      </Tarjeta>
      <Tarjeta titulo="Detalle por producto" nota="Todos los productos con búsqueda, categorías, su historia por mes y cada plataforma por separado" sinMargen>
        <div className="flex flex-wrap gap-x-3 px-2">
          {paises.map((p) => (
            <Enlace key={p.codigo} href={`/ventas-dropi/ventas/detalle?pais=${p.codigo}`}>
              Ver {p.nombre}
            </Enlace>
          ))}
        </div>
      </Tarjeta>
    </MarcoProveeduria>
  );
}
