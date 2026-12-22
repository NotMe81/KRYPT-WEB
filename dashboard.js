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
const MASCOT = "data:image/jpeg;base64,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";
function startMascot() {
  if (document.getElementById("mascot")) return;
  const el = document.createElement("div");
  el.id = "mascot";
  const body = document.createElement("img");
  body.className = "m-body"; body.src = MASCOT; body.alt = "";
  el.appendChild(body); document.body.appendChild(el);
  const swing = document.createElement("div");
  swing.id = "swing";
  swing.innerHTML = '<div class="rope l"></div><div class="rope r"></div><div class="seat"></div>';
  document.body.appendChild(swing);
  const seat = swing.querySelector(".seat");
  const S = 90, W = () => innerWidth, H = () => innerHeight;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let x = W() * 0.8, y = H() * 0.7;
  el.style.transform = `translate(${x}px, ${y}px)`;
  function moveTo(nx, ny, ms) {
    nx = Math.max(4, Math.min(W() - S - 4, nx));
    ny = Math.max(4, Math.min(H() - S - 4, ny));
    el.style.setProperty("--f", nx < x ? -1 : 1);
    el.style.transition = `transform ${ms}ms cubic-bezier(.45,.05,.4,1)`;
    x = nx; y = ny; el.style.transform = `translate(${x}px, ${y}px)`;
    return wait(ms);
  }
  const flash = (cls, ms) => { body.classList.add(cls); return wait(ms).then(() => body.classList.remove(cls)); };
  async function walkTo(nx, ny, ms) { body.classList.add("walk"); await moveTo(nx, ny, ms); body.classList.remove("walk"); }
  const wander = () => walkTo(rnd(0, W()), rnd(0, H()), rnd(1800, 3400));
  const spin = () => flash("spin", 800);
  const taunt = () => flash("taunt", 1100);
  async function cartwheel() {
    const nx = x < W() / 2 ? W() - S - 20 : 20;
    body.classList.add("roll"); await moveTo(nx, y, 1400); body.classList.remove("roll");
  }
  async function climb() { await walkTo(rnd(16, 170), rnd(130, H() * 0.6), 1600); await flash("sit", 1400); }
  async function pee() {
    await walkTo(rnd(W() * 0.3, W() * 0.7), H() - S - 2, 1500);
    el.classList.add("pee"); await wait(1700); el.classList.remove("pee");
  }
  async function useSwing() {
    const r = seat.getBoundingClientRect();
    await walkTo(r.left + r.width / 2 - S / 2, r.top - S + 16, 1500);
    body.className = "m-body"; el.classList.add("away");
    seat.appendChild(body);
    swing.classList.add("go");
    await wait(4200);
    swing.classList.remove("go");
    await wait(600);
    const r2 = seat.getBoundingClientRect();
    el.appendChild(body); el.classList.remove("away");
    x = r2.left + r2.width / 2 - S / 2; y = r2.top - S + 16;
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
