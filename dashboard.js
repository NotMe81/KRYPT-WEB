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

startWaves();
if ($("#view")) startPanel(); else startAccess();
