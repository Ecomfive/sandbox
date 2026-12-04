import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizarPrivatizaciones, privatizacionesConVentas, productosDeLectura, ventasDroplatam } from "./lectura";

const producto = {
  id: 36798,
  name: "Probioticos Vaginales Femenino Uro",
  type: "SIMPLE",
  sale_price: "129.00",
  suggested_price: 129,
  total_stock: 912,
  private_stock: 40,
  private_product: false,
  created_at: "2026-01-23T21:03:00.000000Z",
  warehouses: [
    { id: 1, name: "Bodega CDMX", stock: 912 },
    { id: 2, name: "Vacía", stock: 0 },
  ],
  gallery: [{ urlS3: "mexico/products/36798/1769202240foto.png", main: true }],
  categories: [{ name: "Salud" }, { name: "Bienestar" }],
  archivado: false,
  detalle_privado: {
    privated_product: false,
    private_product_inventories: [
      { id: 1, user_id: 501, stock: 30, user: { id: 501, name: "Ana", surname: "Pérez", email: "ana@x.mx" } },
      { id: 2, user_id: 501, stock: 10, variation_id: 3, user: { id: 501, name: "Ana", surname: "Pérez" } },
      { id: 3, user_id: 502, stock: 0, user: { id: 502, name: "Sin stock" } },
    ],
  },
};

test("los productos de Droplatam: revisados, sin repetir, con su foto y sus privatizaciones juntas por dropshipper", () => {
  const [p, ...resto] = productosDeLectura([producto, producto, { id: "x", name: "malo" }, { id: 9, name: "" }]);
  assert.equal(resto.length, 0);
  assert.equal(p.dropiId, "36798");
  assert.equal(p.precio, 129);
  assert.equal(p.stock, 912);
  assert.equal(p.stockPrivado, 40);
  assert.deepEqual(p.bodegas, [{ nombre: "Bodega CDMX", stock: 912 }]);
  assert.deepEqual(p.privatizaciones, [{ usuario: 501, nombre: "Ana Pérez", correo: "ana@x.mx", stock: 40 }]);
  assert.equal(p.categoria, "Salud, Bienestar");
  assert.match(p.fotoUrl ?? "", /^https:\/\/.+\/mexico\/products\/36798\/1769202240foto\.png$/);
  assert.equal(p.creado, "2026-01-23T21:03:00.000Z");
  assert.deepEqual(normalizarPrivatizaciones(p.privatizaciones), p.privatizaciones, "se guarda y se lee igual");
});

test("las ventas: por producto y día, y por dropshipper en 30 días (lo cancelado se le carga a quien creó la orden)", () => {
  const M = {
    clases: ["pedido", "cancelada", "devolucion", "entrada"],
    usuarios: { "501": "Ana Pérez", "777": "Operador" },
    movimientos: {
      "36798": [
        [1, 0, 3, "2026-11-20T15:00", 9001, 501, 1, 900, null],
        [2, 1, 1, "2026-11-21T15:00", 9001, 777, 1, 901, null],
        [3, 0, 5, "2026-09-01T15:00", 9002, 501, 1, 896, null],
        [4, 3, 50, "2026-11-22T15:00", null, null, 1, 951, null],
      ],
    },
  } as never;
  const R = { generado: "2026-12-04T18:00:00Z", cabecera: ["id", "nombre", "lista", "privado", "tipo", "stock"], productos: [[36798, "Probioticos", "activo", false, "S", 912]] } as never;
  const v = ventasDroplatam(M, R, "mx");
  assert.deepEqual(
    v.diarias.map((d) => [d.dia, d.salidas, d.devueltas]).sort(),
    [
      ["2026-09-01", 5, 0],
      ["2026-11-20", 3, 0],
      ["2026-11-21", 0, 1],
    ],
  );
  assert.deepEqual(v.porProducto.get("36798"), [{ usuario: 501, nombre: "Ana Pérez", netas30: 2 }]);
  assert.equal(v.dropshippers[0].dropi_usuario_id, 501);
});

test("verificar con dropshipper: privatizado, sin ventas suyas en 30 días y el producto no es nuevo", () => {
  const privs = [
    { usuario: 501, nombre: "Ana", correo: null, stock: 40 },
    { usuario: 502, nombre: "Beto", correo: null, stock: 10 },
  ];
  const ventas = [{ usuario: 501, nombre: "Ana", netas30: 2 }];
  const r = privatizacionesConVentas(privs, ventas, "2026-01-23T00:00:00Z", "2026-12-04", { dias_nuevo: 30 });
  assert.deepEqual(
    r.map((x) => [x.usuario, x.netas30, x.verificar]),
    [
      [501, 2, false],
      [502, 0, true],
    ],
  );
  assert.ok(privatizacionesConVentas(privs, ventas, "2026-11-30T00:00:00Z", "2026-12-04", { dias_nuevo: 30 }).every((x) => !x.verificar), "nuevo: todavía no");
  assert.ok(privatizacionesConVentas(privs, null, null, "2026-12-04", { dias_nuevo: 30 }).every((x) => !x.verificar && x.netas30 === null), "sin ventas leídas no se juzga");
});
