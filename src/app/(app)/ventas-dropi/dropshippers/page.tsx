import { Columnas, Leyenda } from "@/components/desempeno/graficas";
import { BarraConPct, Cambio, Cifras, Nota, Tabla, Tarjeta, entero, pct, unaLista } from "@/components/desempeno/piezas";
import { mesAnterior, mesCorto, nombreMes, partePct, resumirDropshippers, ultimoDiaDe } from "@/lib/desempeno/proveeduria";
import { cargarDropshippers } from "../datos-proveeduria";
import { MarcoProveeduria, Nombre, mesDeLaPagina } from "../marco";
import { prepararProveeduria, type Busqueda } from "../preparar";

export const metadata = { title: "Dropshippers · Proveeduría" };
export const dynamic = "force-dynamic";

/** Desempeño › Proveeduría › Dropshippers: ¿de quién dependemos? Solo Dropi: las demás plataformas no dicen quién pidió. */
export default async function DropshippersProveeduriaPage({ searchParams }: { searchParams: Busqueda }) {
  const { sp, supabase, paises, marco } = await prepararProveeduria(searchParams);
  const pregunta = "¿De quién dependemos?";
  if (!paises.length) return <MarcoProveeduria pregunta={pregunta} {...marco}>{null}</MarcoProveeduria>;
  const { mes, meses, corte } = mesDeLaPagina(sp, paises);
  const leidos = await Promise.all(paises.map(async (p) => ({ p, datos: await cargarDropshippers(supabase, p.id) })));
  const fallaron = leidos.filter((x) => !x.datos).map((x) => x.p.nombre);
  const grupos = leidos.flatMap(({ p, datos }) => (datos ? [{ pais: p.codigo, r: resumirDropshippers(datos.filas, datos.nombres, mes) }] : []));
  const varios = paises.length > 1;
  const previo = mesAnterior(mes);
  const [N, A] = [nombreMes(mes), nombreMes(previo)];
  const enCurso = corte.slice(0, 7) === mes && corte < ultimoDiaDe(mes);
  const total = grupos.reduce((t, g) => t + g.r.pedidas, 0);
  const activas = grupos.flatMap((g) => g.r.activas.map((x) => ({ ...x, pais: g.pais }))).sort((a, b) => b.pedidas - a.pedidas);
  const diez = activas.slice(0, 10);
  const dejaron = grupos.flatMap((g) => g.r.dejaron.map((x) => ({ ...x, pais: g.pais }))).sort((a, b) => b.antes - a.antes);
  const porMes = Array.from({ length: 8 }, (_, i) => ({
    mes: mesAnterior(mes, 7 - i),
    cuentas: grupos.reduce((t, g) => t + g.r.meses[i].cuentas, 0),
    nuevas: grupos.reduce((t, g) => t + g.r.meses[i].nuevas, 0),
  }));
  const [ultimo, anterior] = [porMes[7], porMes[6]];

  return (
    <MarcoProveeduria pregunta={pregunta} {...marco} fallaron={[...marco.fallaron, ...fallaron]} mes={{ mes, meses }}>
      <Cifras
        cifras={[
          { titulo: `Cuentas que pidieron${enCurso ? " hasta hoy" : ""}`, valor: entero(ultimo.cuentas), detalle: enCurso ? `${entero(anterior.cuentas)} en todo ${A}` : <><Cambio actual={ultimo.cuentas} antes={anterior.cuentas} /> frente a {A}</> },
          { titulo: "Cuentas nuevas", valor: entero(ultimo.nuevas), detalle: `hicieron su primer pedido en ${N}` },
          { titulo: "Peso de los 10 mayores", valor: pct(partePct(diez.reduce((t, x) => t + x.pedidas, 0), total)), detalle: `de lo pedido en ${N}` },
          { titulo: enCurso ? "Todavía no piden" : "Dejaron de pedir", valor: entero(dejaron.length), detalle: `pidieron en ${A} y no en ${N}` },
        ]}
      />
      <Tarjeta titulo="Cuentas que piden cada mes" nota={`Dropi, ${unaLista(paises.map((p) => p.nombre))}`}>
        <Columnas
          etiqueta="Cuentas que piden cada mes"
          centrado
          tonos={["suave", "fuerte"]}
          datos={porMes.map((m) => ({ valores: [m.nuevas, m.cuentas - m.nuevas], encima: entero(m.cuentas), texto: `${nombreMes(m.mes)}: ${entero(m.cuentas)} cuentas, ${entero(m.nuevas)} nuevas` }))}
          eje={porMes.map((m) => mesCorto(m.mes))}
        />
        <Leyenda partes={[{ etiqueta: "Nuevas", tono: "suave" }, { etiqueta: "Ya pedían antes", tono: "fuerte" }]} />
      </Tarjeta>
      <Tarjeta titulo="Los 10 mayores" nota="Unidades pedidas en Dropi; las cuentas con el mismo nombre van juntas" sinMargen>
        <Tabla
          etiqueta="Los 10 dropshippers que más piden"
          vacio={`Nadie pidió en ${N}.`}
          columnas={[{ titulo: "Dropshipper" }, { titulo: N, derecha: true }, { titulo: A, derecha: true }, { titulo: "Peso" }, { titulo: "Cancelado o devuelto", derecha: true }]}
          filas={diez.map((x, i) => ({
            clave: `${x.pais}-${x.nombre}-${i}`,
            celdas: [
              <Nombre key="n" texto={x.nombre} pais={varios ? x.pais : null} extra={x.cuentas > 1 ? `(${x.cuentas} cuentas)` : undefined} />,
              entero(x.pedidas),
              entero(x.antes),
              <BarraConPct key="p" valor={x.pedidas / diez[0].pedidas} texto={pct(partePct(x.pedidas, total))} />,
              <span key="c" className={(partePct(x.noEfectivas, x.pedidas) ?? 0) >= 40 ? "text-destructive" : ""}>{entero(x.noEfectivas)}</span>,
            ],
          }))}
        />
        <Nota enTabla>Lo cancelado o devuelto se cuenta cuando se registra: puede incluir pedidos de {A}.</Nota>
      </Tarjeta>
      <Tarjeta titulo="A quién llamar" nota={`Pidieron en ${A} y nada en ${N}${enCurso ? " todavía" : ""}`} sinMargen>
        <Tabla
          etiqueta="Dropshippers que dejaron de pedir"
          vacio={`Todos los que pidieron en ${A} volvieron a pedir.`}
          columnas={[{ titulo: "Dropshipper" }, { titulo: `Pedidas en ${A}`, derecha: true }]}
          filas={dejaron.slice(0, 10).map((x, i) => ({ clave: `${x.pais}-${x.nombre}-${i}`, celdas: [<Nombre key="n" texto={x.nombre} pais={varios ? x.pais : null} />, entero(x.antes)] }))}
        />
      </Tarjeta>
    </MarcoProveeduria>
  );
}
