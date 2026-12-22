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
        try { await api("/api/resend-verification", resend); b.replaceWith("Correo reenviado."); }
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
  const wander = () => walkTo(rnd(0, W()), rnd(H() * 0.2, H() * 0.8), rnd(1800, 3400));
  const spin = () => flash("spin", 800);
  const taunt = () => flash("taunt", 1100);
  async function cartwheel() {
    const nx = x < W() / 2 ? W() - S - 20 : 20;
    body.classList.add("roll"); await moveTo(nx, y, 1500); body.classList.remove("roll");
  }
  async function climb() { await walkTo(rnd(16, 170), rnd(130, H() * 0.6), 1600); await flash("sit", 1600); }
  async function pee() {
    await walkTo(rnd(W() * 0.3, W() * 0.7), H() - S - 18, 1500);
    el.classList.add("pee"); await wait(1700); el.classList.remove("pee");
  }
  async function useSwing() {
    const r = seat.getBoundingClientRect();
    await walkTo(r.left + r.width / 2 - S / 2, r.top - S + 24, 1500);
    body.className = "m-body sit"; el.classList.add("away");
    seat.appendChild(body);
    swing.classList.add("go");
    await wait(4200);
    swing.classList.remove("go");
    await wait(600);
    const r2 = seat.getBoundingClientRect();
    el.appendChild(body); el.classList.remove("away"); body.className = "m-body";
    x = r2.left + r2.width / 2 - S / 2; y = r2.top - S + 24;
    el.style.transition = "none"; el.style.transform = `translate(${x}px, ${y}px)`;
  }
  (async () => {
    await wait(900);
    const acts = [wander, wander, spin, cartwheel, taunt, climb, wander, pee, useSwing, wander];
    while (document.body.contains(el)) {
      try { await acts[Math.floor(Math.random() * acts.length)](); } catch (e) {}
      await wait(rnd(500, 1700));
    }
  })();
}
startWaves();
if ($("#view")) startPanel(); else startAccess();
startMascot();
