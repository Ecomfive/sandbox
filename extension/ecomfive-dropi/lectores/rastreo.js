// «Ecomfive · Dropi» 0.11.1 (19 dic 2026, pedido de Hernán): lee el rastreo de una guía de Costa Rica en la página de la transportadora (Wyn, Moovin, Puerta a Puerta), dentro de
// su propia pestaña, como lo haría una persona: Wyn con la misma consulta que hace su página, Moovin llenando su formulario (guía y apellido) y Puerta a Puerta leyendo el historial
// que muestra. Si la página pide una verificación (captcha), no la toca: avisa para que la pase una persona. Solo lee. Devuelve solo lo operativo (estados y fechas): nada del
// teléfono ni el correo del cliente.
window.__ecoRastrear = async function (empresa, guia, apellidos) {
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const texto = () => (document.body ? document.body.innerText || "" : "");
  // Solo cuenta una verificación que se VE (0.11.1, 19 dic 2026): Moovin carga un reCAPTCHA invisible en todas sus páginas y eso no es un captcha que haya que pasar.
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 60 && r.height > 60 && st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity || 1) > 0.1;
  };
  const pideVerificacion = () =>
    [...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare"], #challenge-form, .cf-turnstile, .h-captcha')].some(
      (el) => !/size=invisible/.test(el.getAttribute("src") || "") && visible(el),
    ) || /just a moment|verify you are human|verifica que eres humano|no soy un robot|i'?m not a robot|completa el captcha|resuelve el captcha/i.test(`${document.title} ${texto().slice(0, 3000)}`);
  const verificacion = (nombre) => ({ verificacion: true, motivo: `La página de ${nombre} pide una verificación (captcha).` });

  if (empresa === "wyn") {
    for (let i = 0; i < 3; i++) {
      if (pideVerificacion()) return verificacion("Wyn");
      try {
        const r = await fetch("/api/tracking", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingNumber: guia, language: "es", country: "Costa Rica" }) });
        // 403/429 sin nada en pantalla: Wyn limita las consultas seguidas (0.11.1). No es un captcha: hay que esperar unos minutos.
        if (r.status === 403 || r.status === 429) return pideVerificacion() ? verificacion("Wyn") : { limite: true, motivo: "Wyn está frenando las consultas por muchas seguidas: hay que esperar unos minutos." };
        const j = await r.json().catch(() => null);
        if (!j) {
          await esperar(2000);
          continue;
        }
        if (!j.data) return { noEncontrada: true, motivo: "Wyn no encuentra esa guía." };
        const d = j.data;
        return {
          ok: true,
          datos: {
            data: {
              status: d.status,
              statusStepName: d.statusStepName,
              lastEventDescription: d.lastEventDescription,
              estimatedDelivery: d.estimatedDelivery,
              events: (Array.isArray(d.events) ? d.events : []).slice(0, 100).map((e) => ({ status: e.status, date: e.date, time: e.time, description: e.description, code: e.code })),
            },
          },
        };
      } catch {
        await esperar(2000);
      }
    }
    return { error: "Wyn no respondió." };
  }

  if (empresa === "pap") {
    // Con una guía que no existe la página no dice nada: se espera unos 20 segundos.
    for (let i = 0; i < 20; i++) {
      const t = texto();
      if (/Historial del paquete/i.test(t) && / - \d{1,2} de [a-záéíóú]+ de \d{4}/i.test(t))
        return { ok: true, datos: { lineas: t.split("\n").map((s) => s.trim()).filter((s) => s && s.length < 300).slice(0, 200) } };
      if (/no (se )?(ha )?encontr|no existe|sin resultados|no hay informaci/i.test(t)) return { noEncontrada: true, motivo: "Puerta a Puerta no encuentra esa guía." };
      if (pideVerificacion()) return verificacion("Puerta a Puerta");
      await esperar(1000);
    }
    return { noEncontrada: true, motivo: "La página de Puerta a Puerta no mostró el historial de esa guía." };
  }

  if (empresa === "moovin") {
    // La página consulta con una acción de su servidor: se escucha su respuesta (el JSON con `listStatus`) y se llena el formulario como una persona.
    // Se espera a que la página termine de arrancar: un valor puesto antes se pierde.
    await esperar(1500);
    if (!window.__ecoMoovin) {
      window.__ecoMoovin = [];
      const original = window.fetch;
      window.fetch = async function (...a) {
        const r = await original.apply(this, a);
        try {
          r.clone()
            .text()
            .then((t) => {
              if (t.includes('"listStatus"') || /"ok":\s*false/.test(t)) window.__ecoMoovin.push(t);
            })
            .catch(() => null);
        } catch {}
        return r;
      };
    }
    const etiqueta = (i) => `${i.getAttribute("aria-label") || ""} ${i.placeholder || ""} ${i.name || ""} ${i.id || ""} ${(i.labels && i.labels[0] && i.labels[0].textContent) || ""}`;
    const poner = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const leer = (crudo) => {
      for (const linea of crudo.split("\n")) {
        const i = linea.indexOf(":");
        if (i < 0 || !/listStatus|"ok"/.test(linea)) continue;
        try {
          const j = JSON.parse(linea.slice(i + 1));
          if (j && typeof j === "object" && "ok" in j) return j;
        } catch {}
      }
      return null;
    };
    const lista = (Array.isArray(apellidos) ? apellidos : []).filter((a) => typeof a === "string" && a.trim()).slice(0, 3);
    if (!lista.length) return { noEncontrada: true, motivo: "Moovin pide el apellido de quien recibe y el pedido no tiene nombre." };
    let probados = [];
    for (const apellido of lista) {
      let campoGuia = null;
      let campoApellido = null;
      for (let i = 0; i < 20 && !(campoGuia && campoApellido); i++) {
        const inputs = [...document.querySelectorAll("input")].filter((x) => x.type !== "hidden");
        campoGuia = inputs.find((x) => /gu[ií]a|idPackage|tracking/i.test(etiqueta(x))) || null;
        campoApellido = inputs.find((x) => /apellido|lastName/i.test(etiqueta(x))) || null;
        if (!(campoGuia && campoApellido)) {
          if (pideVerificacion()) return verificacion("Moovin");
          await esperar(500);
        }
      }
      if (!campoGuia || !campoApellido) return { error: "No se encontró el formulario de rastreo de Moovin (¿cambió la página?)." };
      window.__ecoMoovin.length = 0;
      poner(campoGuia, guia);
      poner(campoApellido, apellido.trim());
      const form = campoGuia.form || campoApellido.form;
      const boton = (form && form.querySelector('button[type="submit"], button:not([type])')) || [...document.querySelectorAll("button")].find((b) => /rastrear/i.test(b.textContent || ""));
      if (boton) boton.click();
      else if (form) form.requestSubmit();
      probados.push(apellido);
      let respuesta = null;
      for (let i = 0; i < 30 && !respuesta; i++) {
        await esperar(500);
        for (const crudo of window.__ecoMoovin) {
          const j = leer(crudo);
          if (j) respuesta = j;
        }
        if (!respuesta && i > 16 && pideVerificacion()) return verificacion("Moovin");
      }
      if (respuesta && respuesta.ok && respuesta.data) {
        const d = respuesta.data;
        const p = d.pointDelivery || {};
        return {
          ok: true,
          datos: {
            data: {
              status: d.status,
              listStatus: (Array.isArray(d.listStatus) ? d.listStatus : []).slice(0, 100).map((e) => ({ date: e.date, status: e.status, title: e.title, description: e.description })),
              destino: { provincia: p.province || null, canton: p.canton || null, distrito: p.district || null },
            },
          },
        };
      }
      if (!respuesta) return { error: "Moovin no respondió a la búsqueda." };
    }
    return { noEncontrada: true, motivo: `Moovin no encuentra esa guía con el apellido ${probados.join(" ni ")}.` };
  }
  return { error: "Transportadora desconocida." };
};
