import assert from "node:assert/strict";
import test from "node:test";
import {
  ajustesGuardados,
  conceptoDeFila,
  fechaPagoDe,
  finSemanaPago,
  inicioSemanaPago,
  leerAjuste,
  numeroRecibo,
  propinaDeFila,
  resumenSemana,
  sinTiendaDe,
  textoExtras,
  tarifaCompartida,
  semanaEnLetras,
  totalesSemana,
  type FilaEnvio,
} from "./control-envios";

test("la semana de pago va de jueves a miércoles y se paga el jueves siguiente", () => {
  assert.equal(inicioSemanaPago("2026-11-19"), "2026-11-19"); // jueves
  assert.equal(inicioSemanaPago("2026-11-25"), "2026-11-19"); // miércoles
  assert.equal(inicioSemanaPago("2026-11-23"), "2026-11-19"); // lunes
  assert.equal(inicioSemanaPago("2026-11-26"), "2026-11-26");
  assert.equal(finSemanaPago("2026-11-19"), "2026-11-25");
  assert.equal(fechaPagoDe("2026-11-19"), "2026-11-26");
  assert.equal(semanaEnLetras("2026-11-19"), "del 19 al 25 de noviembre de 2026");
  assert.equal(semanaEnLetras("2026-11-26"), "del 26 de noviembre al 2 de diciembre de 2026");
  assert.equal(semanaEnLetras("2026-12-31"), "del 31 de diciembre de 2026 al 6 de enero de 2027");
});

const f = (o: Partial<FilaEnvio>): FilaEnvio => ({ courier: "JULY CALLE", tienda: "OFERFY", estado: "ENTREGADO", formaPago: "EFECTIVO", comprobantes: 0, dia: "2026-11-19", ...o });

test("qué se paga: entregas, fallidos con evidencia, cambios, complementos y retiros; no pospuestos, fallidos sin foto ni lo que sigue en ruta", () => {
  assert.equal(conceptoDeFila(f({})), "entrega");
  assert.equal(conceptoDeFila(f({ estado: "POSPUESTO" })), null);
  assert.equal(conceptoDeFila(f({ estado: "RECOLECTADO" })), null);
  assert.equal(conceptoDeFila(f({ estado: "FALLIDO" })), null);
  assert.equal(conceptoDeFila(f({ estado: "FALLIDO", comprobantes: 2 })), "fallido");
  assert.equal(conceptoDeFila(f({ formaPago: "CAMBIO" })), "cambio");
  assert.equal(conceptoDeFila(f({ formaPago: "COMPLEMENTO" })), "cambio");
  assert.equal(conceptoDeFila(f({ formaPago: "RETIRO" })), "retiro");
  assert.equal(conceptoDeFila(f({ formaPago: "MiPOS." })), "entrega");
});

test("resumen de la semana: tarifas de cada delivery, sus tableros juntos, tiendas de Oceans, ClickSi aparte, propinas y ajustes", () => {
  const filas = [
    f({}),
    f({ tienda: "KENKU", dia: "2026-11-20" }),
    f({ tienda: "CLICKSI" }),
    f({ formaPago: "CAMBIO", dia: "2026-11-21" }),
    f({ formaPago: "RETIRO", tienda: "NUVO", dia: "2026-11-21" }),
    f({ estado: "FALLIDO", comprobantes: 1, dia: "2026-11-21" }),
    f({ estado: "FALLIDO", dia: "2026-11-21" }),
    f({ estado: "POSPUESTO" }),
    f({ estado: "RECOLECTADO" }),
    f({ courier: "DEIMIBEL CIUDAD" }),
    f({ courier: "DEIMIBEL  ZONA 5", tienda: "NUVO", formaPago: "COMPLEMENTO" }),
    f({ courier: "GILBERTO PARRA" }),
    f({ courier: "USUARIO DE PRUEBA" }),
  ];
  const r = resumenSemana(
    filas,
    [
      { id: "j", nombre: "July Calle", couriers: ["JULY CALLE"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } },
      { id: "d", nombre: "Deimibel Ávila", couriers: ["DEIMIBEL CIUDAD", "DEIMIBEL ZONA 5"], tarifas: { entrega: 5, cambio: 2.5, fueraRuta: 5 } },
      { id: "a", nombre: "Andrés Álvarez", couriers: ["ANDRÉS ÁLVAREZ"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } },
      { id: "p", nombre: "Usuario de prueba", couriers: ["USUARIO DE PRUEBA"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } },
    ],
    (id) =>
      id === "j"
        ? [
            { tipo: "propina", monto: 5, motivo: "Propina" },
            { tipo: "ajuste", monto: 15, motivo: "Reconocimiento" },
            { tipo: "ajuste", monto: -5, motivo: "Préstamo" },
          ]
        : [],
  );
  const july = r.find((x) => x.deliveryId === "j")!;
  assert.equal(july.asignados, 9);
  assert.equal(july.entregados, 3);
  assert.equal(july.cambios, 1);
  assert.equal(july.retiros, 1);
  assert.equal(july.fallidos, 1);
  assert.equal(july.fallidosSinEvidencia, 1);
  assert.equal(july.pospuestos, 1);
  assert.equal(july.enRuta, 1);
  // Oferfy: entrega 3.65 + cambio 2 + fallido 3.65; Kenku 3.65; Nuvo: retiro 2; ClickSi 3.65 aparte.
  assert.deepEqual(july.porTienda, { OFERFY: 9.3, KENKU: 3.65, NUVO: 2 });
  assert.equal(july.clicksi, 3.65);
  assert.equal(july.propinas, 5);
  assert.equal(july.ajustes, 10);
  assert.equal(july.totalOceans, 29.95);
  assert.deepEqual(
    july.dias.map((d) => [d.dia, d.asignados, d.entregados, d.cambios, d.fallidos, d.retiros, d.pago]),
    [
      ["2026-11-19", 4, 2, 0, 0, 0, 7.3],
      ["2026-11-20", 1, 1, 0, 0, 0, 3.65],
      ["2026-11-21", 4, 0, 1, 1, 1, 7.65],
    ],
  );
  assert.deepEqual(
    july.lineas.map((l) => [l.texto, l.cantidad, l.total]),
    [
      ["entregas", 3, 10.95],
      ["fallido con evidencia", 1, 3.65],
      ["cambio o complemento", 1, 2],
      ["retiro", 1, 2],
    ],
  );
  const deimibel = r.find((x) => x.deliveryId === "d")!;
  assert.equal(deimibel.entregados, 1);
  assert.equal(deimibel.cambios, 1);
  assert.equal(deimibel.totalOceans, 7.5);
  // Un solo pago, con el detalle de cada ficha.
  assert.deepEqual(
    deimibel.fichas!.map((x) => [x.titulo, x.asignados, x.total]),
    [
      ["Ciudad", 1, 5],
      ["Zona 5", 1, 2.5],
    ],
  );
  assert.deepEqual(july.fichas, []);
  // Un delivery registrado sin pedidos igual sale (para anotarle propinas); uno sin registrar sale aparte, con las tarifas de siempre.
  assert.equal(r.find((x) => x.deliveryId === "a")!.asignados, 0);
  const suelto = r.find((x) => x.deliveryId === null)!;
  assert.equal(suelto.nombre, "GILBERTO PARRA");
  assert.equal(suelto.totalOceans, 3.65);
  // El de prueba va al final y no suma en los totales.
  assert.equal(r.at(-1)!.deliveryId, "p");
  const t = totalesSemana(r);
  assert.equal(t.totalOceans, 29.95 + 7.5 + 3.65);
  assert.equal(t.clicksi, 3.65);
  assert.equal(t.entregados, 3 + 1 + 1);
});

test("propinas y ajustes escritos a mano", () => {
  assert.deepEqual(leerAjuste("ajuste", "-50", "Descuento del préstamo"), { tipo: "ajuste", monto: -50, motivo: "Descuento del préstamo" });
  assert.deepEqual(leerAjuste("ajuste", "$15,5", "Reconocimiento por venta"), { tipo: "ajuste", monto: 15.5, motivo: "Reconocimiento por venta" });
  assert.deepEqual(leerAjuste("propina", "3", ""), { tipo: "propina", monto: 3, motivo: "Propina" });
  assert.equal(leerAjuste("propina", "-3", "x"), null);
  assert.equal(leerAjuste("ajuste", "0", "Nada"), null);
  assert.equal(leerAjuste("ajuste", "10", ""), null);
  assert.equal(leerAjuste("otro", "10", "x"), null);
  assert.deepEqual(ajustesGuardados([{ tipo: "propina", monto: 2, motivo: "Propina" }, { monto: 1, motivo: "Viejo sin tipo" }, null, "x"]), [
    { tipo: "propina", monto: 2, motivo: "Propina" },
    { tipo: "ajuste", monto: 1, motivo: "Viejo sin tipo" },
  ]);
});

test("número del recibo", () => {
  assert.equal(numeroRecibo("2026-11-19", "Aníbal Pérez"), "ENV-20261119-ANIBAL-PEREZ");
});

test("28 dic 2026: fuera de ruta, entregas compartidas repartidas por tienda y propinas de Envíos Delivery", () => {
  assert.equal(conceptoDeFila(f({ turno: "FUERA DE RUTA" })), "fuera_ruta");
  assert.equal(conceptoDeFila(f({ comentario: "Fuera de ruta brisas norte" })), "fuera_ruta");
  assert.equal(conceptoDeFila(f({ partes: ["KENKU", "NUVO"] })), "compartida");
  assert.equal(conceptoDeFila(f({ partes: ["KENKU", "NUVO"], formaPago: "CAMBIO" })), "cambio");
  assert.equal(tarifaCompartida({ entrega: 3.65, cambio: 2, fueraRuta: 4 }, 2), 1.83);
  assert.equal(tarifaCompartida({ entrega: 3.65, cambio: 2, fueraRuta: 4 }, 3), 1.22);
  assert.equal(tarifaCompartida({ entrega: 5, cambio: 2.5, fueraRuta: 5 }, 3), 1.67);
  assert.equal(propinaDeFila(f({ comentario: "$2 PROPINA" })), 2);
  assert.equal(propinaDeFila(f({ comentario: "$2.51 PROPINAa" })), 2.51);
  assert.equal(propinaDeFila(f({ comentario: "pagó con 50 · PROPINA $3" })), 3);
  assert.equal(propinaDeFila(f({ comentario: "$2 PROPINA", estado: "POSPUESTO" })), 0);
  assert.equal(propinaDeFila(f({ turno: "PROPINAS", comentario: "le dio propina" })), null);
  assert.equal(propinaDeFila(f({ comentario: "sin nada" })), 0);

  const ds = [
    { id: "a", nombre: "Aníbal Pérez", couriers: ["ANIBAL PEREZ"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } },
    { id: "d", nombre: "Deimibel Ávila", couriers: ["DEIMIBEL CIUDAD"], tarifas: { entrega: 5, cambio: 2.5, fueraRuta: 5 } },
  ];
  const [a, d] = ["a", "d"].map((id) =>
    resumenSemana(
      [
        f({ courier: "ANIBAL PEREZ", tienda: "KENKU", partes: ["KENKU", "NUVO"], comentario: "$2.20 PROPINA" }),
        f({ courier: "ANIBAL PEREZ", tienda: "CLICKSI", partes: ["CLICKSI", "KENKU"] }),
        f({ courier: "ANIBAL PEREZ", tienda: "KENKU", turno: "FUERA DE RUTA" }),
        f({ courier: "ANIBAL PEREZ", tienda: "CLICKSI", comentario: "$1 PROPINA" }),
        f({ courier: "ANIBAL PEREZ", turno: "PROPINAS" }),
        f({ courier: "DEIMIBEL CIUDAD", tienda: "OFERFY", partes: ["OFERFY", "OFERFY", "CLICKSI"] }),
        f({ courier: "DEIMIBEL CIUDAD", turno: "FUERA DE RUTA" }),
      ],
      ds,
    ).find((r) => r.deliveryId === id)!,
  );
  // Aníbal: 2 compartidas (4 pedidos: $1.83 y $1.82 cada una, al centavo), 1 fuera de ruta ($4), 2 entregas ($3.65), propinas $2.20 (Kenku) y $1 (ClickSi).
  assert.equal(a.compartidas, 4);
  assert.equal(a.fueraRuta, 1);
  assert.equal(a.entregados, 2);
  // La propina de Kenku ($2.20) va dentro de Kenku desde el 31 dic 2026; el total es el mismo.
  assert.deepEqual(a.porTienda, { KENKU: 9.85, NUVO: 1.82, OFERFY: 3.65 });
  assert.deepEqual(a.extras, { KENKU: { propinas: 2.2, ajustes: 0 }, CLICKSI: { propinas: 1, ajustes: 0 } });
  assert.equal(a.clicksi, 6.48);
  assert.equal(a.propinasMonday, 3.2);
  assert.equal(a.propinas, 2.2);
  assert.equal(a.propinasSinMonto, 1);
  assert.equal(a.totalOceans, 15.32);
  assert.equal(a.dias[0].pago, r2(15.32 + 6.48));
  assert.equal(a.lineas.find((l) => l.concepto === "compartida")!.total, 7.3);
  // Deimibel: compartida de 3 ($1.67, $1.67 y $1.66), fuera de ruta $5.
  assert.deepEqual(d.porTienda, { OFERFY: 8.34 });
  assert.equal(d.clicksi, 1.66);
});

const r2 = (n: number) => Math.round(n * 100) / 100;

test("29 dic 2026: el envío se reparte al centavo y un fallido de varios pedidos se divide entre todos", () => {
  const ds = [{ id: "a", nombre: "Aníbal", couriers: ["ANIBAL PEREZ"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } }];
  const [a] = resumenSemana([f({ courier: "ANIBAL PEREZ", tienda: "OFERFY", estado: "FALLIDO", comprobantes: 3, partes: ["OFERFY", "NUVO"] })], ds);
  assert.deepEqual(a.porTienda, { OFERFY: 1.83, NUVO: 1.82 });
  assert.equal(a.fallidos, 1);
  assert.equal(a.totalOceans, 3.65);
});

test("31 dic 2026: la propina y el ajuste suman dentro de su tienda; en ClickSi los paga ClickSi; sin tienda van aparte", () => {
  const d = { id: "j", nombre: "July Calle", couriers: ["JULY CALLE"], tarifas: { entrega: 3.65, cambio: 2, fueraRuta: 4 } };
  const [r] = resumenSemana([f({}), f({ tienda: "CLICKSI" })], [d], () => [
    { tipo: "propina", monto: 2, motivo: "Propina", tienda: "OFERFY" },
    { tipo: "ajuste", monto: -12, motivo: "Paquete perdido", tienda: "KENKU" },
    { tipo: "propina", monto: 1, motivo: "Propina", tienda: "CLICKSI" },
    { tipo: "ajuste", monto: 5, motivo: "De antes, sin tienda" },
  ]);
  assert.deepEqual(r.porTienda, { OFERFY: 5.65, KENKU: -12 });
  assert.equal(r.clicksi, 4.65);
  assert.equal(r.sinTienda, 5);
  assert.equal(sinTiendaDe(r), 5);
  assert.equal(r.propinas, 2);
  assert.equal(r.ajustes, -7);
  // Lo que paga Oceans es la suma de lo que se ve: sus tiendas más lo que no tiene tienda.
  assert.equal(r.totalOceans, -1.35);
  assert.equal(textoExtras(r.extras!.OFERFY), "incluye $2.00 de propinas");
  assert.equal(textoExtras(r.extras!.KENKU), "incluye −$12.00 de ajustes");
  assert.equal(textoExtras(undefined), "");
  // Lo mandado antes no trae `extras`: sus propinas y ajustes siguen aparte.
  assert.equal(sinTiendaDe({ propinas: 5, ajustes: -2 }), 3);
  assert.deepEqual(leerAjuste("propina", "3", "", " kenku "), { tipo: "propina", monto: 3, motivo: "Propina", tienda: "KENKU" });
  assert.deepEqual(ajustesGuardados([{ tipo: "ajuste", monto: 1, motivo: "x", tienda: "NUVO" }]), [{ tipo: "ajuste", monto: 1, motivo: "x", tienda: "NUVO" }]);
});
