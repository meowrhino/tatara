// admin.js — el panell sencer de TAT ARA: comandes, stock, missatges i newsletter.
//
// Una sola pàgina amb pestanyes. La pestanya és el #hash de l'adreça (#stock,
// #newsletter…): es pot guardar a preferits i recarregar sense perdre el lloc.
// En entrar es demanen les quatre coses alhora, i cada pestanya diu al seu
// numeret quantes n'hi ha de noves des de l'última vegada que es va mirar.
//
// Tot el que canvia sol (unitats, comandes, missatges, altes) és a la base de
// dades del servidor i es llegeix per /api/admin/…, amb la contrasenya del
// panell (l'ADMIN_TOKEN). El catàleg (títols, preus, fotos) és data/botiga.json.

const $ = (sel, arrel = document) => arrel.querySelector(sel);
const $$ = (sel, arrel = document) => [...arrel.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// L'API dona les dates com "2026-12-08 10:42:00", en UTC. Safari no entén
// l'espai del mig: per això es canvia per una T abans de llegir-la.
const quan = (s) => {
  const d = new Date(String(s).replace(" ", "T") + "Z");
  return isNaN(d) ? esc(s) : d.toLocaleString("ca", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

// localStorage pot no existir o petar (navegació privada, dades bloquejades):
// el panell ha de funcionar igual, només que sense recordar res.
const guardat = {
  llegeix(clau, perDefecte) {
    try { return JSON.parse(localStorage.getItem(clau)) ?? perDefecte; } catch { return perDefecte; }
  },
  escriu(clau, valor) {
    try { valor == null ? localStorage.removeItem(clau) : localStorage.setItem(clau, JSON.stringify(valor)); } catch {}
  },
};

// ─── contrasenya ─────────────────────────────────────────

// Es guarda com a text pla (no JSON), com a les pàgines d'abans: qui ja la
// tenia guardada no l'ha de tornar a escriure.
let token = "";
try { token = localStorage.getItem("tatara:admin") || ""; } catch {}
const guardaToken = (t) => { try { t ? localStorage.setItem("tatara:admin", t) : localStorage.removeItem("tatara:admin"); } catch {} };

class SenseAcces extends Error {}

/** Una crida a /api amb la contrasenya. Si no és bona, llança SenseAcces. */
async function api(ruta, opcions = {}, amb = token) {
  const res = await fetch("/api" + ruta, {
    ...opcions,
    headers: { ...opcions.headers, Authorization: `Bearer ${amb}` },
  });
  if (res.status === 401) throw new SenseAcces();
  if (!res.ok) throw new Error("error " + res.status);
  return res.json();
}

function avisToken(text, bo) {
  const fb = $("#token-fb");
  fb.textContent = text;
  fb.className = "feedback" + (bo === true ? " feedback--ok" : bo === false ? " feedback--error" : "");
}

function demanaToken(text) {
  $("#acces").hidden = false;
  $("#token").value = token;
  if (text) avisToken(text, false);
  $("#token").focus();
}

// Es prova contra l'API abans de guardar-la: una de mal escrita no es queda
// guardada en silenci.
$("#token-ok").addEventListener("click", async (e) => {
  const boto = e.currentTarget;
  const valor = $("#token").value.trim();
  if (!valor) {
    token = "";
    guardaToken("");
    return avisToken("esborrada", true);
  }
  boto.disabled = true;
  avisToken("comprovant…");
  try {
    await api("/admin/historial?limit=1", {}, valor);
    token = valor;
    guardaToken(valor);
    avisToken("correcta ✓ guardada", true);
    $("#acces").hidden = true;
    // Si el panell es queda obert en una pestanya del navegador, en tornar-hi
// (passats uns minuts) es posa al dia sol, sense haver de recarregar.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && dins && Date.now() - carregatA > 3 * 60_000) carregaTot();
});

carregaTot();
  } catch (err) {
    avisToken(err instanceof SenseAcces ? "no és correcta: no s'ha guardat"
      : "no s'ha pogut comprovar (" + err.message + "): no s'ha guardat", false);
  } finally {
    boto.disabled = false;
  }
});
$("#token").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#token-ok").click(); });
$("#canvia-token").addEventListener("click", () => {
  const obert = !$("#acces").hidden;
  $("#acces").hidden = obert;
  if (!obert) demanaToken();
});

// ─── pestanyes ───────────────────────────────────────────

const PESTANYES = ["comandes", "stock", "missatges", "newsletter"];
const pestanyaActual = () => {
  const h = location.hash.slice(1);
  return PESTANYES.includes(h) ? h : "comandes";
};

function mostraPestanya() {
  const actual = pestanyaActual();
  for (const id of PESTANYES) $("#" + id).hidden = id !== actual;
  for (const a of $$("[data-pestanya]")) {
    if (a.dataset.pestanya === actual) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  marcaVist(actual);
}
// Sense contrasenya no s'ensenya cap pestanya, encara que l'adreça en porti una.
let dins = false;
addEventListener("hashchange", () => { if (dins) mostraPestanya(); });

// ─── el que és nou ───────────────────────────────────────
//
// Per a cada pestanya es recorda la data de l'element més nou que s'ha vist en
// aquest navegador. El que sigui posterior surt marcat com a "nou", i el numeret
// de la pestanya es pinta de color fins que s'hi entra.

const vist = guardat.llegeix("tatara:vist", {});
const pendentDeVeure = {};   // pestanya → data de l'element més nou carregat

// Sense data guardada (la primera vegada) no hi ha res de nou: si no, sortiria tot de color.
const esNou = (pestanya, createdAt) => vist[pestanya] !== undefined && createdAt > vist[pestanya];

// `files` ve de l'API de més nou a més vell: la primera és la més recent.
function apuntaNous(pestanya, files, compte) {
  const nous = files.filter((f) => esNou(pestanya, f.createdAt)).length;
  // Una llista buida es recorda com "0": qualsevol data hi és posterior, i així
  // la primera alta que arribi després sí que surt com a nova.
  pendentDeVeure[pestanya] = files[0]?.createdAt ?? vist[pestanya] ?? "0";
  const el = $(`[data-compte="${pestanya}"]`);
  el.textContent = nous ? `+${nous}` : (compte ?? files.length) || "";
  el.classList.toggle("compte--nou", nous > 0);
  if (pestanya === pestanyaActual()) marcaVist(pestanya);
  return nous;
}

function marcaVist(pestanya) {
  if (pendentDeVeure[pestanya] === undefined) return;
  vist[pestanya] = pendentDeVeure[pestanya];
  guardat.escriu("tatara:vist", vist);
  // El numeret torna a gris; les files segueixen marcades fins a la propera càrrega.
  const el = $(`[data-compte="${pestanya}"]`);
  if (el?.classList.contains("compte--nou")) {
    el.classList.remove("compte--nou");
    el.textContent = el.dataset.total || "";
  }
}

const etiquetaNou = (pestanya, createdAt) => (esNou(pestanya, createdAt) ? ' <span class="tag tag--nou">nou</span>' : "");

// ─── avisos dins de cada pestanya ────────────────────────

function avis(vista, html, esError) {
  const el = $(".estat", vista);
  el.innerHTML = html;
  el.hidden = false;
  el.className = "estat" + (esError ? " estat--error" : "");
}

function mostraContingut(vista, ...elements) {
  $(".estat", vista).hidden = true;
  for (const el of elements) el.hidden = false;
}

// ─── Comandes ────────────────────────────────────────────

const ESTATS = ["pendiente", "enviado", "entregado", "cancelado"];

// La direcció ve de Stripe, amb els noms de camp d'ells.
const adreca = (envio) => {
  if (!envio) return "—";
  const a = envio.direccion || {};
  const parts = [envio.nombre, a.line1, a.line2,
    [a.postal_code, a.city].filter(Boolean).join(" "), a.state, a.country].filter(Boolean);
  return (envio.zona ? `[${envio.zona}] ` : "") + (parts.length ? parts.join(", ") : "sense adreça");
};

async function carregaComandes() {
  const vista = $("#comandes");
  const comandes = await api("/admin/historial?limit=100");
  const pendents = comandes.filter((p) => (p.estado || "pendiente") === "pendiente").length;
  $('[data-compte="comandes"]').dataset.total = pendents || "";
  apuntaNous("comandes", comandes, pendents);

  // Encara no s'ha venut res: no és un error, i convé que es noti.
  if (!comandes.length) return avis(vista, "Encara no hi ha cap comanda.");

  $("tbody", vista).innerHTML = comandes.map((p) => `
    <tr>
      <td>${quan(p.createdAt)}${etiquetaNou("comandes", p.createdAt)}</td>
      <td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : "—"}</td>
      <td class="num">${((p.amount_total || 0) / 100).toFixed(2)} €</td>
      <td>${esc((p.items || []).map((i) => `${i.nombre || i.id} ×${i.cantidad}`).join(", "))}</td>
      <td>${esc(adreca(p.envio))}</td>
      <td>
        <select data-comanda="${esc(p.id)}" data-abans="${esc(p.estado || "pendiente")}" aria-label="estat de la comanda">
          ${ESTATS.map((e) => `<option value="${e}"${e === (p.estado || "pendiente") ? " selected" : ""}>${e}</option>`).join("")}
        </select>
      </td>
    </tr>`).join("");
  mostraContingut(vista, $("table", vista));
}

// Si el desat falla, el selector torna on era: així el que es veu a la pantalla
// i el que hi ha guardat no poden acabar dient coses diferents.
$("#comandes").addEventListener("change", async (e) => {
  const sel = e.target.closest("select[data-comanda]");
  if (!sel) return;
  sel.disabled = true;
  try {
    await api("/admin/pedido-estado", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: sel.dataset.comanda, estado: sel.value }),
    });
    sel.dataset.abans = sel.value;
    const pendents = $$("select[data-comanda]").filter((s) => s.value === "pendiente").length;
    const el = $('[data-compte="comandes"]');
    el.dataset.total = pendents || "";
    if (!el.classList.contains("compte--nou")) el.textContent = pendents || "";
  } catch (err) {
    sel.value = sel.dataset.abans;
    if (err instanceof SenseAcces) demanaToken("la contrasenya no és correcta: no s'ha guardat");
    else alert("No s'ha pogut guardar l'estat (" + err.message + "). Torna-ho a provar.");
  } finally {
    sel.disabled = false;
  }
});

// ─── Stock ───────────────────────────────────────────────

// El títol pot ser text solt o {ca, es, en}: aquí sempre l'ensenyem en català.
const titol = (p) => (typeof p.title === "string" ? p.title : (p.title?.ca ?? Object.values(p.title ?? {})[0] ?? ""));
const MOTIU = { inicial: "inicial", entrada: "entrada", salida: "sortida", ajuste: "ajust", venta: "venda" };

let productes = [];
let registre = [];

// Hi ha xifres escrites a la columna Afegir que encara no s'han guardat?
const stockPerGuardar = () => $$("#stock input[data-prod]").some((inp) => Math.trunc(Number(inp.value) || 0) !== 0);

async function carregaStock() {
  const vista = $("#stock");
  // Si hi ha xifres a mig escriure no es repinta: es perdrien.
  if (stockPerGuardar()) return;
  const [cataleg, stock, mov] = await Promise.all([
    fetch("../data/botiga.json").then((r) => {
      if (!r.ok) throw new Error("botiga.json: error " + r.status);
      return r.json();
    }),
    fetch("/api/stock").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    api("/admin/stock-mov"),
  ]);
  registre = mov;
  productes = (cataleg.products || []).map((p) => ({
    id: p.id,
    titol: titol(p),
    preu: typeof p.price === "number" && p.price > 0 ? p.price : null,
    moneda: cataleg.currency || "€",
    foto: (p.images || [])[0] || null,
    unitats: Number(stock[p.id]?._ ?? 0),
    venudes: mov.filter((m) => m.producto_id === p.id && m.motivo === "venta")
                .reduce((n, m) => n - Number(m.cambio), 0),
  }));
  if (!productes.length) return avis(vista, "El catàleg és buit.");

  $("tbody", vista).innerHTML = productes.map((p, i) => `
    <tr>
      <td>${p.foto ? `<img class="mini" src="../${esc(p.foto)}" alt="" loading="lazy">` : '<span class="mini"></span>'}</td>
      <td><button type="button" class="enllac" data-hist="${i}" aria-expanded="false">${esc(p.titol)}</button>${p.preu === null ? ' <span class="tag tag--avis">sense preu</span>' : ""}</td>
      <td class="num">${p.preu === null ? "—" : esc(p.preu + p.moneda)}</td>
      <td class="num">${p.unitats}</td>
      <td class="num">${p.venudes}</td>
      <td class="num"><input type="number" step="1" placeholder="0" min="-${p.unitats}"
            data-prod="${i}" aria-label="unitats que arriben de ${esc(p.titol)}"></td>
    </tr>
    <tr class="hist" data-hist-de="${i}" hidden><td></td><td colspan="5">${historial(p)}</td></tr>`).join("");
  mostraContingut(vista, $("table", vista), $("#stock-accions"));
}

function historial(p) {
  const files = registre.filter((m) => m.producto_id === p.id);
  if (!files.length) return '<p class="soft">Encara no hi ha cap moviment.</p>';
  return `<table class="registre"><tbody>${files.map((m) => `
    <tr><td>${quan(m.createdAt)}</td>
        <td class="num">${m.cambio > 0 ? "+" : ""}${esc(m.cambio)}</td>
        <td>${esc(MOTIU[m.motivo] || m.motivo)}</td>
        <td>${esc(m.nota || "")}${m.pedido_id ? ` <span class="soft">${esc(m.pedido_id)}</span>` : ""}</td></tr>`).join("")}
  </tbody></table>`;
}

// El nom d'una peça obre (o tanca) el seu registre.
$("#stock").addEventListener("click", (e) => {
  const b = e.target.closest("[data-hist]");
  if (!b) return;
  const fila = $(`[data-hist-de="${b.dataset.hist}"]`);
  fila.hidden = !fila.hidden;
  b.setAttribute("aria-expanded", String(!fila.hidden));
});

function avisStock(text, classe = "") {
  const fb = $("#stock-fb");
  fb.textContent = text;
  fb.className = "feedback" + (classe ? " feedback--" + classe : "");
}

$("#stock-guardar").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const canvis = $$("#stock input[data-prod]")
    .map((inp) => ({ p: productes[Number(inp.dataset.prod)], suma: Math.trunc(Number(inp.value) || 0) }))
    .filter((c) => c.suma !== 0);
  if (!canvis.length) return avisStock("no hi ha res a guardar");
  // No es poden treure més unitats de les que hi ha (el servidor ho deixaria a 0).
  const massa = canvis.find((c) => c.suma < -c.p.unitats);
  if (massa) return avisStock(`${massa.p.titol}: només n'hi ha ${massa.p.unitats}, no en pots treure ${-massa.suma}`, "error");

  btn.disabled = true;
  try {
    await api("/admin/stock-bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productos: canvis.map((c) => ({ id: c.p.id, suma: c.suma })), nota: $("#stock-nota").value.trim() }),
    });
    for (const inp of $$("#stock input[data-prod]")) inp.value = "";
    $("#stock-nota").value = "";
    avisStock("guardat ✓", "ok");
    await carregaStock();
  } catch (err) {
    // El que hi ha escrit a la taula es queda: amb la bona, es torna a clicar Guardar.
    if (err instanceof SenseAcces) {
      demanaToken("la contrasenya no és correcta: no s'ha guardat res");
      avisStock("no s'ha guardat: falta la contrasenya", "error");
    } else {
      avisStock(err instanceof TypeError ? "sense connexió amb el servidor" : err.message, "error");
    }
  } finally {
    btn.disabled = false;
  }
});

// ─── Missatges ───────────────────────────────────────────

async function carregaMissatges() {
  const vista = $("#missatges");
  const missatges = await api("/admin/mensajes");
  $('[data-compte="missatges"]').dataset.total = missatges.length || "";
  apuntaNous("missatges", missatges);
  if (!missatges.length) return avis(vista, "Encara no ha arribat cap missatge.");

  $(".missatges", vista).innerHTML = missatges.map((m) => `
    <li class="missatge">
      <p class="missatge__cap">
        <span>${esc(m.nombre || "sense nom")}</span>
        ${m.email ? `<a href="mailto:${esc(m.email)}?subject=${encodeURIComponent("TAT ARA")}">${esc(m.email)}</a>` : '<span class="soft">sense correu</span>'}
        <span class="soft">${quan(m.createdAt)}</span>${etiquetaNou("missatges", m.createdAt)}
      </p>
      <p class="missatge__text">${esc(m.texto)}</p>
    </li>`).join("");
  mostraContingut(vista, $(".missatges", vista));
}

// ─── Newsletter ──────────────────────────────────────────

let altes = [];

async function carregaNewsletter() {
  const vista = $("#newsletter");
  altes = await api("/admin/newsletter");
  $('[data-compte="newsletter"]').dataset.total = altes.length || "";
  apuntaNous("newsletter", altes);
  if (!altes.length) return avis(vista, "Encara no s'hi ha apuntat ningú.");

  $("tbody", vista).innerHTML = altes.map((a) => `
    <tr>
      <td>${quan(a.createdAt)}${etiquetaNou("newsletter", a.createdAt)}</td>
      <td>${esc(a.email)}</td>
    </tr>`).join("");
  // L'API en dona com a molt mil: si n'hi ha mil, potser n'hi ha més.
  const total = altes.length >= 1000 ? "les 1000 més noves" : altes.length === 1 ? "1 persona" : `${altes.length} persones`;
  $("#nl-copiar").textContent = `copiar els correus (${total})`;
  mostraContingut(vista, $("table", vista), $(".eines", vista));
}

function avisNewsletter(text, classe = "") {
  const fb = $("#nl-fb");
  fb.textContent = text;
  fb.className = "feedback" + (classe ? " feedback--" + classe : "");
}

$("#nl-copiar").addEventListener("click", async () => {
  const llista = altes.map((a) => a.email).join(", ");
  try {
    await navigator.clipboard.writeText(llista);
    avisNewsletter("copiats ✓", "ok");
  } catch {
    // Sense permís per al porta-retalls: es deixa el text seleccionat per copiar-lo a mà.
    let area = $("#nl-llista");
    if (!area) {
      area = document.createElement("textarea");
      area.id = "nl-llista";
      area.readOnly = true;
      area.rows = 4;
      $(".eines", $("#newsletter")).after(area);
    }
    area.value = llista;
    area.select();
    avisNewsletter("no s'han pogut copiar sols: estan seleccionats a sota, feu Ctrl+C / ⌘C");
  }
});

$("#nl-csv").addEventListener("click", () => {
  const cel = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const csv = ["email,data", ...altes.map((a) => `${cel(a.email)},${cel(a.createdAt)}`)].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `newsletter-tatara-${new Date().toISOString().slice(0, 10)}.csv`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ─── tot junt ────────────────────────────────────────────

const CARREGUES = { comandes: carregaComandes, stock: carregaStock, missatges: carregaMissatges, newsletter: carregaNewsletter };

let carregatA = 0;

async function carregaTot() {
  if (!token) return demanaToken();
  carregatA = Date.now();
  dins = true;
  $("#pestanyes").hidden = false;
  $("#canvia-token").hidden = false;
  mostraPestanya();

  // Cada pestanya va pel seu compte: si una falla, les altres es veuen igual.
  const resultats = await Promise.allSettled(Object.values(CARREGUES).map((f) => f()));
  let senseAcces = false;
  resultats.forEach((r, i) => {
    if (r.status === "fulfilled") return;
    if (r.reason instanceof SenseAcces) { senseAcces = true; return; }
    const id = Object.keys(CARREGUES)[i];
    const msg = r.reason instanceof TypeError ? "sense connexió amb el servidor" : r.reason.message;
    avis($("#" + id), "No s'ha pogut carregar: " + esc(msg) + ". Recarregueu la pàgina per tornar-ho a provar.", true);
  });
  if (senseAcces) {
    // S'amaga tot fins que hi hagi una contrasenya bona (les xifres a mig
    // escriure de l'stock es queden on són, amagades).
    dins = false;
    $("#pestanyes").hidden = true;
    for (const id of PESTANYES) $("#" + id).hidden = true;
    demanaToken("la contrasenya guardada no és correcta");
  }
}

// Si el panell es queda obert en una pestanya del navegador, en tornar-hi
// (passats uns minuts) es posa al dia sol, sense haver de recarregar.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && dins && Date.now() - carregatA > 3 * 60_000) carregaTot();
});

carregaTot();
