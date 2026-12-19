// «Ecomfive · Dropi» 0.12.0 (19 dic 2026, pedido de Hernán): cambia la dirección de UN pedido de Costa Rica en Drop (app.soydrop.com), en su pestaña, con la sesión de
// DROPSHIPPER de la tienda que la persona abrió ahí, como lo haría ella: la extensión ya dejó la página con el pedido filtrado por su número de Shopify; aquí se abre el
// pedido, «Editar», se eligen provincia, cantón y distrito de las listas de Drop, se escribe la dirección, «Guardar edición» y se vuelve a abrir para revisar que quedó.
// No toca nada más del pedido (nombre, teléfono, productos, paquetera) y nunca confirma ni cancela. Devuelve { ok } | { noEsta } | { error }.
window.__ecoDireccionDrop = async function (c) {
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const n = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const texto = (el) => (el ? el.textContent || "" : "").replace(/\s+/g, " ").trim();
  const dialogo = () => [...document.querySelectorAll("[role=dialog]")].pop() || null;
  const boton = (raiz, nombre) => (raiz ? [...raiz.querySelectorAll("button")].find((b) => texto(b) === nombre) : null) || null;
  async function hasta(fn, ms, cada = 250) {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      const v = fn();
      if (v) return v;
      await esperar(cada);
    }
    return null;
  }

  // 1) La fila del pedido (el filtro de Drop busca por parte del número: se exige el número exacto en su celda).
  const fila = await hasta(() => {
    if (/no se encontraron ordenes/.test(n(document.body.innerText))) return "nada";
    return [...document.querySelectorAll("table tbody tr")].find((tr) => [...tr.querySelectorAll("td")].some((td) => n(texto(td)).replace(/[^a-z0-9]/g, "") === n(c.numero).replace(/[^a-z0-9]/g, ""))) || null;
  }, 20000);
  if (!fila || fila === "nada") return { noEsta: true };

  // 2) El detalle (la primera celda, la del número de Drop, lo abre).
  (fila.querySelector("td") || fila).click();
  const detalle = await hasta(() => {
    const d = dialogo();
    return d && /orden #/i.test(texto(d)) ? d : null;
  }, 10000);
  if (!detalle) return { error: `Drop no abrió el pedido ${c.numero}.` };
  const editar = boton(detalle, "Editar");
  if (!editar) {
    const estado = [...detalle.querySelectorAll("span,div")].map(texto).find((t) => /registrad|despachad|entregad|cancelad|confirmad|en ruta|novedad/i.test(t) && t.length < 40);
    return { error: `Drop ya no deja cambiar la dirección de ${c.numero}${estado ? `: el pedido está «${estado}»` : ""}. Cámbiala con la paquetera o con Drop.` };
  }
  editar.click();
  const form = await hasta(() => {
    const d = dialogo();
    return d && boton(d, "Guardar edición") ? d : null;
  }, 10000);
  if (!form) return { error: "Drop no abrió «Editar orden»." };

  const control = (etiqueta) => {
    const l = [...form.querySelectorAll("label")].find((x) => n(texto(x)).replace(/\*/g, "").trim() === n(etiqueta));
    return l ? (l.htmlFor ? document.getElementById(l.htmlFor) : l.parentElement && l.parentElement.querySelector("input,textarea,button")) : null;
  };

  // 3) Provincia, cantón y distrito: cada uno abre su lista (cmdk) y se elige la opción con el nombre exacto.
  async function elegir(etiqueta, valor) {
    const b = control(etiqueta);
    if (!b) throw new Error(`Drop no tiene el campo «${etiqueta}».`);
    if (n(texto(b)) === n(valor)) return;
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    b.click();
    const opcion = await hasta(() => [...document.querySelectorAll("[role=option]")].find((o) => n(texto(o)) === n(valor)) || null, 5000);
    if (!opcion) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      throw new Error(`Drop no tiene «${valor}» en ${etiqueta}: la lista del sistema hay que ponerla al día.`);
    }
    opcion.click();
    const ok = await hasta(() => n(texto(control(etiqueta))) === n(valor), 4000);
    if (!ok) throw new Error(`Drop no tomó «${valor}» en ${etiqueta}.`);
    await esperar(400);
  }
  try {
    await elegir("Provincia", c.provincia);
    await elegir("Cantón", c.canton);
    if (c.distrito) await elegir("Distrito", c.distrito);
  } catch (e) {
    boton(form, "Cancelar") && boton(form, "Cancelar").click();
    return { error: String((e && e.message) || e) };
  }

  // 4) La dirección exacta (el campo es de React: se usa su «setter» y el evento de escritura).
  const campo = control("Dirección");
  if (!campo || !("value" in campo)) {
    boton(form, "Cancelar") && boton(form, "Cancelar").click();
    return { error: "Drop no tiene el campo «Dirección»." };
  }
  const proto = campo.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(campo, c.direccion);
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  campo.dispatchEvent(new Event("change", { bubbles: true }));
  await esperar(300);

  // 5) Guardar y esperar a que el formulario se cierre; si Drop marca un error, se devuelve tal cual.
  boton(form, "Guardar edición").click();
  const resultado = await hasta(() => {
    const d = dialogo();
    const abierto = d && boton(d, "Guardar edición");
    const mensajes = [...document.querySelectorAll("[data-slot=form-message], [role=alert], [data-sonner-toast][data-type=error], li[data-type=error]")].map(texto).filter(Boolean);
    if (abierto && mensajes.length) return { error: `Drop no guardó: ${mensajes.join(" · ").slice(0, 300)}` };
    if (!abierto) return { cerrado: true };
    return null;
  }, 20000);
  if (!resultado) {
    const d = dialogo();
    boton(d, "Cancelar") && boton(d, "Cancelar").click();
    return { error: "Drop no terminó de guardar en 20 segundos: revisa el pedido en Drop y reintenta." };
  }
  if (resultado.error) {
    const d = dialogo();
    boton(d, "Cancelar") && boton(d, "Cancelar").click();
    return resultado;
  }

  // 6) Revisión: se vuelve a abrir el pedido y se lee lo que quedó.
  await esperar(1500);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await esperar(600);
  const fila2 = [...document.querySelectorAll("table tbody tr")].find((tr) => tr.contains(fila.querySelector("td")) || n(texto(tr)).includes(n(c.numero))) || fila;
  if (!dialogo()) (fila2.querySelector("td") || fila2).click();
  const visto = await hasta(() => {
    const d = dialogo();
    if (!d || !/orden #/i.test(texto(d))) return null;
    const dato = (et) => {
      const s = [...d.querySelectorAll("span,p,div")].find((x) => x.children.length === 0 && n(texto(x)) === n(et));
      return s && s.nextElementSibling ? texto(s.nextElementSibling) : null;
    };
    const v = { provincia: dato("Provincia"), canton: dato("Cantón"), distrito: dato("Distrito"), direccion: dato("Dirección") };
    return v.provincia || v.direccion ? v : null;
  }, 10000);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  if (!visto) return { ok: true, sinRevisar: true };
  const igual = n(visto.provincia) === n(c.provincia) && n(visto.canton) === n(c.canton) && (!c.distrito || n(visto.distrito) === n(c.distrito)) && n(visto.direccion) === n(c.direccion);
  if (!igual) return { error: `Drop guardó otra cosa: ${[visto.provincia, visto.canton, visto.distrito].filter(Boolean).join(" › ")} · ${visto.direccion || "sin dirección"}.` };
  return { ok: true };
};
