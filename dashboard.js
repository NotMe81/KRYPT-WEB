"use strict";

/* ---------- utilidades ---------- */

const $ = (selector) => document.querySelector(selector);

// Crea elementos con texto plano: un nombre de usuario con HTML dentro nunca se ejecuta.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error("No hay conexión con el servidor. Inténtalo de nuevo.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) location.href = "/";
  if (!res.ok) throw Object.assign(new Error(data.error || "Algo ha fallado. Inténtalo de nuevo."), data);
  return data;
}

const date = (t) => new Date(t * 1000).toLocaleDateString("es-ES");
const dateTime = (t) => new Date(t * 1000).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });

/* ---------- ondas del fondo ---------- */

function startWaves() {
  const LINES = 72, SPEED = 0.55, STEP = 12;     // cantidad de líneas, velocidad y detalle
  const canvas = $("#waves"), ctx = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let width, height, last = 0;

  const draw = (time) => {
    const t = time * SPEED;
    ctx.clearRect(0, 0, width, height);
    ctx.beginPath();
    for (let i = 0; i < LINES; i++) {
      const k = i / (LINES - 1) - 0.5;            // de -0.5 a 0.5
      for (let x = 0; x <= width + STEP; x += STEP) {
        const u = x / Math.max(width, 700);
        // 1.8 reparte las líneas más allá de los bordes: con olas de hasta 0.36 nunca queda hueco.
        // El desfase por línea (k * 7) hace que se junten y se crucen en algunos puntos.
        const wave = 0.28 * Math.sin(u * 5.6 - t + k * 7) + 0.08 * Math.sin(u * 2.7 + t * 0.7 - k * 4);
        const y = height * (0.5 + k * 1.8 + wave);
        if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  };
  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = innerWidth;
    height = innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    ctx.strokeStyle = "#e6dcff";
    ctx.lineWidth = 1;
    draw(last / 1000);
  };
  const frame = (ms) => {                        // el navegador lo pausa solo si la pestaña no se ve
    if (still.matches) return;
    if (ms - last > 30) { last = ms; draw(ms / 1000); }
    requestAnimationFrame(frame);
  };
  addEventListener("resize", resize);
  still.addEventListener("change", () => requestAnimationFrame(frame));
  resize();
  requestAnimationFrame(frame);
}

/* ---------- portada: entrar y crear cuenta ---------- */

function startAccess() {
  const show = (id) => {
    for (const b of document.querySelectorAll("[data-form]")) {
      b.setAttribute("aria-pressed", String(b.dataset.form === id));
      $("#" + b.dataset.form).hidden = b.dataset.form !== id;
    }
    $("#error").hidden = true;
  };
  for (const b of document.querySelectorAll("[data-form]")) b.addEventListener("click", () => show(b.dataset.form));

  const dialog = $("#access");
  $("#open").addEventListener("click", () => dialog.showModal());
  $("#close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("mousedown", (e) => { if (e.target === dialog && e.clientX > dialog.offsetWidth) dialog.close(); });   // clic fuera

  // Muestra un aviso en el recuadro; si se pasa un correo, añade un botón para reenviar la confirmación
  const notify = (text, good, resend) => {
    const box = $("#error");
    box.className = good ? "msg" : "msg bad";
    box.hidden = false;
    box.replaceChildren(text);
    if (resend) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "link";
      b.textContent = "Reenviar correo";
      b.style.marginLeft = ".5rem";
      b.addEventListener("click", async () => {
        b.disabled = true;
        try { await api("/api/resend-verification", { ...resend, lang: curLang() }); b.replaceWith("Correo reenviado."); }
        catch { b.disabled = false; }
      });
      box.append(" ", b);
    }
  };

  for (const form of document.querySelectorAll("form[data-api]")) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const button = form.querySelector("button");
      const data = Object.fromEntries(new FormData(form));
      data.lang = curLang();
      button.disabled = true;
      try {
        const res = await api(form.dataset.api, data);
        if (res && res.verify) {                 // registro con verificación por correo
          form.reset();
          notify(`Te hemos enviado un correo a ${res.email}. Ábrelo para confirmar tu cuenta y luego entra.`, true, { email: res.email, name: "" });
        } else {
          location.href = "/dashboard";
        }
      } catch (err) {
        if (err.need_verify) {                   // login antes de confirmar el correo
          notify(err.message, false, { name: data.name || "", email: "" });
        } else {
          notify(err.message, false);
          if (err.need_code) {
            $("#code-field").hidden = false;
            $("#code-field input").focus();
          }
        }
      } finally {
        button.disabled = false;
      }
    });
  }

  // ¿Has olvidado la contraseña? -> pedir correo de cambio
  const sw = document.querySelector(".switch");
  const forgotForm = $("#forgot-form");
  const openForgot = (on) => {
    $("#login").hidden = on;
    $("#register").hidden = on;
    if (forgotForm) forgotForm.hidden = !on;
    if (sw) sw.hidden = on;
    $("#error").hidden = true;
    if (on && forgotForm) forgotForm.querySelector("input").focus();
  };
  const forgotBtn = $("#forgot");
  if (forgotBtn) forgotBtn.addEventListener("click", () => openForgot(true));
  const forgotBack = $("#forgot-back");
  if (forgotBack) forgotBack.addEventListener("click", () => { openForgot(false); show("login"); });
  if (forgotForm) forgotForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = forgotForm.querySelector("button");
    btn.disabled = true;
    try {
      await api("/api/forgot", { identity: forgotForm.identity.value.trim(), lang: curLang() });
      notify("Si esa cuenta existe, te hemos enviado un correo para cambiar la contraseña.", true);
      forgotForm.reset();
    } catch (err) {
      notify(err.message, false);
    }
    btn.disabled = false;
  });
}

// Página de restablecer contraseña (servida por el backend en /restablecer/<token>)
function startReset() {
  const form = $("#reset-form");
  if (!form) return;
  const msg = $("#reset-msg");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      await api("/api/reset", { token: form.dataset.token, password: form.password.value, lang: curLang() });
      form.hidden = true;
      if (msg) { msg.className = "msg"; msg.hidden = false; msg.textContent = "Contraseña cambiada. Ya puedes iniciar sesión."; }
    } catch (err) {
      if (msg) { msg.className = "msg bad"; msg.hidden = false; msg.textContent = err.message; }
      btn.disabled = false;
    }
  });
}

/* ---------- panel ---------- */

let me;
const STATES = { active: ["Activa", "ok"], expired: ["Caducada", "bad"], disabled: ["Desactivada", "bad"], paused: ["En mantenimiento", "warn"] };

const badge = (text, kind) => h("span", { class: "badge " + kind }, text);
const small = (...text) => h("small", {}, ...text);
const item = (...children) => h("div", { class: "item" }, ...children);
const code = (text) => h("code", {}, text);

function box(title, subtitle, side, ...rows) {
  return h("section", { class: "box" },
    h("header", {}, h("div", {}, h("h2", {}, title), subtitle && h("p", {}, subtitle)), side), ...rows);
}

function notice(text, bad = false) {
  const el = $("#notice");
  el.textContent = text;
  el.className = bad ? "msg bad" : "msg";
  el.hidden = !text;
  if (text) el.scrollIntoView({ block: "nearest" });
}

// Botón que llama al servidor y vuelve a pintar. `run` puede devolver el aviso que se enseña.
function action(label, kind, run, props = {}) {
  return h("button", { type: "button", class: kind, ...props, onclick: async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const text = await run();
      if (text !== undefined) { await render(); notice(text); }
    } catch (err) {
      notice(err.message, true);
    }
    button.disabled = false;
  } }, label);
}

function form(button, send, ...fields) {
  return h("form", { class: "stack pad", onsubmit: async (e) => {
    e.preventDefault();
    const submit = e.currentTarget.querySelector("button");
    submit.disabled = true;
    try {
      const text = await send(Object.fromEntries(new FormData(e.target)));
      await render();
      notice(text);
    } catch (err) {
      notice(err.message, true);
    }
    submit.disabled = false;
  } }, ...fields, h("button", {}, button));
}

const input = (label, props) => h("label", {}, label, h("input", { required: true, ...props }));

// Selector usuario / administrador. Guarda el valor en un input oculto que lee el formulario.
function roleField(isAdmin) {
  let value = !!isAdmin;
  const hidden = h("input", { type: "hidden", name: "admin", value: value ? "1" : "" });
  const usr = h("button", { type: "button" }, "Usuario");
  const adm = h("button", { type: "button" }, "Administrador");
  const paint = () => { hidden.value = value ? "1" : ""; usr.setAttribute("aria-pressed", String(!value)); adm.setAttribute("aria-pressed", String(value)); };
  usr.onclick = () => { value = false; paint(); };
  adm.onclick = () => { value = true; paint(); };
  paint();
  return h("label", {}, "Rol", h("div", { class: "seg" }, usr, adm), hidden);
}

const daysLeft = (l) => Math.ceil((l.expires_at - Date.now() / 1000) / 86400);
const daysText = (l) => daysLeft(l) === 1 ? "1 día" : `${daysLeft(l)} días`;

function timeLeft(l) {
  if (l.state === "expired") return "Caducó el " + date(l.expires_at);
  if (l.state === "disabled") return l.expires_at ? "Terminaba el " + date(l.expires_at) : "Era permanente";
  if (l.expires_at === null) return "Sin caducidad";
  if (l.state === "paused") return `${daysText(l)} congelados`;
  return `${daysLeft(l) === 1 ? "Queda" : "Quedan"} ${daysText(l)}, renueva el ${date(l.expires_at)}`;
}

// Los días que quedan y cuándo renovar, en grande
function countdown(l) {
  const stat = (label, value, kind = "") => h("div", {}, h("span", {}, label), h("strong", { class: kind }, value));
  if (l.state === "disabled") return item("Tu licencia está desactivada. Escribe al administrador por Discord.");
  if (l.state === "expired") return h("div", { class: "stats" }, stat("Caducó el", date(l.expires_at), "bad"), stat("Para renovar", "Canjea otra key"));
  if (l.expires_at === null) return h("div", { class: "stats" }, stat("Te quedan", "Sin límite"), stat("Renovación", "No hace falta"));
  const left = stat(daysLeft(l) === 1 ? "Te queda" : "Te quedan", daysText(l), l.state === "active" && daysLeft(l) <= 7 ? "warn" : "");
  return h("div", { class: "stats" }, left, l.state === "paused" ? stat("Estamos mejorándolo", "No pierdes días") : stat("Tienes que renovar el", date(l.expires_at)));
}

// Una tarjeta por producto, con su key. El SID es el mismo para todos y va al lado de la primera key.
// Se pone una vez: para cambiarlo hay que pedírselo al administrador.
function licenseBox(l, index) {
  const keyText = code("•••••-•••••-•••••-•••••-•••••");
  const plan = (me.plans.find((p) => p.id === l.plan) || { name: "Personalizado" }).name;
  const sid = me.sid
    ? h("div", {}, h("strong", {}, "SID"), code(me.sid), me.sid_alert && badge("No coincide", "bad"),
        small(me.sid_alert ? "El programa se ha abierto en otro Windows. Si has formateado, avisa al administrador por Discord." : "Si formateas, avisa al administrador por Discord."))
    : form("Guardar SID", async (d) => { await api("/api/sid", d); return "SID guardado. Ya puedes abrir el programa con tu key."; }, sidInput());
  return box(l.product, "Plan: " + plan, badge(...STATES[l.state]), countdown(l),
    h("div", { class: "pair" },
      h("div", {}, h("strong", {}, "Key"), keyText,
        action("Mostrar key", "quiet", async () => { keyText.textContent = (await api("/api/key", { product_id: l.product_id })).key; })),
      index === 0 && sid));
}

const noLicense = () => box("Mis licencias", "Canjea una key para activar tu primer producto.",
  h("a", { class: "button", href: "#suscripcion" }, "Canjear key"));

// Una sola tarjeta: canjear, el tiempo que queda de cada producto y el Discord
function subscriptionBox() {
  const redeem = form("Canjear", async (d) => `Key canjeada. ${(await api("/api/redeem", d)).product} está en tu cuenta.`,
    h("div", { class: "pair" }, input("Key", { name: "key", class: "key", maxlength: 64, autocomplete: "off", spellcheck: "false", placeholder: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" }), sidInput()));
  redeem.hidden = true;
  const open = h("button", { type: "button", class: "lilac", "aria-expanded": "false", onclick: () => {
    redeem.hidden = !redeem.hidden;
    open.setAttribute("aria-expanded", String(!redeem.hidden));
    if (!redeem.hidden) redeem.querySelector("input").focus();
  } }, $('aside a[href="#licencias"] svg').cloneNode(true), "Canjear key");
  const n = me.licenses.length;
  const left = (l) => l.state !== "active" ? STATES[l.state] : l.expires_at === null ? ["Sin caducidad", "ok"]
    : [`${daysLeft(l) === 1 ? "Queda" : "Quedan"} ${daysText(l)}`, daysLeft(l) <= 7 ? "warn" : "ok"];
  const detail = (l) => l.expires_at === null ? "No hace falta renovar" : l.state === "paused" ? timeLeft(l)
    : `${l.state === "expired" ? "Caducó" : "Caduca"} el ${date(l.expires_at)}`;
  return box("Mi suscripción", n === 0 ? "No tienes ninguna licencia en tu cuenta." : n === 1 ? "1 licencia en tu cuenta." : `${n} licencias en tu cuenta.`, open, redeem,
    ...me.licenses.map((l) => item(h("div", {}, h("strong", {}, l.product), small(detail(l))), badge(...left(l)))),
    item("¿Necesitas una key?", h("a", { class: "button quiet", href: "/discord", target: "_blank", rel: "noreferrer" }, "Check on Discord")));
}

const sidInput = () => h("label", {}, "SID",
  h("input", { name: "sid", class: "key", required: true, maxlength: 300, autocomplete: "off", spellcheck: "false", placeholder: "S-1-5-21-..." }),
  small("Abre cmd, escribe ", code("whoami /user"), " y copia el SID."));

function icon(path) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), el = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  el.setAttribute("d", path);
  svg.append(el);
  return svg;
}

const TABS = [
  ["ajustes", "Perfil", "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5 20.500c.5-4.200 3.300-6 7-6s6.500 1.800 7 6"],
  ["suscripcion", "Suscripción", "M5 6h14a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 18H5a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 5 6M3.500 10h17"],
  ["seguridad", "Seguridad", "M12 3.500 19 6v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6zM9 12l2 2 4-4"],
  ["sesiones", "Sesiones", "M5 5h14a1.500 1.500 0 0 1 1.500 1.500v8A1.500 1.500 0 0 1 19 16H5a1.500 1.500 0 0 1-1.500-1.500v-8A1.500 1.500 0 0 1 5 5M9 20h6M12 16v4"],
];

// Ajustes: las pestañas a la izquierda y su contenido a la derecha
const settings = (title, lead, draw) => ({ title: "Ajustes de la cuenta", lead: "Tu perfil, tu suscripción y la seguridad.", draw: () => [
  h("div", { class: "settings" },
    h("nav", { class: "tabs", "aria-label": "Ajustes" }, TABS.map(([id, label, path]) => h("a", { href: "#" + id }, icon(path), label))),
    h("div", {}, h("div", { class: "section" }, h("h2", {}, title), h("p", {}, lead)), ...draw())),
] });

function setAvatar(el, size) {
  el.classList.toggle("photo", !!me.avatar);
  if (me.avatar) el.replaceChildren(h("img", { src: "data:image/jpeg;base64," + me.avatar, alt: "", width: size, height: size }));
}

function profileBox() {
  const face = h("span", { class: "face" }, [...me.name][0].toUpperCase());
  setAvatar(face, 64);
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", "aria-label": "Cambiar foto", onchange: async () => {
    try {
      const picture = await createImageBitmap(file.files[0]).catch(() => { throw new Error("No se puede abrir esa imagen. Usa PNG, JPG o WebP."); });
      const side = Math.min(picture.width, picture.height), canvas = document.createElement("canvas");
      canvas.width = canvas.height = 160;                // recorta el centro y la reduce antes de enviarla
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#1a142b";
      ctx.fillRect(0, 0, 160, 160);
      ctx.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 160, 160);
      await api("/api/avatar", { image: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] });
      await render();
      notice("Foto cambiada.");
    } catch (err) {
      notice(err.message, true);
    }
  } });
  return box("Tu perfil", "Tu foto y tu nombre en KRYTP.", null,
    h("div", { class: "profile" }, h("label", {}, face, file), h("div", {}, h("strong", {}, me.name), small("Pulsa la foto para cambiarla. PNG, JPG o WebP."))));
}

const productForm = (button, p, send) => form(button, send, h("div", { class: "pair" },
  input("Nombre", { name: "name", maxlength: 60, value: p.name }),
  h("label", {}, "Descripción", h("textarea", { name: "text", rows: 3, maxlength: 50000 }, p.text || ""))));

function productRow(p) {
  const url = `/api/admin/products/${p.id}`;
  const row = item(h("div", { class: "product" }, h("span", { class: "face" }, [...p.name][0].toUpperCase()), h("div", {}, h("strong", {}, p.name), small(p.text))),
    h("div", { class: "product" }, badge(p.online ? "Disponible" : "En mantenimiento", p.online ? "ok" : "warn"),
      p.online ? h("a", { class: "button lilac", href: "/discord", target: "_blank", rel: "noreferrer" }, "Check on Discord")
        : h("button", { type: "button", disabled: true }, "No disponible")));
  if (!me.admin) return row;
  const people = p.holders === 1 ? "1 usuario lo tiene" : `${p.holders} usuarios lo tienen`;
  return h("div", { class: "editable" }, row,
    h("div", { class: "plans" },
      p.online ? action("Desactivar para todos", "quiet", async () => {
        if (!confirm(`¿Desactivar ${p.name}? El programa dejará de abrirse a todos los que lo tienen hasta que lo actives. No pierden días.`)) return;
        await api(url + "/off", {});
        return `${p.name}: desactivado para todos. Sus días están congelados.`;
      }) : action("Activar para todos", "", async () => { await api(url + "/on", {}); return `${p.name}: activado. Todos siguen con la misma key y los mismos días.`; }),
      action("Eliminar", "danger", async () => {
        if (!confirm(`¿Eliminar ${p.name}? ${people}: se borran también sus keys y licencias, y no se puede deshacer.`)) return;
        await api(url + "/delete", {});
        return `${p.name}: eliminado.`;
      }), small(people)),
    h("details", { class: "more" }, h("summary", {}, "Editar"),
      productForm("Guardar", p, async (d) => { await api(url, d); return `${d.name}: cambios guardados.`; }),
      small("Código para el programa C++: ", code(p.code))));
}

const views = {
  inicio: { title: () => `Hola, ${me.name}`, lead: "El resumen de tu cuenta.", draw: () => me.licenses.length ? me.licenses.map(licenseBox) : [noLicense()] },

  productos: { title: "Productos", lead: "Todo lo que ofrece KRYTP.", draw: async () => {
    const { products } = await api("/api/products");
    return [
      me.admin && box("Añadir producto", "Lo verán todos los usuarios.", null, productForm("Añadir producto", {},
        async (d) => { await api("/api/admin/products", d); return `${d.name}: producto añadido.`; })),
      h("section", { class: "box" }, products.length ? products.map(productRow)
        : h("div", { class: "empty" }, h("strong", {}, "Próximamente"), small("Aquí verás los productos de KRYTP en cuanto estén listos."))),
    ].filter(Boolean);
  } },

  descargas: { title: "Descargas", lead: "El programa y cómo activarlo.", draw: () => [
    h("section", { class: "box" }, !me.licenses.some((l) => l.state === "active")
      ? item("Necesitas una licencia activa para descargar.", h("a", { class: "button", href: "#suscripcion" }, "Canjear key"))
      : item("Instalador para Windows", me.download_url ? h("a", { class: "button", href: me.download_url }, "Descargar") : small("Disponible pronto"))),
    box("Cómo instalarlo", null, null, h("ol", { class: "steps" },
      ["Descarga el instalador y ábrelo.", "Copia tu key desde Inicio.", "Pégala la primera vez que abras el programa."].map((t) => h("li", {}, t)))),
  ] },

  novedades: { title: "Novedades", lead: "Lo que cambia en cada actualización de KRYTP.", draw: async () => {
    const { changes } = await api("/api/changelog");
    if (me.news.length) { await api("/api/changelog/seen", {}); me.news = []; }
    return [
      me.admin && box("Publicar novedad", "La verán todos los usuarios.", null, form("Publicar",
        async (d) => { await api("/api/admin/changelog", d); return "Novedad publicada."; },
        input("Versión", { name: "version", maxlength: 120, placeholder: "1.2.0" }),
        h("label", {}, "Cambios, uno por línea", h("textarea", { name: "text", required: true, rows: 6, maxlength: 50000 })))),
      ...changes.map((c) => {
        const list = h("ul", { class: "steps" }, c.text.split("\n").filter((l) => l.trim()).map((l) => h("li", {}, l.trim())));
        if (!me.admin) return box(c.version, date(c.at), null, list);
        const edit = form("Guardar cambios", async (d) => { await api(`/api/admin/changelog/${c.id}/edit`, d); return "Novedad actualizada."; },
          input("Versión", { name: "version", value: c.version, maxlength: 120 }),
          h("label", {}, "Cambios, uno por línea", h("textarea", { name: "text", required: true, rows: 6, maxlength: 50000 }, c.text)));
        edit.hidden = true;
        const side = h("div", { class: "plans" },
          action("Editar", "quiet", () => { edit.hidden = !edit.hidden; }),
          action("Borrar", "danger", async () => {
            if (!confirm(`¿Borrar la novedad ${c.version}?`)) return;
            await api(`/api/admin/changelog/${c.id}/delete`, {});
            return "Novedad borrada.";
          }));
        return box(c.version, date(c.at), side, list, edit);
      }),
      !changes.length && h("section", { class: "box" }, item("Todavía no hay novedades.")),
    ].filter(Boolean);
  } },

  ajustes: settings("Perfil", "Tu foto, tu nombre y los datos de tu cuenta.", () => [
    profileBox(),
    box("Datos de la cuenta", "Para entrar y para avisarte.", null, h("dl", { class: "lines" }, [["Usuario", me.name], ["Email", me.email], ["Cuenta creada", date(me.created_at)]]
      .map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v))))),
  ]),
  suscripcion: settings("Suscripción", "Tu licencia y el tiempo que te queda.", () => [subscriptionBox()]),
  seguridad: settings("Seguridad", "Cómo entras en tu cuenta.", () => [
    totpBox(),
    box("Cambiar contraseña", null, null, form("Cambiar contraseña",
      async (d) => { await api("/api/password", d); return "Contraseña cambiada. Hemos cerrado las demás sesiones."; },
      input("Contraseña actual", { name: "current", type: "password", autocomplete: "current-password" }),
      input("Contraseña nueva (10 caracteres o más)", { name: "password", type: "password", minlength: 10, maxlength: 200, autocomplete: "new-password" }))),
  ]),
  sesiones: settings("Sesiones", "Dónde has entrado con tu cuenta.", () => [
    box("Sesiones abiertas", null, action("Cerrar las demás", "danger", async () => { await api("/api/sessions/close", {}); return "Hemos cerrado las demás sesiones."; }),
      me.sessions.map((s) => item(h("div", {}, h("strong", {}, device(s.agent)), small(`IP ${s.ip}, hasta el ${date(s.expires_at)}`)), s.current && badge("Este dispositivo", "ok")))),
  ]),

  ayuda: { title: "Ayuda", lead: "Lo que más se pregunta.", draw: () => [h("section", { class: "box" }, [
    ["He formateado o cambiado de PC", "Pide al administrador por Discord que resetee tu SID. Después, pon el nuevo en Inicio y abre el programa con tu key de siempre: no la pierdes."],
    ["¿Funciona sin internet?", "No. El programa necesita conexión para comprobar tu licencia cada vez que lo abres."],
    ["Mi key no funciona en el programa", "Tiene que estar en tu cuenta: la que usaste al registrarte ya lo está, y las demás se canjean en Ajustes, Suscripción."],
    ["Me sale que el SID no coincide", "Tu licencia está ligada a otro Windows. Si has formateado, pide al administrador por Discord que resetee tu SID."],
  ].map(([q, a]) => h("details", {}, h("summary", {}, q), h("p", {}, a))))] },

  // FILL: completa los [corchetes] y que lo revise alguien que sepa de consumo y protección de datos.
  terminos: { title: "Términos", lead: "Las condiciones de uso de KRYTP.", draw: () => [h("section", { class: "box" }, [
    ["Quién presta el servicio", "[Nombre o razón social], [NIF], [contacto]."],
    ["Tu licencia", "Puedes usar KRYTP durante el tiempo de tu plan y en un equipo. Es personal: no se puede revender ni compartir."],
    ["Qué datos guardamos", "Tu usuario, tu email, el SID de tu usuario de Windows, la versión instalada y la IP de tus sesiones. [Plazo y política de privacidad.]"],
    ["Devoluciones", "[Tu política de devoluciones y desistimiento.]"],
  ].map(([t, p]) => h("article", {}, h("h2", {}, t), h("p", {}, p))))] },

  usuarios: { admin: true, title: "Usuarios", lead: "Pulsa un plan para activar ese producto desde hoy. Sustituye al tiempo que tuviera.", draw: drawUsers },
  licencias: { admin: true, title: "Licencias", lead: "Crea keys para repartir o vender. Hace falta una para crear cuenta, y cada una sirve una vez.", draw: drawKeys },
  registro: { admin: true, title: "Registro", lead: "Las últimas 200 acciones.", draw: async () => {
    const { log } = await api("/api/admin/log");
    return [h("section", { class: "box" }, log.length ? log.map((l) => item(h("div", {}, l.text, small(`${dateTime(l.at)}, IP ${l.ip}`)))) : item("Todavía no hay nada."))];
  } },
};

function device(ua) {
  const find = (list, other) => (list.find(([t]) => ua.includes(t)) || [0, other])[1];
  return find([["Edg/", "Edge"], ["OPR/", "Opera"], ["Firefox/", "Firefox"], ["Chrome/", "Chrome"], ["Safari/", "Safari"]], "Navegador") + " en " +
    find([["Windows", "Windows"], ["Android", "Android"], ["iPhone", "iPhone"], ["Mac OS", "macOS"], ["Linux", "Linux"]], "otro sistema");
}

function totpBox() {
  const el = box("Verificación en dos pasos", "Pide un código de tu móvil al entrar.", badge(me.totp ? "Activada" : "Desactivada", me.totp ? "ok" : "warn"));
  if (me.totp) {
    el.append(form("Desactivar", async (d) => { await api("/api/2fa/disable", d); return "Verificación en dos pasos desactivada."; },
      input("Contraseña actual", { name: "current", type: "password", autocomplete: "current-password" })));
    return el;
  }
  const start = item("Necesitas una app de autenticación.", action("Configurar", "", async () => {
    const { secret } = await api("/api/2fa/start", {});
    const uri = `otpauth://totp/KRYTP:${encodeURIComponent(me.email)}?secret=${secret}&issuer=KRYTP`;
    start.replaceWith(item(h("div", {}, "Añade esta clave en tu app, o ", h("a", { href: uri }, "ábrela directamente"), " desde el móvil.", h("br"), code(secret))),
      form("Activar", async (d) => { await api("/api/2fa/enable", d); return "Verificación en dos pasos activada."; },
        input("Código de 6 dígitos", { name: "code", inputmode: "numeric", maxlength: 7, autocomplete: "one-time-code" })));
  }));
  el.append(start);
  return el;
}

/* ---------- administrador ---------- */

let search = "";

async function drawUsers() {
  const list = h("section", { class: "box" });
  const count = h("p", { class: "lead" });
  const load = async () => {
    const asked = search;
    const { users, total, products } = await api("/api/admin/users?q=" + encodeURIComponent(asked));
    if (asked !== search) return;               // ya se ha escrito otra cosa
    count.textContent = asked || users.length < total ? `${users.length} de ${total} usuarios` : total === 1 ? "1 usuario" : `${total} usuarios`;
    list.replaceChildren(...(users.length ? users.map((u) => userRow(u, products)) : [item("Ningún usuario coincide.")]));
  };
  let timer;
  const field = h("input", { type: "search", value: search, placeholder: "Buscar por usuario o email", "aria-label": "Buscar usuario", oninput: (e) => {
    search = e.target.value.trim();
    clearTimeout(timer);
    timer = setTimeout(() => load().catch((err) => notice(err.message, true)), 250);
  } });
  await load();
  return [h("div", { class: "row" }, field), count, list];
}

function userRow(u, products) {
  const post = (what, body = {}) => api(`/api/admin/users/${u.id}/${what}`, body);
  return h("div", { class: "user" },
    h("div", { class: "head" },
      h("div", { class: "who" }, h("strong", {}, u.name), u.admin && badge("Admin", "ok"), u.sid_alert && badge("Otro SID", "warn"), small(u.email)),
      h("div", { class: "plans" }, action("Resetear SID", "quiet", async () => { await post("sid/reset"); return `${u.name}: SID reseteado. Sus keys siguen igual y al entrar le pedirá el SID nuevo.`; }, { disabled: !u.sid }))),
    products.length ? products.map((p) => {
      const l = u.licenses.find((x) => x.product_id === p.id);
      return h("div", { class: "license" },
        h("div", {}, h("strong", {}, p.name), l ? badge(...STATES[l.state]) : badge("No lo tiene", "none"), l && small(timeLeft(l))),
        h("div", { class: "plans" },
          me.plans.map((plan) => action(plan.name, "quiet", async () => { await post("activate", { plan: plan.id, product_id: p.id }); return `${u.name}: ${p.name} activado, ${plan.name.toLowerCase()}.`; },
            { "aria-pressed": String(!!l && (l.state === "active" || l.state === "paused") && l.plan === plan.id) })),
          action("Desactivar", "danger", async () => { await post("deactivate", { product_id: p.id }); return `${u.name}: ${p.name} desactivado.`; },
            { disabled: !l || (l.state !== "active" && l.state !== "paused") })));
    }) : small("Para activarle una licencia, añade antes un producto en Productos."),
    userDetails(u, post));
}

// Todo lo del usuario, para verlo y cambiarlo. Se carga al abrirlo.
function userDetails(u, post) {
  const content = h("div", {}, "Cargando");
  const load = async () => {
    const d = await api(`/api/admin/users/${u.id}`);
    const day = (t) => { const e = new Date(t * 1000); return [e.getFullYear(), String(e.getMonth() + 1).padStart(2, "0"), String(e.getDate()).padStart(2, "0")].join("-"); };
    const row = (label, ...value) => [h("dt", {}, label), h("dd", {}, ...value)];
    content.replaceChildren(
      h("dl", {},
        row(d.keys.length > 1 ? "Keys" : "Key", ...(d.keys.length ? d.keys.map((k) => h("div", {}, code(k.key), small(`${k.product}, ${k.plan}, canjeada el ${date(k.used_at)}`))) : ["Ninguna"])),
        row("Cuenta creada", dateTime(d.created_at)),
        row("Último uso del programa", d.last_seen ? `${dateTime(d.last_seen)}, versión ${d.app_version}` : "Nunca"),
        row("Última sesión web", d.ip ? `${device(d.agent)}, IP ${d.ip}` : "Ninguna abierta"),
        row("Correo", d.verified === false ? badge("Sin confirmar", "warn") : badge("Confirmado", "ok")),
        row("Verificación en dos pasos", d.totp ? "Activada" : "Desactivada")),
      form("Guardar cambios", async (f) => {
        const ends = {};
        for (const l of d.licenses) {
          const value = f["end" + l.product_id];
          if (value && value !== (l.expires_at && day(l.expires_at))) ends[l.product_id] = Math.floor(new Date(value + "T23:59:59").getTime() / 1000);
        }
        await post("edit", { name: f.name, email: f.email, sid: f.sid, admin: f.admin === "1", ends });
        return `${f.name}: cambios guardados.`;
      }, h("div", { class: "pair" },
        input("Usuario", { name: "name", value: d.name, minlength: 3, maxlength: 20, autocomplete: "off" }),
        input("Email", { name: "email", type: "email", value: d.email, maxlength: 190, autocomplete: "off" }),
        roleField(d.admin),
        input("SID (vacío = que ponga uno nuevo)", { name: "sid", class: "key", value: d.sid || "", required: false, maxlength: 300, autocomplete: "off", spellcheck: "false" }),
        ...d.licenses.map((l) => input(`${l.product}: fecha de fin`, { name: "end" + l.product_id, type: "date", value: l.expires_at ? day(l.expires_at) : "", required: false })))),
      !u.admin ? h("div", { class: "row" },
        d.verified === false ? action("Confirmar correo", "quiet", async () => { await post("verify"); return `${u.name}: correo confirmado a mano.`; }) : "",
        action("Contraseña nueva", "quiet", async () => {
          if (!confirm(`¿Cambiar la contraseña de ${u.email}? Se cerrarán sus sesiones y se quitará su verificación en dos pasos.`)) return;
          return `Contraseña nueva de ${u.email}: ${(await post("password")).password}  Pásasela ahora, no se vuelve a mostrar.`;
        }),
        action("Borrar usuario", "danger", async () => {
          if (!confirm(`¿Borrar a ${u.email}? También se borran sus licencias y no se puede deshacer.`)) return;
          await post("delete");
          return `${u.email} borrado.`;
        })) : "");
  };
  return h("details", { class: "more", ontoggle: (e) => { if (e.target.open) load().catch((err) => notice(err.message, true)); } },
    h("summary", {}, "Ver y editar todo"), content);
}

async function drawKeys() {
  const { keys, products } = await api("/api/admin/keys");
  const product = h("select", { name: "product" }, products.map((p) => h("option", { value: p.id }, p.name)));
  const plan = h("select", { name: "plan" }, me.plans.map((p) => h("option", { value: p.id }, p.name)));
  return [
    products.length === 0 ? box("Crear keys", "Cada key es de un producto. Añade antes el primero.", h("a", { class: "button", href: "#productos" }, "Añadir producto"))
      : box("Crear keys", "Cada key sirve solo para el producto que elijas.", null, form("Crear keys", async (d) => {
      const { keys: made } = await api("/api/admin/keys", { product_id: Number(d.product), plan: d.plan, count: Number(d.count) });
      return made.length === 1 ? `Key creada: ${made[0]}` : `${made.length} keys creadas.`;
    }, h("label", {}, "Producto", product), h("label", {}, "Duración", plan), input("Cantidad", { name: "count", type: "number", min: 1, max: 50, value: 1 }))),
    box("Keys", "Primero las que están sin usar.", null, keys.length ? keys.map((k) => item(
      h("div", {}, code(k.key), small(`${k.product}, ${k.plan}, creada el ${date(k.created_at)}${k.used_by ? `, usada por ${k.used_by}` : ""}`)),
      k.used_by ? badge("Usada", "warn") : h("div", { class: "plans" },
        action("Copiar", "quiet", async () => { await navigator.clipboard.writeText(k.key); notice("Key copiada."); }),
        action("Borrar", "danger", async () => { if (!confirm("¿Borrar esta key?")) return; await api(`/api/admin/keys/${k.id}/delete`, {}); return "Key borrada."; })),
    )) : item("Todavía no hay ninguna.")),
  ];
}

/* ---------- avisos de la campana ---------- */

function drawBell() {
  const list = me.news.map((n) => ["#novedades", `Novedad ${n.version}`, date(n.at)]);
  for (const l of me.licenses) {
    if (l.state === "active" && l.expires_at !== null && daysLeft(l) <= 7) list.unshift(["#suscripcion", `${l.product} está a punto de acabar`, "Renueva antes del " + date(l.expires_at)]);
    if (l.state === "expired") list.unshift(["#suscripcion", `${l.product} ha caducado`, "Canjea otra key para renovar"]);
    if (l.state === "paused") list.unshift(["#inicio", `${l.product} en mantenimiento`, "Tus días están congelados"]);
  }
  if (me.licenses.length && !me.sid) list.unshift(["#inicio", "Falta tu SID", "Ponlo para poder abrir el programa"]);
  if (me.sid_alert) list.unshift(["#inicio", "Tu SID no coincide", "Si has formateado, avisa por Discord"]);
  for (const name of me.sid_alerts) if (name !== me.name) list.unshift(["#usuarios", `${name}: otro SID`, "Ha abierto el programa en otro Windows"]);
  $("#bell-count").textContent = list.length > 9 ? "9+" : list.length;
  $("#bell-count").hidden = !list.length;
  $("#bell").replaceChildren(...(list.length ? list.map(([href, title, text]) => h("a", { href }, title, small(text))) : [h("p", {}, "No tienes avisos.")]));
}

/* ---------- arranque ---------- */

let drawing = 0;

async function render() {
  const turn = ++drawing;
  me = await api("/api/me");
  let id = location.hash.slice(1);
  if (!Object.hasOwn(views, id) || (views[id].admin && !me.admin)) id = "inicio";
  const view = views[id];
  const content = await view.draw();
  if (turn !== drawing) return;                 // se ha cambiado de sección mientras cargaba
  const title = typeof view.title === "function" ? view.title() : view.title;
  $("#title").textContent = title;
  document.title = title + " | KRYTP";
  $("#lead").textContent = view.lead;
  $("#my-name").textContent = me.name;
  setAvatar($("#avatar"), 37);
  drawBell();
  $("#product-count").textContent = me.products;
  $("#product-count").hidden = !me.products;
  $("#admin-nav").hidden = !me.admin;
  for (const a of document.querySelectorAll("aside nav a")) {
    if (a.hash === "#" + id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  $("#view").replaceChildren(...content);
  const tab = $(`.tabs a[href="#${id}"]`);
  if (tab) tab.setAttribute("aria-current", "page");
}

function startPanel() {
  const go = () => { notice(""); return render().catch((err) => notice(err.message, true)); };
  addEventListener("hashchange", () => { scrollTo(0, 0); go(); });
  // Los menús de abajo se cierran al elegir algo, al pulsar fuera o con Esc
  const closeMenus = (keep) => { for (const d of document.querySelectorAll(".pop[open]")) if (d !== keep) d.open = false; };
  addEventListener("click", (e) => closeMenus(e.target.closest(".menu a") ? null : e.target.closest(".pop")));
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
  $("#logout").addEventListener("click", async () => {
    try { await api("/api/logout", {}); location.href = "/"; } catch (err) { notice(err.message, true); }
  });
  go();
}


/* ---------- mascota KRYTP: ronda y hace el tonto por la pantalla ---------- */
const MASCOT = "data:image/png;base64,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";
function startMascot() {
  if (document.getElementById("mascot")) return;
  const el = document.createElement("div");
  el.id = "mascot";
  const body = document.createElement("div");
  body.className = "m-body";
  body.style.backgroundImage = "url(" + MASCOT + ")";
  el.appendChild(body); document.body.appendChild(el);
  const swing = document.createElement("div");
  swing.id = "swing";
  swing.innerHTML = '<div class="rope l"></div><div class="rope r"></div><div class="seat"></div>';
  document.body.appendChild(swing);
  const seat = swing.querySelector(".seat");
  const S = 90, W = () => innerWidth, H = () => innerHeight;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let x = W() * 0.8, y = H() * 0.65;
  el.style.transform = `translate(${x}px, ${y}px)`;
  function moveTo(nx, ny, ms) {
    nx = Math.max(4, Math.min(W() - S - 4, nx));
    ny = Math.max(4, Math.min(H() - S - 20, ny));
    el.style.setProperty("--f", nx < x ? 1 : -1);
    el.style.transition = `transform ${ms}ms cubic-bezier(.45,.05,.4,1)`;
    x = nx; y = ny; el.style.transform = `translate(${x}px, ${y}px)`;
    return wait(ms);
  }
  const flash = (cls, ms) => { body.classList.add(cls); return wait(ms).then(() => body.classList.remove(cls)); };
  async function walkTo(nx, ny, ms) { body.classList.add("walk"); await moveTo(nx, ny, ms); body.classList.remove("walk"); }
  const wander = () => walkTo(rnd(0, W()), rnd(H() * 0.25, H() * 0.8), rnd(1900, 3400));
  const spin = () => flash("spin", 850);
  const taunt = () => flash("taunt", 1100);
  async function cartwheel() {
    const nx = x < W() / 2 ? W() - S - 20 : 20;
    body.classList.add("roll"); await moveTo(nx, y, 1600); body.classList.remove("roll");
  }
  async function climb() {
    const aside = document.querySelector(".panel aside") || document.querySelector("aside");
    if (!aside) { await walkTo(rnd(16, 170), rnd(130, H() * 0.6), 1600); await flash("sit", 1600); return; }
    const r = aside.getBoundingClientRect();
    const cx = Math.max(6, r.right - S * 0.62);
    await walkTo(cx, Math.min(r.bottom - S - 6, H() - S - 20), 1400);
    el.style.setProperty("--f", -1);
    body.classList.add("walk");
    await moveTo(cx, Math.max(r.top + 8, 6), 2900);
    body.classList.remove("walk");
    await flash("sit", 1700);
  }
  async function pee() {
    await walkTo(rnd(W() * 0.3, W() * 0.7), H() - S - 16, 1500);
    el.classList.add("pee"); await wait(3600); el.classList.remove("pee");
  }
  async function useSwing() {
    const r = seat.getBoundingClientRect();
    await walkTo(r.left + r.width / 2 - S / 2, r.top - S + 30, 1500);
    body.className = "m-body swingsit"; el.classList.add("away");
    seat.appendChild(body);
    swing.classList.add("go");
    await wait(8200);
    swing.classList.remove("go");
    await wait(700);
    const r2 = seat.getBoundingClientRect();
    el.appendChild(body); el.classList.remove("away"); body.className = "m-body";
    x = r2.left + r2.width / 2 - S / 2; y = r2.top - S + 30;
    el.style.transition = "none"; el.style.transform = `translate(${x}px, ${y}px)`;
  }
  (async () => {
    await wait(500);
    // arranca sentado en el columpio
    body.className = "m-body swingsit"; el.classList.add("away");
    seat.appendChild(body); swing.classList.add("go");
    await wait(4000);
    swing.classList.remove("go"); await wait(750);
    const rs = seat.getBoundingClientRect();
    el.appendChild(body); el.classList.remove("away"); body.className = "m-body";
    x = rs.left + rs.width / 2 - S / 2; y = rs.top - S + 30;
    el.style.transition = "none"; el.style.transform = `translate(${x}px, ${y}px)`;
    await wait(60);
    await walkTo(rs.left - 50, H() - S - 40, 1200); // se baja del columpio
    const acts = [wander, wander, spin, cartwheel, taunt, climb, wander, pee, useSwing, wander];
    while (document.body.contains(el)) {
      try { await acts[Math.floor(Math.random() * acts.length)](); } catch (e) {}
      await wait(rnd(500, 1700));
    }
  })();
}
/* ---------- traducción del panel (capa sobre el texto, no toca la lógica) ---------- */
const PANEL_EN = {
  "Menú principal":"Main menu","Inicio":"Home","Productos":"Products","Descargas":"Downloads",
  "Novedades":"What's new","Soporte":"Support","Ayuda":"Help","Términos":"Terms","Administrador":"Admin",
  "Usuarios":"Users","Licencias":"Licenses","Registro":"Log","Ajustes":"Settings","Cerrar sesión":"Log out",
  "Cargando":"Loading","Menú de usuario":"User menu","Avisos":"Notifications","Principal":"Main",
  "No hay conexión con el servidor. Inténtalo de nuevo.":"No connection to the server. Please try again.",
  "Algo ha fallado. Inténtalo de nuevo.":"Something went wrong. Please try again.",
  "Activa":"Active","Caducada":"Expired","Desactivada":"Disabled","En mantenimiento":"Under maintenance",
  "Reenviar correo":"Resend email","Correo reenviado.":"Email resent.","Rol":"Role","Guardar SID":"Save SID",
  "SID guardado. Ya puedes abrir el programa con tu key.":"SID saved. You can now open the software with your key.",
  "No coincide":"Doesn't match",
  "El programa se ha abierto en otro Windows. Si has formateado, avisa al administrador por Discord.":"The software was opened on another Windows. If you reinstalled, let the admin know on Discord.",
  "Si formateas, avisa al administrador por Discord.":"If you reinstall, let the admin know on Discord.",
  "Mostrar key":"Show key","Mis licencias":"My licenses","Canjea una key para activar tu primer producto.":"Redeem a key to activate your first product.",
  "Canjear key":"Redeem key","Canjear":"Redeem","Mi suscripción":"My subscription","Sin caducidad":"No expiry",
  "No hace falta renovar":"No renewal needed","¿Necesitas una key?":"Need a key?","Check on Discord":"Check on Discord",
  "Tu licencia está desactivada. Escribe al administrador por Discord.":"Your license is disabled. Message the admin on Discord.",
  "Para renovar":"To renew","Canjea otra key":"Redeem another key","Te quedan":"You have left","Sin límite":"Unlimited",
  "Renovación":"Renewal","No hace falta":"Not needed","Te queda":"You have left","Estamos mejorándolo":"We're improving it",
  "No pierdes días":"You don't lose days","Tienes que renovar el":"You need to renew on","Caducó el":"Expired on",
  "Perfil":"Profile","Suscripción":"Subscription","Seguridad":"Security","Sesiones":"Sessions",
  "Ajustes de la cuenta":"Account settings","Tu perfil, tu suscripción y la seguridad.":"Your profile, subscription and security.",
  "Tu perfil":"Your profile","Tu foto y tu nombre en KRYTP.":"Your photo and name on KRYTP.",
  "Pulsa la foto para cambiarla. PNG, JPG o WebP.":"Click the photo to change it. PNG, JPG or WebP.",
  "Cambiar foto":"Change photo","No se puede abrir esa imagen. Usa PNG, JPG o WebP.":"Can't open that image. Use PNG, JPG or WebP.",
  "Foto cambiada.":"Photo changed.","Nombre":"Name","Descripción":"Description","Añadir producto":"Add product",
  "Lo verán todos los usuarios.":"All users will see it.","Todo lo que ofrece KRYTP.":"Everything KRYTP offers.",
  "Próximamente":"Coming soon","Aquí verás los productos de KRYTP en cuanto estén listos.":"You'll see KRYTP's products here as soon as they're ready.",
  "Disponible":"Available","No disponible":"Not available","Desactivar para todos":"Disable for everyone",
  "Activar para todos":"Enable for everyone","Eliminar":"Delete","Editar":"Edit","Guardar":"Save",
  "Guardar cambios":"Save changes","Borrar":"Delete","El resumen de tu cuenta.":"Your account summary.",
  "El programa y cómo activarlo.":"The software and how to activate it.","Necesitas una licencia activa para descargar.":"You need an active license to download.",
  "Instalador para Windows":"Windows installer","Descargar":"Download","Disponible pronto":"Available soon",
  "Cómo instalarlo":"How to install it","Descarga el instalador y ábrelo.":"Download the installer and open it.",
  "Copia tu key desde Inicio.":"Copy your key from Home.","Pégala la primera vez que abras el programa.":"Paste it the first time you open the software.",
  "Lo que cambia en cada actualización de KRYTP.":"What changes in each KRYTP update.","Publicar novedad":"Publish update",
  "Publicar":"Publish","Versión":"Version","Cambios, uno por línea":"Changes, one per line","Novedad publicada.":"Update published.",
  "Novedad actualizada.":"Update updated.","Novedad borrada.":"Update deleted.","Todavía no hay novedades.":"No updates yet.",
  "Tu foto, tu nombre y los datos de tu cuenta.":"Your photo, name and account details.","Datos de la cuenta":"Account details",
  "Para entrar y para avisarte.":"To sign in and to notify you.","Email":"Email","Cuenta creada":"Account created",
  "Tu licencia y el tiempo que te queda.":"Your license and remaining time.","Cómo entras en tu cuenta.":"How you sign in.",
  "Cambiar contraseña":"Change password","Contraseña cambiada. Hemos cerrado las demás sesiones.":"Password changed. We've closed your other sessions.",
  "Contraseña actual":"Current password","Contraseña nueva (10 caracteres o más)":"New password (10 characters or more)",
  "Dónde has entrado con tu cuenta.":"Where you've signed in.","Sesiones abiertas":"Open sessions","Cerrar las demás":"Close the others",
  "Hemos cerrado las demás sesiones.":"We've closed your other sessions.","Este dispositivo":"This device",
  "Lo que más se pregunta.":"Frequently asked questions.","He formateado o cambiado de PC":"I reinstalled or changed PC",
  "Pide al administrador por Discord que resetee tu SID. Después, pon el nuevo en Inicio y abre el programa con tu key de siempre: no la pierdes.":"Ask the admin on Discord to reset your SID. Then enter the new one in Home and open the software with your usual key: you don't lose it.",
  "¿Funciona sin internet?":"Does it work offline?","No. El programa necesita conexión para comprobar tu licencia cada vez que lo abres.":"No. The software needs a connection to check your license each time you open it.",
  "Mi key no funciona en el programa":"My key doesn't work in the software",
  "Tiene que estar en tu cuenta: la que usaste al registrarte ya lo está, y las demás se canjean en Ajustes, Suscripción.":"It must be on your account: the one you used to sign up already is, and the rest are redeemed in Settings, Subscription.",
  "Me sale que el SID no coincide":"It says the SID doesn't match",
  "Tu licencia está ligada a otro Windows. Si has formateado, pide al administrador por Discord que resetee tu SID.":"Your license is tied to another Windows. If you reinstalled, ask the admin on Discord to reset your SID.",
  "Las condiciones de uso de KRYTP.":"KRYTP's terms of use.","Quién presta el servicio":"Who provides the service",
  "Tu licencia":"Your license","Puedes usar KRYTP durante el tiempo de tu plan y en un equipo. Es personal: no se puede revender ni compartir.":"You can use KRYTP for the duration of your plan on one device. It's personal: it can't be resold or shared.",
  "Qué datos guardamos":"What data we store","Devoluciones":"Refunds",
  "Pulsa un plan para activar ese producto desde hoy. Sustituye al tiempo que tuviera.":"Click a plan to activate that product from today. It replaces any remaining time.",
  "Crea keys para repartir o vender. Hace falta una para crear cuenta, y cada una sirve una vez.":"Create keys to share or sell. One is needed to create an account, and each works once.",
  "Las últimas 200 acciones.":"The last 200 actions.","Todavía no hay nada.":"Nothing here yet.",
  "Verificación en dos pasos":"Two-step verification","Pide un código de tu móvil al entrar.":"Asks for a code from your phone when signing in.",
  "Activada":"Enabled","Desactivar":"Disable","Verificación en dos pasos desactivada.":"Two-step verification disabled.",
  "Necesitas una app de autenticación.":"You need an authenticator app.","Configurar":"Set up","ábrela directamente":"open it directly",
  "Activar":"Enable","Verificación en dos pasos activada.":"Two-step verification enabled.","Código de 6 dígitos":"6-digit code",
  "Navegador":"Browser","otro sistema":"another system","Otro SID":"Other SID","Resetear SID":"Reset SID",
  "No lo tiene":"Doesn't have it","Para activarle una licencia, añade antes un producto en Productos.":"To activate a license for them, add a product in Products first.",
  "Ver y editar todo":"View and edit everything","Ninguna":"None","Último uso del programa":"Last software use","Nunca":"Never",
  "Última sesión web":"Last web session","Ninguna abierta":"None open","Correo":"Email","Sin confirmar":"Unconfirmed",
  "Confirmado":"Confirmed","Confirmar correo":"Confirm email","Contraseña nueva":"New password","Borrar usuario":"Delete user",
  "SID (vacío = que ponga uno nuevo)":"SID (empty = ask for a new one)","Usuario":"User","Crear keys":"Create keys",
  "Cada key es de un producto. Añade antes el primero.":"Each key is for one product. Add the first one first.",
  "Cada key sirve solo para el producto que elijas.":"Each key works only for the product you choose.",
  "Producto":"Product","Duración":"Duration","Cantidad":"Amount","Usada":"Used","Copiar":"Copy","Key copiada.":"Key copied.",
  "Key borrada.":"Key deleted.","Todavía no hay ninguna.":"None yet.","No tienes avisos.":"You have no notifications.",
  "Falta tu SID":"Your SID is missing","Ponlo para poder abrir el programa":"Enter it to open the software",
  "Tu SID no coincide":"Your SID doesn't match","Si has formateado, avisa por Discord":"If you reinstalled, report on Discord",
  "y copia el SID.":"and copy the SID.","No tienes ninguna licencia en tu cuenta.":"You have no licenses on your account.",
  "1 licencia en tu cuenta.":"1 license on your account.","1 usuario":"1 user","Ningún usuario coincide.":"No user matches.",
  "Era permanente":"Was permanent","Tus días están congelados":"Your days are frozen","Canjea otra key para renovar":"Redeem another key to renew",
  "Buscar por usuario o email":"Search by user or email","Buscar usuario":"Search user","Mensual":"Monthly","Anual":"Annual",
  "Admin":"Admin","Ninguna abierta":"None open",
  "Datos no válidos.":"Invalid data.",
  "La contraseña debe tener al menos 10 caracteres.":"The password must be at least 10 characters.",
  "Usuario: de 3 a 20 letras, números, guiones o guiones bajos.":"Username: 3 to 20 letters, numbers, hyphens or underscores.",
  "Ese email no parece completo.":"That email doesn't look complete.",
  "Ese SID no es válido. Abre cmd, escribe whoami /user y copia el que empieza por S-1-5-21.":"That SID isn't valid. Open cmd, type whoami /user and copy the one starting with S-1-5-21.",
  "Ese SID no es el de tu cuenta. Si has formateado, pide al administrador por Discord que lo resetee.":"That SID isn't your account's. If you reinstalled, ask the admin on Discord to reset it.",
  "Ese plan no existe.":"That plan doesn't exist.",
  "Elige un producto. Si no hay ninguno, añádelo en Productos.":"Choose a product. If there are none, add it in Products.",
  "Demasiados intentos. Espera 15 minutos.":"Too many attempts. Wait 15 minutes.",
  "Vuelve a entrar en tu cuenta.":"Please sign in again.",
  "No tienes permiso.":"You don't have permission.",
  "Esa key no existe o ya se ha usado.":"That key doesn't exist or has already been used.",
  "Ese usuario o email ya tiene cuenta.":"That username or email already has an account.",
  "Usuario o contraseña incorrectos.":"Incorrect username or password.",
  "Confirma tu correo antes de entrar. Mira tu bandeja y el spam.":"Confirm your email before signing in. Check your inbox and spam.",
  "Escribe el código de tu app de autenticación.":"Enter the code from your authenticator app.",
  "Código incorrecto.":"Incorrect code.",
  "La contraseña actual no es correcta.":"The current password is incorrect.",
  "Todavía no tienes ninguna key.":"You don't have any key yet.",
  "Esa imagen no es válida.":"That image isn't valid.",
  "Ya la tienes activada.":"You already have it enabled.",
  "Esa fecha no es válida.":"That date isn't valid.",
  "No puedes quitarte a ti mismo el administrador.":"You can't remove your own admin role.",
  "Otro usuario ya tiene ese nombre o email.":"Another user already has that name or email.",
  "La contraseña de un administrador se cambia desde su cuenta.":"An admin's password is changed from their own account.",
  "No se puede borrar a un administrador.":"An admin can't be deleted.",
  "Cantidad: entre 1 y 50.":"Amount: between 1 and 50.",
  "Esa key ya se ha usado. Desactiva al usuario en su lugar.":"That key has already been used. Disable the user instead.",
  "Pon el nombre del producto.":"Enter the product name.",
  "Rellena la versión y los cambios.":"Fill in the version and the changes.",
  "Correo reenviado.":"Email resent.",
  "Si esa cuenta existe, te hemos enviado un correo para cambiar la contraseña.":"If that account exists, we've sent you an email to change your password.",
  "Contraseña cambiada. Ya puedes iniciar sesión.":"Password changed. You can now sign in.",
  "El enlace ha caducado o no es correcto. Pide otro desde la página de acceso.":"The link has expired or is incorrect. Request a new one from the login page."
};
// reglas para frases con números/fechas (idempotentes)
const PANEL_RULES = [
  [/^Hola, /,"Hi, "],
  [/\b1 día\b/g,"1 day"],[/(\d+) días/g,"$1 days"],[/ congelados/g," frozen"],
  [/Caducó el /g,"Expired on "],[/Caduca el /g,"Expires on "],[/Terminaba el /g,"Ended on "],
  [/renueva el /g,"renew on "],[/Renueva antes del /g,"Renew before "],[/creada el /g,"created on "],
  [/canjeada el /g,"redeemed on "],[/usada por /g,"used by "],[/, hasta el /g,", until "],
  [/versión /g,"version "],[/^Quedan /,"Left: "],[/^Queda /,"Left: "],
  [/(\d+) licencias en tu cuenta\./,"$1 licenses on your account."],
  [/^(\d+) de (\d+) usuarios$/,"$1 of $2 users"],[/^(\d+) usuarios$/,"$1 users"],
  [/^1 usuario lo tiene$/,"1 user has it"],[/^(\d+) usuarios lo tienen$/,"$1 users have it"],
  [/^Key creada: /,"Key created: "],[/^(\d+) keys creadas\.$/,"$1 keys created."],
  [/^Novedad /,"Update "],[/ está a punto de acabar$/," is about to end"],
  [/ ha caducado$/," has expired"],[/ en mantenimiento$/," under maintenance"],
  [/^Abre cmd, escribe $/,"Open cmd, type "],[/^Añade esta clave en tu app, o $/,"Add this key in your app, or "],
  [/^ desde el móvil\.$/," from your phone."],
  [/ en Windows/g," on Windows"],[/ en Android/g," on Android"],[/ en iPhone/g," on iPhone"],
  [/ en macOS/g," on macOS"],[/ en Linux/g," on Linux"],[/ en otro sistema/g," on another system"],
  [/: fecha de fin/g,": end date"],[/\bMensual\b/g,"Monthly"],[/\bAnual\b/g,"Annual"],
  [/ congelados/g," frozen"],
  [/^Tu licencia de (.+) ya es permanente\. Guarda esa key para otra cuenta\.$/,"Your $1 license is already permanent. Save that key for another account."],
  [/^Te hemos enviado un correo a (.+)\. Ábrelo para confirmar tu cuenta y luego entra\.$/,"We've sent an email to $1. Open it to confirm your account and then sign in."]
];
const SKIP_TAGS = { INPUT:1, TEXTAREA:1, CODE:1, SCRIPT:1, STYLE:1, SELECT:1, OPTION:1 };
function enText(s) {
  const key = s.trim();
  if (!key) return null;
  if (PANEL_EN[key] != null) return s.replace(key, PANEL_EN[key]);
  let out = key, changed = false;
  for (const [re, to] of PANEL_RULES) { const nx = out.replace(re, to); if (nx !== out) { out = nx; changed = true; } }
  return changed ? s.replace(key, out) : null;
}
function enTextNode(n) {
  if (!n.parentNode || SKIP_TAGS[n.parentNode.nodeName]) return;
  const t = enText(n.nodeValue);
  if (t != null && t !== n.nodeValue) n.nodeValue = t;
}
function enAttrs(el) {
  for (const a of ["placeholder", "aria-label", "title"]) {
    if (el.hasAttribute && el.hasAttribute(a)) { const v = el.getAttribute(a), t = enText(v); if (t != null && t !== v) el.setAttribute(a, t); }
  }
}
function translateEN(root) {
  if (!root) return;
  if (root.nodeType === 3) { enTextNode(root); return; }
  if (root.nodeType !== 1) return;
  if (root.nodeName && SKIP_TAGS[root.nodeName]) { enAttrs(root); return; }
  enAttrs(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; let n; while (n = walker.nextNode()) nodes.push(n);
  for (const tn of nodes) enTextNode(tn);
  for (const el of root.querySelectorAll ? root.querySelectorAll("[placeholder],[aria-label],[title]") : []) enAttrs(el);
}
function curLang() { try { return localStorage.getItem("krytp_lang") || "es"; } catch (e) { return "es"; } }
function startPanelI18n() {
  if (curLang() === "en") translateEN(document.body);
  const obs = new MutationObserver((muts) => {
    if (curLang() !== "en") return;
    for (const m of muts) {
      if (m.type === "characterData") enTextNode(m.target);
      for (const node of m.addedNodes) translateEN(node);
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
}
const I18N = {
  es: {
    lead: "Acceso solo con key.", open: "Acceso al portal", discord: "Unirte al Discord",
    nojs: "Activa JavaScript para entrar.", portal: "Acceso al portal", close: "Cerrar",
    tab_login: "Iniciar sesión", tab_register: "Crear cuenta",
    user: "Usuario", pass: "Contraseña", code: "Código de 6 dígitos",
    btn_login: "Iniciar sesión", forgot: "¿Has olvidado la contraseña?",
    forgot_label: "Tu usuario o email", forgot_send: "Enviar correo para cambiarla", forgot_back: "Volver",
    l_key: "Key", user_hint: "Letras, números, guiones y guiones bajos", email: "Email",
    pass_len: "Contraseña (10 caracteres o más)", btn_register: "Crear cuenta"
  },
  en: {
    lead: "Key access only.", open: "Portal access", discord: "Join the Discord",
    nojs: "Enable JavaScript to enter.", portal: "Portal access", close: "Close",
    tab_login: "Log in", tab_register: "Create account",
    user: "Username", pass: "Password", code: "6-digit code",
    btn_login: "Log in", forgot: "Forgot your password?",
    forgot_label: "Your username or email", forgot_send: "Send email to change it", forgot_back: "Back",
    l_key: "Key", user_hint: "Letters, numbers, hyphens and underscores", email: "Email",
    pass_len: "Password (10 characters or more)", btn_register: "Create account"
  }
};
function applyLang(lang) {
  const d = I18N[lang] || I18N.es;
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { const k = el.getAttribute("data-i18n"); if (d[k] != null) el.textContent = d[k]; });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => { const k = el.getAttribute("data-i18n-title"); if (d[k] != null) el.title = d[k]; });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => { const k = el.getAttribute("data-i18n-aria"); if (d[k] != null) el.setAttribute("aria-label", d[k]); });
  const sw = document.getElementById("lang");
  if (sw) sw.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang));
  try { localStorage.setItem("krytp_lang", lang); } catch (e) {}
  if (lang === "en") translateEN(document.body);
}
function initLang() {
  const sw = document.getElementById("lang");
  let lang = "es";
  try { lang = localStorage.getItem("krytp_lang") || "es"; } catch (e) {}
  if (sw) sw.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
    const l = b.getAttribute("data-lang");
    if (document.getElementById("view")) {                 // en el panel: guarda y recarga
      try { localStorage.setItem("krytp_lang", l); } catch (e) {}
      location.reload();
    } else applyLang(l);
  }));
  applyLang(lang);
}
startWaves();
initLang();
if (document.body.classList.contains("reset")) startReset();
else if ($("#view")) startPanel();
else if ($("#access")) startAccess();
startPanelI18n();
startMascot();
