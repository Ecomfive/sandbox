import assert from "node:assert/strict";
import test from "node:test";
import { ordenDeShopify } from "../finanzas/shopify";
import { celdasCsv, leerPedidosCsv, letrasDePedido, momentoCsv, ordenesDeCsv, type LecturaCsv } from "./pedidos-csv";

const AHORA = new Date("2026-12-28T20:00:00Z");
const TITULOS =
  "Name,Email,Financial Status,Fulfillment Status,Fulfilled at,Subtotal,Shipping,Total,Discount Amount,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Province,Shipping Phone,Notes,Cancelled at,Payment Method,Refunded Amount,Tags,Lineitem discount,Shipping Province Name,Billing Name,Billing Address1,Billing Phone";
const UNO = `#CS90001,,pending,unfulfilled,,40.00,5.00,45.00,0.00,2026-12-27 21:30:00 -0500,2,Producto inventado - Azul,20.00,PA1-X,Ana Prueba,"Calle 1, casa 2",Frente al parque,Bella Vista,PA-8,'+507 6000-0000,"Llamar antes
de llegar",,Cash on Delivery (COD),0.00,"CIUDAD, Confirmada",0.00,Panamá,,,`;
const OTRO_PRODUCTO = "#CS90001,,,,,,,,,2026-12-27 21:30:00 -0500,1,Otro inventado,5.00,PA2-Y,,,,,,,,,,,,0.00,,,,";
const leer = (texto: string) => {
  const r = leerPedidosCsv(texto, AHORA);
  assert.ok(!("error" in r), "error" in r ? r.error : "");
  return r as LecturaCsv;
};

test("las celdas respetan comillas, saltos de línea y el separador", () => {
  assert.deepEqual(celdasCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\n'), [["a", "b"], ['x, "y"', "1\n2"]]);
  assert.deepEqual(celdasCsv("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
});

test("un pedido con dos productos es un solo pedido, con cliente, teléfono, dirección y productos", () => {
  const r = leer([TITULOS, UNO, OTRO_PRODUCTO].join("\n"));
  assert.equal(r.pedidos.length, 1);
  assert.deepEqual([r.desde, r.hasta, r.sinTelefono, r.sinDireccion], ["2026-12-27", "2026-12-27", 0, 0]);
  const [o] = ordenesDeCsv("ClickSi", r.pedidos, "CS", AHORA) as Exclude<ReturnType<typeof ordenesDeCsv>, { error: string }>;
  assert.equal(o.numero, "#CS90001");
  assert.equal(o.fecha, "2026-12-27");
  assert.equal(o.total, 45);
  assert.equal(o.envio, 5);
  assert.equal(o.metodo_pago, "efectivo");
  assert.equal(o.estado_entrega, "pendiente");
  assert.equal(o.etiquetas, "CIUDAD, Confirmada");
  assert.deepEqual(o.lineas.map((l) => [l.producto, l.cantidad, l.sku]), [["Producto inventado - Azul", 2, "PA1-X"], ["Otro inventado", 1, "PA2-Y"]]);
  assert.deepEqual(o.cliente, { nombre: "Ana Prueba", telefono: "+507 6000-0000", direccion: "Calle 1, casa 2, Frente al parque", corregimiento: "Bella Vista", notas: "Llamar antes\nde llegar" });
  assert.equal(o.provincia, "Panamá");
});

test("lleva la misma llave que la lectura directa de Shopify: al conectar la tienda no se duplica", () => {
  const [o] = ordenesDeCsv("ClickSi", leer([TITULOS, UNO].join("\n")).pedidos, "CS", AHORA) as { origen_clave: string }[];
  const directa = ordenDeShopify("ClickSi", { name: "#CS90001", created_at: "2026-12-27T21:30:00-05:00", total_price: "45.00", line_items: [{ title: "Producto inventado", quantity: 2 }] });
  assert.equal(o.origen_clave, directa!.origen_clave);
});

test("subir dos veces el mismo archivo no cambia nada (misma huella de contenido)", () => {
  const huellas = [0, 1].map(() => (ordenesDeCsv("ClickSi", leer([TITULOS, UNO].join("\n")).pedidos, "CS", AHORA) as { huella_contenido: string }[])[0].huella_contenido);
  assert.equal(huellas[0], huellas[1]);
});

test("cancelado, preparado y reembolsado se leen como en Shopify", () => {
  const fila = (cambios: Record<string, string>) => {
    const t = TITULOS.split(",");
    const v: Record<string, string> = { Name: "#CS90002", "Created at": "2026-12-20 08:00:00 -0500", Total: "30.00", "Lineitem quantity": "1", "Lineitem name": "X", "Shipping Name": "Ana", ...cambios };
    return t.map((c) => v[c] ?? "").join(",");
  };
  const orden = (cambios: Record<string, string>) => (ordenesDeCsv("ClickSi", leer([TITULOS, fila(cambios)].join("\n")).pedidos, "CS", AHORA) as Exclude<ReturnType<typeof ordenesDeCsv>, { error: string }>)[0];
  assert.equal(orden({ "Cancelled at": "2026-12-21 08:00:00 -0500" }).estado_entrega, "cancelada");
  const listo = orden({ "Fulfillment Status": "fulfilled", "Fulfilled at": "2026-12-21 08:00:00 -0500" });
  assert.equal(listo.estado_entrega, "en_transito");
  assert.equal(listo.despachada_en, "2026-12-21T13:00:00.000Z");
  assert.equal(orden({ "Refunded Amount": "10.00" }).total, 20);
  // Sin dirección de envío, la de facturación.
  assert.equal(orden({ "Shipping Name": "", "Billing Name": "Luis", "Billing Address1": "Calle 9", "Billing Phone": "60000001" }).cliente.direccion, "Calle 9");
});

test("los de hace más de 60 días y los que no se entienden no se suben", () => {
  const viejo = UNO.replaceAll("90001", "80000").replace("2026-12-27", "2026-09-01");
  const sinProducto = UNO.replaceAll("90001", "90003").replace("Producto inventado - Azul", "");
  const r = leer([TITULOS, UNO, viejo, sinProducto].join("\n"));
  assert.deepEqual([r.pedidos.length, r.viejos, r.descartados], [1, 1, ["#CS90003"]]);
});

test("avisa si no es el archivo de pedidos o si pasó por Excel", () => {
  const error = (t: string) => (leerPedidosCsv(t, AHORA) as { error?: string }).error ?? "";
  assert.match(error("a,b\n1,2"), /no es el de pedidos/);
  assert.match(error(TITULOS), /ningún pedido/);
  assert.match(error([TITULOS, UNO.replace("'+507 6000-0000", "5.0760E+10")].join("\n")), /Excel/);
  assert.match(error([TITULOS, UNO.replace("2026-12-27 21:30:00 -0500", "27/12/2026 21:30")].join("\n")), /Excel/);
});

test("el servidor no acepta pedidos de otra tienda, demasiados ni con otra forma", () => {
  const { pedidos } = leer([TITULOS, UNO].join("\n"));
  const error = (p: unknown, letras: string | null = "CS") => (ordenesDeCsv("ClickSi", p, letras, AHORA) as { error?: string }).error ?? "";
  assert.match(error([{ ...pedidos[0], name: "#3587" }]), /no parece de ClickSi/);
  assert.equal(error([{ ...pedidos[0], name: "#3587" }], null), "", "un cliente sin pedidos todavía no tiene letras que comparar");
  assert.match(error([{ ...pedidos[0], name: "<b>x</b>" }]), /no se pudo leer/);
  assert.match(error([{ ...pedidos[0], created_at: "2020-01-01T00:00:00Z" }]), /no se pudo leer/);
  assert.match(error(Array.from({ length: 51 }, () => pedidos[0])), /otra forma/);
  assert.match(error("x"), /otra forma/);
  assert.equal(letrasDePedido("#cs123"), "CS");
  assert.equal(letrasDePedido("#1514"), "");
  assert.equal(momentoCsv("2026-12-27 21:30:00 -0500"), "2026-12-28T02:30:00.000Z");
});
