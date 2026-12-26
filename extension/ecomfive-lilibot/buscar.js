// Ecomfive · Lilibot (28 dic 2026): el botón «Abrir chat en Lilibot» de la ficha de un pedido abre la bandeja con el número del cliente en la dirección
// (`#ecomfive-buscar=4121234567`). Esta página lo lee, lo quita de la dirección, escribe el número en el buscador de la bandeja y abre la conversación que salga.
// No lee los mensajes ni manda nada: solo usa el buscador que ya trae Lilibot.
(function () {
  var coincidencia = /[#&]ecomfive-buscar=(\d{7,15})/.exec(location.hash);
  if (!coincidencia || !/\/inbox/.test(location.pathname)) return;
  var numero = coincidencia[1];
  // El teléfono no se queda en la dirección ni en el historial.
  history.replaceState(null, "", location.pathname + location.search);

  function esperar(buscar, maxMs, alTerminar) {
    var inicio = Date.now();
    (function intentar() {
      var r = buscar();
      if (r) return alTerminar(r);
      if (Date.now() - inicio > maxMs) return alTerminar(null);
      setTimeout(intentar, 250);
    })();
  }

  function aviso(texto) {
    var d = document.createElement("div");
    d.setAttribute("role", "status");
    d.textContent = texto;
    d.style.cssText = "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:99999;background:#1f2937;color:#fff;padding:10px 16px;border-radius:8px;font:14px system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.3)";
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 6000);
  }

  esperar(function () { return document.querySelector("#divSearch .search-box") || document.querySelector(".search-box"); }, 15000, function (caja) {
    if (!caja) return aviso("Ecomfive: no encontré el buscador de Lilibot. Busca el número a mano.");
    // Abre el buscador solo si está cerrado (el botón lo abre y lo cierra).
    var panel = document.getElementById("divSearch");
    if (panel && !panel.classList.contains("show")) {
      var boton = document.querySelector('button[data-target="#divSearch"]');
      if (boton) boton.click();
    }
    var poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    poner.call(caja, numero);
    caja.dispatchEvent(new Event("input", { bubbles: true }));
    caja.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: numero.slice(-1) }));
    esperar(function () { return document.querySelectorAll("#chat-user-list a.btn.media").length > 0 ? document.querySelectorAll("#chat-user-list a.btn.media") : null; }, 8000, function (chats) {
      if (!chats) return aviso("Ecomfive: no hay un chat en Lilibot con ese número.");
      chats[0].click();
      if (chats.length > 1) aviso("Ecomfive: hay " + chats.length + " chats con ese número; abrí el primero.");
    });
  });
})();
