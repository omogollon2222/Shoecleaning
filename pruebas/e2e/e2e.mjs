// Prueba de punta a punta de Shoe Cleaning con los emuladores de Firebase.
// Uso: node e2e.mjs chrome|edge|firefox
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const which = process.argv[2] || "chrome";
const BIN = {
  chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  edge: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  firefox: "C:/Program Files/Mozilla Firefox/firefox.exe",
}[which];
const APP = "http://127.0.0.1:8096/";
const WWW = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../emu/www");
let web = null;
const startWeb = async () => { web = spawn("python", ["-m", "http.server", "8096", "--bind", "127.0.0.1", "--directory", WWW], { stdio: "ignore" });
  for (let i = 0; i < 40; i++) { try { const r0 = await fetch(APP, { cache: "no-store" }); await r0.arrayBuffer(); return; } catch {} await new Promise(r => setTimeout(r, 250)); } };
const stopWeb = () => { try { execSync(`taskkill /PID ${web.pid} /T /F`, { stdio: "ignore" }); } catch {} };
const PORT = {chrome: 9341, edge: 9342, firefox: 9343}[which];
const w = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const errors = [];
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  OK   " : "  FALLA", n, c ? "" : x); };

// ---------- reinicia los emuladores ----------
await fetch("http://127.0.0.1:8080/emulator/v1/projects/demo-shoecleaning/databases/(default)/documents", { method: "DELETE" });
await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-shoecleaning/accounts", { method: "DELETE" });

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "sc-" + which + "-"));
let ch, ev, nav, close, cdp = null;
await startWeb();
if (which === "firefox") {
  ch = spawn(BIN, ["--headless", "--remote-debugging-port", String(PORT), "--profile", prof, "--no-remote"], { stdio: "ignore" });
  let ws;
  for (let i = 0; i < 80; i++) { try { ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); break; } catch { ws = null; await w(250); } }
  if (!ws) throw new Error("No se pudo conectar con Firefox");
  let n = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } else if (m.method === "log.entryAdded" && m.params.level === "error") errors.push(m.params.text); };
  const send = (method, params = {}) => new Promise(r => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["log.entryAdded"] });
  const tree = await send("browsingContext.getTree", {});
  const ctx = tree.result.contexts[0].context;
  nav = async url => { await send("browsingContext.navigate", { context: ctx, url, wait: "complete" }); };
  ev = async expr => {
    const r = await send("script.evaluate", { expression: `(async () => { return JSON.stringify(await (window.__ev ? window.__ev(${JSON.stringify("(" + expr + ")")}) : (${expr}))); })()`, target: { context: ctx }, awaitPromise: true });
    if (r.error) throw new Error(r.message || r.error);
    if (r.result.type === "exception") throw new Error(JSON.stringify(r.result.exceptionDetails.text));
    const v = r.result.result.value; return v === undefined ? undefined : JSON.parse(v);
  };
  close = () => { try { ws.close(); } catch {} };
} else {
  ch = spawn(BIN, ["--headless=new", `--remote-debugging-port=${PORT}`, "--user-data-dir=" + prof, "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 80; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.some(t => t.type === "page")) break; } catch {} await w(250); }
  const page = targets.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
    else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push(m.params.entry.text + " " + (m.params.entry.url || "")); };
  const send = (method, params = {}) => new Promise(r => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); cdp = send;
  nav = async url => { await send("Page.navigate", { url }); await w(1500); };
  ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: `(async () => JSON.stringify(await (window.__ev ? window.__ev(${JSON.stringify("(" + expr + ")")}) : (${expr}))))()`, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception ? r.result.exceptionDetails.exception.description : r.result.exceptionDetails.text);
    const v = r.result.result.value; return v === undefined ? undefined : JSON.parse(v);
  };
  close = () => { try { ws.close(); } catch {} };
}

// ---------- utilidades dentro de la página ----------
const HELP = `window.__w = ms => new Promise(r => setTimeout(r, ms));
window.__until = async (f, t = 15000) => { const s = Date.now(); while (Date.now() - s < t) { try { const v = f(); if (v) return v; } catch (e) {} await __w(150); } return null; };
window.__set = (sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; };
window.__img = (color) => new Promise(res => { const c = document.createElement("canvas"); c.width = 3000; c.height = 2000; const g = c.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 3000, 2000); gr.addColorStop(0, color); gr.addColorStop(1, "#ffffff"); g.fillStyle = gr; g.fillRect(0, 0, 3000, 2000);
  for (let i = 0; i < 400; i++) { g.fillStyle = "hsl(" + (i * 37 % 360) + ",60%,50%)"; g.fillRect((i * 97) % 3000, (i * 53) % 2000, 60, 40); }
  c.toBlob(b => res(new File([b], "zapato.jpg", { type: "image/jpeg" })), "image/jpeg", 0.92); });
window.__attach = async (input, color) => { const f = await __img(color); const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true })); };
window.confirm = () => true; window.alert = () => {};
true`;
const ev0 = ev; ev = (expr) => Promise.race([ev0(expr), new Promise((_, rej) => setTimeout(() => rej(new Error("tiempo agotado en: " + expr.slice(0, 160))), 90000))]);
const help = () => ev(`(() => { ${HELP} })()`);
async function waitApp() { for (let i = 0; i < 60; i++) { try { const r = await ev(`!!window.__ev && !!document.querySelector("#view") && (document.querySelector("#gateForm") || window.__ev("me")) ? true : false`); if (r) return true; } catch {} await w(500); } return false; }
async function login(u, p) {
  await nav(APP); await waitApp(); await help();
  await ev(`(async () => { await __until(() => document.querySelector("#l_u")); __set("#l_u", ${JSON.stringify(u)}); __set("#l_p", ${JSON.stringify(p)}); document.querySelector("#gateForm").requestSubmit(); return !!(await __until(() => typeof me !== "undefined" && me && me.u, 20000)); })()`);
  await help();
}
async function logout() { await ev(`(async () => { logout(); return true; })()`).catch(() => {}); await w(3000); }

try {
  console.log(`\n=== ${which.toUpperCase()} ===`);
  await nav(APP); ok(await waitApp(), "la app carga");
  await help();
  const credit = await ev(`(() => { const c = document.querySelector(".credit"); return c ? c.innerText.replace(/\\s+/g, " ").trim() + " | " + getComputedStyle(c.querySelector("b")).fontFamily : ""; })()`);
  ok(/Engineered with pride by\s*CONSULTECAPPS/i.test(credit) && /Orbitron/.test(credit), "firma futurista «Engineered with pride by CONSULTECAPPS»", credit);

  // 1. Primer administrador con correo
  await ev(`(async () => { await __until(() => document.querySelector("#g_u")); __set("#g_n", "Dueña"); __set("#g_u", "duena@prueba.test"); __set("#g_p", "Prueba12345"); __set("#g_p2", "Prueba12345"); document.querySelector("#gateForm").requestSubmit(); return !!(await __until(() => me && me.role === "admin", 20000)); })()`);
  await help();
  const fmtB = n => "B" + String(n).padStart(6, "0");
  ok(await ev(`me && me.role === "admin" && TABS.admin.some(t => t[0] === "gastos") && !TABS.operaciones`), "administrador registrado; ya no existe el módulo Operaciones");

  // 2. Usuarios: solo Administración y Recepción
  const roles = await ev(`(async () => { go("ajustes"); await __w(400); document.querySelector("#uAdd").click(); await __w(200); const r = [...document.querySelectorAll("#u_r [data-r]")].map(b => b.dataset.r); closeSheet(); return r; })()`);
  const roleNames = await ev(`(async () => { go("ajustes"); await __w(300); document.querySelector("#uAdd").click(); await __w(200); const r = [...document.querySelectorAll("#u_r [data-r] b")].map(b => b.textContent); closeSheet(); return r; })()`);
  ok(JSON.stringify(roles) === '["admin","recepcion","pruebas"]' && roleNames.join("|") === "Administrador|Recepción|Tester", "al crear usuario se elige Administrador, Recepción o Tester (ya no Operaciones)", JSON.stringify(roleNames));
  ok(await ev(`cloudCreateUser("maria", "María", "recepcion", "Recep12345")`), "crea el usuario de recepción");

  // 3. Promociones de ejemplo y una nueva desde Ajustes
  const pr = await ev(`(async () => { go("ajustes"); await __w(300); const names = settings.promos.map(p => p.name);
    document.querySelector("#pAdd").click(); await __w(200); __set("#pr_n", "Viernes de gorras"); __set("#pr_p", "20");
    document.querySelector("#pr_d [data-d='5']").click(); document.querySelector("#pr_s [data-s='gorras']").click(); document.querySelector("#pr_save").click();
    await __until(() => settings.promos.length === 4, 8000); return { names, n: settings.promos.length, last: settings.promos[3] }; })()`);
  ok(pr.names.join("|") === "Lunes de Blanco|Miércoles de negro|Promoción cumpleañera", "vienen las 3 promociones de ejemplo", pr.names.join("|"));
  ok(pr.n === 4 && pr.last.pct === 20 && pr.last.days.join() === "5" && pr.last.services.join() === "gorras", "crea una promoción nueva desde Ajustes", JSON.stringify(pr.last));

  // 4. Insumo
  await ev(`(async () => { go("gastos"); await __w(300); document.querySelector("[data-supnew]").click(); await __w(200); __set("#su_n", "Jabón neutro"); __set("#su_u", "litros"); __set("#su_m", "2"); __set("#su_s", "5"); document.querySelector("#su_save").click(); return !!(await __until(() => supplies.some(s => s.name === "Jabón neutro" && s.stock === 5))); })()`);
  ok(await ev(`supplies.length === 1 && supplies[0].stock === 5`), "crea el insumo «Jabón neutro» con 5 litros");

  // 5. Pedido con foto por par + promoción cumpleañera (2x1) + descuento manual
  const nOrder = await ev(`(async () => {
    go("nuevo"); await __w(300);
    __set("#f_phone", "0991234567"); __set("#f_name", "Ana Prueba");
    const inc = [...document.querySelectorAll("[data-inc]")]; inc[0].click(); inc[0].click(); inc[1].click(); await __w(300);
    const slots = document.querySelectorAll("#pp_recepcion .slot").length;
    const colors = ["#c0392b", "#2980b9", "#27ae60"];
    for (let i = 0; i < 3; i++) { const inp = document.querySelector("#pp_recepcion [data-slot]"); if (!inp) break; await __attach(inp, colors[i]); await __until(() => document.querySelectorAll("#pp_recepcion .th").length === i + 1, 15000); }
    const aviso = document.querySelector("#f_aviso"); if (!aviso.checked) aviso.click();
    const sel = document.querySelector("#d_promo"); sel.value = "cumple"; sel.dispatchEvent(new Event("change", {bubbles:true})); await __until(() => document.querySelector("#d_req"));
    const before = orders.length;
    document.querySelector("#save").click(); await __w(500); const blockedReq = orders.length === before;
    document.querySelector("#d_req").click();
    document.querySelector("#d_mon").click(); await __until(() => document.querySelector("#d_mpct")); __set("#d_mpct", "20"); await __w(200);
    document.querySelector("#save").click(); await __w(500); const blocked20 = orders.length === before;
    __set("#d_mpct", "10"); await __w(200);
    document.querySelector("#save").click();
    await __until(() => orders.length > before, 20000);
    await __until(() => document.querySelector("#scrim"), 8000); closeSheet();
    const o = orders.find(x => x.name === "Ana Prueba");
    return { slots, blockedReq, blocked20, id: o && o.id, num: o && o.num, total: o && o.total, promoName: o && o.promoName, promoDisc: o && o.promoDisc, manualPct: o && o.manualPct, manualDisc: o && o.manualDisc, photos: o && o.photos };
  })()`);
  ok(nOrder.slots === 3, "un espacio de foto por cada par (2 + 1 = 3)");
  ok(nOrder.blockedReq, "con la promoción cumpleañera pide verificar el requisito antes de guardar");
  ok(nOrder.blocked20, "no deja guardar un descuento manual de 20 % (máximo 15 %)");
  ok(nOrder.promoDisc === 4 && nOrder.manualPct === 10 && nOrder.manualDisc === 0.85 && nOrder.total === 7.65 && nOrder.promoName === "Promoción cumpleañera",
    `2x1 regala el par más económico ($4) y el manual 10 % va sobre el resto: total $${nOrder.total}`, JSON.stringify(nOrder));
  ok(nOrder.photos && nOrder.photos.recepcion === 3, "el pedido se guarda con 3 fotos de recepción");
  const orderId = nOrder.id;
  ok(nOrder.num === "B000574", `el primer pedido toma el consecutivo ${nOrder.num} (sin PEND ni saltos)`);

  // 5b. Cámara y galería, express, fecha y hora de entrega
  const ex2 = await ev(`(async () => {
    go("nuevo"); await __w(400);
    __set("#f_phone", "0995550000"); __set("#f_name", "Cliente Express");
    document.querySelectorAll("[data-inc]")[0].click(); await __w(300);
    const cam = [...document.querySelectorAll("#pp_recepcion input[capture]")].length, gal = document.querySelectorAll("#pp_recepcion label.gal").length;
    const tot = () => Math.round(parseFloat(document.querySelector("#totals .big span:last-child").textContent.replace("$","")) * 100) / 100;
    const before = tot();
    document.querySelector("[data-exp='clasicos']").click(); await __w(300);
    const after = tot();
    const hasExpressRow = /Servicio express/.test(document.querySelector("#totals").innerText);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
    __set("#f_time", ""); document.querySelector("#save").click(); await __w(400);
    const toasts = [...document.querySelectorAll(".toast")].map(t => t.textContent).join(" | "); const needTime = /hora/i.test(toasts);
    const d = new Date(Date.now() + 2 * 86400000); const ds = d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
    __set("#f_due", ds); __set("#f_time", "16:30");
    const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 15000);
    const wa = (document.querySelector("#scrim a.wa") || {}).href || ""; closeSheet();
    const o = orders.find(x => x.name === "Cliente Express");
    return { cam, gal, before, after, hasExpressRow, needTime, num: o.num, expressFee: o.expressFee, dueTime: o.dueTime, total: o.total, txt: dueTxt(o), wa: decodeURIComponent(wa) };
  })()`);
  ok(ex2.cam >= 1 && ex2.gal >= 1, `cada par tiene botón de Cámara (capture) y de Galería: ${ex2.cam} cámaras, ${ex2.gal} galerías`);
  ok(Math.round((ex2.after - ex2.before) * 100) === 100 && ex2.hasExpressRow && ex2.expressFee === 1, `servicio express suma $1: $${ex2.before} → $${ex2.after}`, JSON.stringify(ex2));
  ok(ex2.needTime && ex2.dueTime === "16:30" && /4:30 p\. m\./.test(ex2.txt), `pide la hora de entrega y la muestra: «${ex2.txt}»`, JSON.stringify(ex2));
  ok(ex2.num === "B000575" && /Servicio express: entrega el MISMO DÍA \(\+\$1\.00\)/.test(ex2.wa) && /B000575/.test(ex2.wa), "el consecutivo sigue en orden (B000575) y el WhatsApp dice que el servicio express es entrega el MISMO DÍA", JSON.stringify(ex2));

  // 5c. Express por número de pares y comprobante de transferencia
  const xp = await ev(`(async () => {
    go("nuevo"); await __w(400);
    __set("#f_phone", "0996660000"); __set("#f_name", "Cliente Tres Pares");
    for (let i = 0; i < 3; i++) document.querySelectorAll("[data-inc]")[0].click(); await __w(300);
    const tot = () => Math.round(parseFloat(document.querySelector("#totals .big span:last-child").textContent.replace("$","")) * 100) / 100;
    const base = tot();
    document.querySelector("[data-exp='clasicos']").click(); await __w(300);
    const dueAfter = document.querySelector("#f_due").value, timeAfter = document.querySelector("#f_time").value, todayS = todayStr();
    const all = { n: (document.querySelector("#expsum").innerText.match(/(\\d+) pares?/) || [])[1], total: tot(), rowOn: document.querySelector("[data-exp='clasicos']").closest(".svc").classList.contains("exp") };
    document.querySelector("[data-exp='clasicos']").click(); await __w(200);
    const off = { sum: document.querySelector("#expsum").innerText.trim(), total: tot() };
    document.querySelector("[data-exp='clasicos']").click(); await __w(200);
    const hadBox0 = !!document.querySelector("#pfw_in .proofbox");
    __set("#f_method", "Transferencia"); await __w(300);
    const hasBox = !!document.querySelector("#pfw_in .proofbox"), camInput = !!document.querySelector("#pfw_in input[capture]");
    await __attach(document.querySelector("#pfw_in input[data-pf]"), "#2c3e50"); await __until(() => document.querySelector("#pfw_in .proofprev img"), 15000);
    const kb = parseInt(document.querySelector("#pfw_in .proofprev small").textContent);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
    const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 15000);
    const wa = decodeURIComponent((document.querySelector("#scrim a.wa") || {}).href || "");
    const sheetTxt = document.querySelector("#scrim").innerText, pdfBtn = !!document.querySelector("#rcPdf2"), addBtn = !!document.querySelector("#addPh2"); closeSheet();
    const o = orders.find(x => x.name === "Cliente Tres Pares");
    return { dueAfter, timeAfter, todayS, sheetTxt, pdfBtn, addBtn, base, all, off, hadBox0, hasBox, camInput, kb, id: o.id, num: o.num, pairs: o.expressPairs, fee: o.expressFee, total: o.total, proofs: o.proofs, wa };
  })()`);
  ok(xp.all.n === "3" && xp.all.total === xp.base + 3 && xp.all.rowOn && xp.off.sum === "" && xp.off.total === xp.base, `casilla express frente al producto: marcada → sus 3 pares +$3; desmarcada → sin costo (total $${xp.all.total} / $${xp.off.total})`, JSON.stringify(xp));
  ok(xp.pairs === 3 && xp.fee === 3 && xp.total === xp.base + 3 && /Servicio express: entrega el MISMO DÍA \(\+\$3\.00\)/.test(xp.wa), "el pedido guarda 3 pares express ($3) y el WhatsApp lo dice", JSON.stringify(xp));
  ok(xp.dueAfter === xp.todayS && xp.timeAfter > "00:00", `al activar express la entrega pasa a HOY (${xp.dueAfter} ${xp.timeAfter}): express es entrega el mismo día`, JSON.stringify(xp));
  ok(xp.pdfBtn && xp.addBtn && /agregar las fotos después/.test(xp.sheetTxt), "al registrar sin fotos ofrece el recibo en PDF y agregar las fotos después", xp.sheetTxt);
  ok(!xp.hadBox0 && xp.hasBox && xp.camInput && xp.kb > 0 && xp.kb < 100 && xp.proofs === 1, `el comprobante solo aparece con Transferencia, con cámara y galería; pesa ${xp.kb} KB`, JSON.stringify(xp));
  const rcp = await ev(`(async () => {
    const sn = await fb.collection("receipts").where("ref","==",${JSON.stringify(xp.id)}).get(); const cloudList = sn.docs.map(d => d.data()); const local = await rByRef(${JSON.stringify(xp.id)});
    const o = orders.find(x => x.id === ${JSON.stringify(xp.id)});
    orderSheet(o.id); await __until(() => document.querySelectorAll("#prbox .thb").length === 1, 15000);
    const shown = document.querySelectorAll("#prbox .thb").length, hasAdd = !!document.querySelector("#prbox input[data-addpf]");
    document.querySelector("#prbox .thb").click(); await __w(400); const opened = !!document.querySelector(".lightbox img"); document.querySelector(".lightbox").click(); closeSheet();
    const names = receiptFiles(await loadReceipts(o.id)).map(f => f.name);
    return { cloud: cloudList.length, local: local.length, kind: cloudList[0] && cloudList[0].kind, size: cloudList[0] && cloudList[0].data.length, fmt: cloudList[0] && cloudList[0].data.slice(5, 15), same: !!cloudList[0] && !!local[0] && cloudList[0].id === local[0].id, shown, hasAdd, opened, names, num: o.num };
  })()`);
  ok(rcp.cloud === 1 && rcp.local === 1 && rcp.same && rcp.kind === "abono" && rcp.size < 100000, `el comprobante queda en la nube y en el equipo (${rcp.fmt}, ${Math.round(rcp.size * 0.75 / 1024)} KB)`, JSON.stringify(rcp));
  ok(rcp.shown === 1 && rcp.hasAdd && rcp.opened && rcp.names.length === 1 && rcp.names[0].startsWith(rcp.num + "_comprobante-abono_1."), `la ficha muestra el comprobante, se amplía y el ZIP lo nombra con el ticket: ${rcp.names[0]}`, JSON.stringify(rcp));
  const dv = await ev(`(async () => {
    go("nuevo"); await __w(400); __set("#f_phone", "0996661111"); __set("#f_name", "Cliente Saldo Transferencia"); document.querySelectorAll("[data-inc]")[0].click(); await __w(200);
    document.querySelector("[data-ab=nada]").click(); await __w(500);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
    const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 15000); closeSheet();
    const o0 = orders.find(x => x.name === "Cliente Saldo Transferencia");
    await advance(o0.id); await __w(700); await advance(o0.id); await __w(700); closeSheet();
    await advance(o0.id); await __until(() => document.querySelector("#doDeliver"), 8000);
    const before = !!document.querySelector("#pfw_out .proofbox");
    document.querySelectorAll("#dm button")[1].click(); await __w(300);
    const shown = !!document.querySelector("#pfw_out .proofbox");
    await __attach(document.querySelector("#pfw_out input[data-pf]"), "#8e44ad"); await __until(() => document.querySelector("#pfw_out .proofprev img"), 15000);
    document.querySelector("#doDeliver").click();
    await __until(() => orders.find(x => x.id === o0.id).status === "entregado", 15000); await __w(600); closeSheet();
    const o = orders.find(x => x.id === o0.id); const rl = await rByRef(o.id);
    return { before, shown, status: o.status, mf: o.methodFinal, proofs: o.proofs, kinds: rl.map(r => r.kind) };
  })()`);
  ok(!dv.before && dv.shown && dv.status === "entregado" && dv.mf === "Transferencia" && dv.proofs === 1 && dv.kinds.join() === "saldo", "al entregar con saldo por Transferencia pide el comprobante y lo guarda (saldo)", JSON.stringify(dv));

  // 5c2. Express POR ARTÍCULO: cada artículo del pedido con su propio selector
  const ea = await ev(`(async () => {
    go("nuevo"); await __w(400);
    __set("#f_phone", "0996662222"); __set("#f_name", "Cliente Express Articulos");
    const inc = [...document.querySelectorAll("[data-inc]")]; inc[0].click(); inc[0].click(); inc[4].click(); await __w(300);   // 2 zapatos clásicos + 1 gorra
    const tot = () => Math.round(parseFloat(document.querySelector("#totals .big span:last-child").textContent.replace("$", "")) * 100) / 100;
    const base = tot();
    const boxes = document.querySelectorAll(".svc [data-exp]").length;
    document.querySelector("[data-exp='clasicos']").click(); await __w(200);
    const c2 = { sum: document.querySelector("#expsum").innerText, total: tot() };
    document.querySelector("[data-exp='gorras']").click(); await __w(200);
    const all3 = { total: tot() };
    document.querySelector("[data-exp='gorras']").click(); await __w(200);                    // la gorra no es express
    const some = { total: tot() };
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
    const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 15000);
    const wa = decodeURIComponent((document.querySelector("#scrim a.wa") || {}).href || ""); closeSheet();
    const o = orders.find(x => x.name === "Cliente Express Articulos");
    return { base, boxes, c2, all3, some, fee: o.expressFee, pairs: o.expressPairs, exp: o.items.map(i => i.key + ":" + (i.exp || 0)).join(","), total: o.total, wa, txt: itemsText(o) };
  })()`);
  ok(ea.boxes >= 5 && ea.c2.total === ea.base + 2 && /2 pares con servicio express/.test(ea.c2.sum) && ea.all3.total === ea.base + 3 && ea.some.total === ea.base + 2, `cada producto tiene su casilla express (${ea.boxes}); zapatos (2 pares) +$2, con la gorra +$3, solo zapatos +$2`, JSON.stringify(ea));
  ok(ea.fee === 2 && ea.pairs === 2 && ea.exp === "clasicos:2,gorras:0" && ea.total === ea.base + 2, `el pedido guarda el express solo de los zapatos: ${ea.exp}`, JSON.stringify(ea));
  ok(/entrega el MISMO DÍA — 2 Zapatos clásicos \(\+\$2\.00\)/.test(ea.wa) && /\(⚡2 express\)/.test(ea.txt), "el WhatsApp detalla qué artículo es express y entrega el mismo día", ea.wa);

  // 5c3. El costo del express se cambia en Ajustes
  const fe = await ev(`(async () => {
    go("ajustes"); await __w(500);
    const hasField = !!document.querySelector("#s_ex"), shown = document.querySelector("#s_ex").value;
    __set("#s_ex", "2,50"); await saveSettingsForm(); await __w(600);
    const saved = settings.expressFee;
    go("nuevo"); await __w(400);
    __set("#f_phone", "0996663333"); __set("#f_name", "Cliente Costo Express");
    document.querySelectorAll("[data-inc]")[0].click(); await __w(200);
    const tot = () => Math.round(parseFloat(document.querySelector("#totals .big span:last-child").textContent.replace("$", "")) * 100) / 100;
    const base = tot(); const label = document.querySelector("[data-exp='clasicos']").closest(".expc").innerText;
    document.querySelector("[data-exp='clasicos']").click(); await __w(200);
    const after = tot(); draft = null;
    go("ajustes"); await __w(500); __set("#s_ex", "1"); await saveSettingsForm(); await __w(600);
    return { hasField, shown, saved, base, after, label, back: settings.expressFee };
  })()`);
  ok(fe.hasField && fe.shown === "1.00" && fe.saved === 2.5 && Math.round((fe.after - fe.base) * 100) === 250 && /\$2\.50/.test(fe.label) && fe.back === 1, `el costo del express se cambia en Ajustes ($1.00 → $2.50: el pedido suma $${(fe.after - fe.base).toFixed(2)} y la casilla lo dice) y se vuelve a dejar en $1`, JSON.stringify(fe));

  // 5c4. Editar un pedido ya registrado: datos del cliente y fotos que faltan
  const ed = await ev(`(async () => {
    filter = "recibido"; go("pedidos"); await __w(500);
    const o0 = orders.find(x => x.name === "Cliente Express Articulos"); const id = o0.id, ph0 = (o0.photos || {}).recepcion || 0;
    const hasBtn = !!document.querySelector("[data-edit='" + id + "']");
    editSheet(id); await __w(400);
    const fields = ["#e_name", "#e_phone", "#e_notes", "#e_save", "#phbox"].every(s => !!document.querySelector(s));
    __set("#e_name", "Cliente Editado"); __set("#e_phone", "0997770000"); __set("#e_notes", "Cordones extra");
    await __attach(document.querySelector("#phbox input[data-addph]"), "#16a085"); await __until(() => ((orders.find(x => x.id === id).photos || {}).recepcion || 0) > ph0, 15000);
    document.querySelector("#e_save").click(); await __w(600);
    const o1 = orders.find(x => x.id === id);
    editSheet(id); await __w(300); __set("#e_phone", "12"); document.querySelector("#e_save").click(); await __w(300);
    const badPhone = !!document.querySelector("#e_save") && /teléfono válido/.test(document.body.innerText); closeSheet();
    return { hasBtn, fields, name: o1.name, phone: o1.phone, key: o1.phoneKey, notes: o1.notes, ph0, ph1: (o1.photos || {}).recepcion, total: o1.total, badPhone, srv: (await ordersCol.doc(id).get({ source: "server" })).data().name };
  })()`);
  ok(ed.hasBtn && ed.fields, "cada pedido tiene el botón Editar y su hoja pide nombre, teléfono, notas y fotos", JSON.stringify(ed));
  ok(ed.name === "Cliente Editado" && ed.phone === "0997770000" && ed.key === "0997770000" && ed.notes === "Cordones extra" && ed.srv === "Cliente Editado" && ed.total > 0, "editar corrige nombre, teléfono y notas (se guarda también en la nube) sin tocar el total", JSON.stringify(ed));
  ok(ed.ph1 === ed.ph0 + 1 && ed.badPhone, `desde Editar se agrega la foto que faltaba (${ed.ph0} → ${ed.ph1}) y no deja guardar un teléfono inválido`, JSON.stringify(ed));

  // 5d. Recibo en PDF (sin fotos y luego con fotos), tarjeta de fidelidad (6 pares = lavada gratis) y revisión de consecutivos
  const cnt = `(s => (s.match(/\\/DCTDecode/g) || []).length)`;
  const pdf = await ev(`(async () => {
    const str = b => { let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
    const ana = orders.find(x => x.name === "Ana Prueba"), nofoto = orders.find(x => x.name === "Cliente Express");
    const wp = await reciboPDF(ana), wo = await reciboPDF(nofoto), a = str(wp), b = str(wo);
    return { head: a.slice(0, 5), imgsWith: (a.match(/\\/DCTDecode/g) || []).length, imgsWithout: (b.match(/\\/DCTDecode/g) || []).length, sizeWith: wp.length, sizeWithout: wo.length, hasNum: a.includes(ana.num), hasExpress: b.includes("EXPRESS") };
  })()`);
  ok(pdf.head === "%PDF-" && pdf.imgsWith === 3 && pdf.imgsWithout === 0 && pdf.sizeWith > pdf.sizeWithout + 20000 && pdf.hasNum && pdf.hasExpress, `recibo PDF: sin fotos ${Math.round(pdf.sizeWithout / 1024)} KB; con 3 fotos ${Math.round(pdf.sizeWith / 1024)} KB y las incluye; marca el express`, JSON.stringify(pdf));
  const later = await ev(`(async () => {
    const str = b => { let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
    const o = orders.find(x => x.id === ${JSON.stringify(xp.id)});
    const s0 = str(await reciboPDF(o));
    orderSheet(o.id); await __until(() => document.querySelectorAll("#phbox [data-addph]").length >= 2, 15000);
    for (let k = 0; k < 2; k++) { const inp = document.querySelector("#phbox [data-addph]"); await __attach(inp, ["#c0392b", "#27ae60"][k]); await __until(() => (orders.find(x => x.id === o.id).photos || {}).recepcion >= k + 1, 20000); await __w(900); }
    const o2 = orders.find(x => x.id === o.id); const btn = !!document.querySelector("#rcPdf"); closeSheet();
    const s1 = str(await reciboPDF(o2));
    return { before: (s0.match(/\\/DCTDecode/g) || []).length, after: (s1.match(/\\/DCTDecode/g) || []).length, count: (o2.photos || {}).recepcion, btn };
  })()`);
  ok(later.before === 0 && later.after === 2 && later.count === 2 && later.btn, "se genera el recibo sin fotos, luego se agregan 2 fotos desde el pedido y el recibo nuevo ya las incluye", JSON.stringify(later));
  const lt = await ev(`(async () => {
    const mkOrder = async (name, q, daysAgo) => { const id = uid(); await fb.collection("orders").doc(id).set({ id, num: "H" + id.slice(-5), name, phone: "0993330000", phoneKey: phoneKey("0993330000"), items: [{ key: "clasicos", label: "Zapatos clásicos", qty: q, price: 4 }], subtotal: 4 * q, total: 4 * q, abono: 4 * q, paidFull: true, status: "entregado", createdAt: Date.now() - daysAgo * 86400000, createdBy: me.u, photos: { recepcion: 0, entrega: 0 }, avisoOk: true, discount: 0 }); };
    await mkOrder("Cliente Fiel", 3, 20); await mkOrder("Cliente Fiel", 2, 10);
    await __until(() => orders.filter(o => o.name === "Cliente Fiel").length === 2, 10000);
    const l5 = loyalty("0993330000");
    await mkOrder("Cliente Fiel", 1, 5); await __until(() => orders.filter(o => o.name === "Cliente Fiel").length === 3, 10000);
    const l6 = loyalty("0993330000");
    go("nuevo"); await __w(400); __set("#f_phone", "0993330000"); await __w(500);
    const rewardShown = !!document.querySelector("#reward .reward") && /Lavada gratis/.test(document.querySelector("#reward").innerText);
    document.querySelectorAll("[data-inc]")[0].click(); document.querySelectorAll("[data-inc]")[0].click(); await __w(300);
    const total = Math.round(parseFloat(document.querySelector("#totals .big span:last-child").textContent.replace("$", "")) * 100) / 100;
    const row = /Lavada gratis/.test(document.querySelector("#totals").innerText);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
    const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 15000);
    const wa = decodeURIComponent((document.querySelector("#scrim a.wa") || {}).href || ""); closeSheet();
    const o = orders.find(x => x.name === "Cliente Fiel" && x.loyaltyRedeemed); const after = loyalty("0993330000");
    return { l5: [l5.pairs, l5.eligible], l6: [l6.pairs, l6.eligible], rewardShown, total, row, redeemed: !!o, disc: o && o.discount, wa, after: [after.pairs, after.eligible] };
  })()`);
  ok(lt.l5.join() === "5,false" && lt.l6.join() === "6,true", `tarjeta de fidelidad por pares: con 5 pares todavía no (${lt.l5}), con 6 pares tiene lavada gratis (${lt.l6})`, JSON.stringify(lt));
  ok(lt.rewardShown && lt.row && lt.total === 4 && lt.redeemed && lt.disc === 4 && /va por nuestra cuenta/.test(lt.wa) && lt.after.join() === "0,false", `la lavada gratis descuenta el par más económico (2 pares $8 → $${lt.total}), queda en el pedido y la tarjeta empieza de nuevo`, JSON.stringify(lt));
  const cn = await ev(`(async () => {
    const H0 = (await fb.doc("config/settings").get()).data().nextNumber;
    const mk = async (num, name) => { const id = uid(); await fb.collection("orders").doc(id).set({ id, num, name, phone: "0994440000", phoneKey: phoneKey("0994440000"), items: [{ key: "clasicos", label: "Zapatos clásicos", qty: 1, price: 4 }], subtotal: 4, total: 4, abono: 4, paidFull: true, status: "entregado", createdAt: Date.now(), createdBy: me.u, photos: { recepcion: 0, entrega: 0 }, avisoOk: true }); return id; };
    await mk("BP1123-1351UE", "Angela Dorado");
    const lastReal = Math.max(...orders.map(o => /^B\\d{6}$/.test(o.num) ? parseInt(o.num.slice(1), 10) : 0));
    await mk("B" + String(lastReal).padStart(6, "0"), "Repetido Uno");
    await fb.doc("config/settings").update({ nextNumber: H0 + 60 });
    await __until(() => settings.nextNumber === H0 + 60 && orders.some(o => o.name === "Angela Dorado") && orders.some(o => o.name === "Repetido Uno"), 15000);
    go("ajustes"); await __w(700);
    const txt = document.querySelector("#view").innerText, rep = numReport();
    document.querySelector("[data-numfix]").click(); await __until(() => settings.nextNumber === numReport().max + 1, 15000); await __w(600);
    const srv = (await fb.doc("config/settings").get({ source: "server" })).data().nextNumber;
    return { adelantado: /adelantado/.test(txt), raro: rep.odd.some(o => o.num === "BP1123-1351UE") && /formato/.test(txt), dup: rep.dups.length >= 1 && /repetidos/.test(txt), srv, expect: rep.max + 1, tick: /Los números van seguidos/.test(document.querySelector("#view").innerText) };
  })()`);
  ok(cn.adelantado && cn.raro && cn.dup, "la revisión de consecutivos detecta contador adelantado, número raro (BP1123-…) y repetidos", JSON.stringify(cn));
  ok(cn.srv === cn.expect, `el botón «Poner el contador en …» deja el próximo número justo después del último (${cn.srv})`, JSON.stringify(cn));

  // 6. Fotos livianas y respaldo ZIP con el N° de ticket
  const ph = await ev(`(async () => { const t = await loadThumbs(${JSON.stringify(orderId)}); const f = await Promise.all(t.map(x => loadFull(x.id)));
    const sn = await fb.collection("photos").where("orderId","==",${JSON.stringify(orderId)}).get(); const files = photoFiles(sn.docs.map(d => d.data()));
    const zip = new Uint8Array(await zipFiles(files).arrayBuffer()); let entries = 0; for (let i = 0; i < zip.length - 3; i++) if (zip[i] === 0x50 && zip[i+1] === 0x4b && zip[i+2] === 1 && zip[i+3] === 2) entries++;
    return { n: t.length, tsz: t.map(x => x.data.length), fsz: f.map(x => x.length), ffmt: f.map(x => x.slice(5, 15)), names: files.map(x => x.name), sig: String.fromCharCode(zip[0], zip[1]), entries }; })()`);
  ok(ph.n === 3 && ph.tsz.every(x => x < 19000) && ph.fsz.every(x => x < 110000), `fotos livianas: miniaturas ${Math.max(...ph.tsz)} B, fotos ${Math.max(...ph.fsz)} B (${ph.ffmt[0]})`);
  ok(ph.sig === "PK" && ph.entries === 3 && ph.names.every(n => n.startsWith(nOrder.num + "_recepcion_")), `respaldo ZIP con el N° de ticket en el nombre: ${ph.names[0]}`, JSON.stringify(ph.names));

  // 7. Gastos y cierre de caja
  const gx = await ev(`(async () => {
    go("gastos"); await __w(300);
    document.querySelector("[data-expnew]").click(); await __until(() => document.querySelector("#ex_d"));
    __set("#ex_d", "Jabón para la semana"); __set("#ex_a", "12,50"); __set("[data-lq='0']", "3");
    document.querySelector("#ex_save").click(); await __until(() => expenses.length === 1 && supplies[0].stock === 8, 15000);
    await __until(() => !document.querySelector("#scrim") && document.querySelector("[data-expnew]"), 10000);
    document.querySelector("[data-expnew]").click(); await __until(() => document.querySelector("#ex_cat"));
    document.querySelector("#ex_cat [data-c='almuerzos']").click(); await __w(200);
    __set("#ex_d", "Almuerzo del personal"); __set("#ex_a", "9"); document.querySelector("#ex_save").click();
    await __until(() => expenses.length === 2, 15000); return { n: expenses.length, stock: supplies[0].stock, total: sumExp(expenses) }; })()`);
  ok(gx.n === 2 && gx.stock === 8 && gx.total === 21.5, "gastos: compra de insumos (+3 → 8 litros) y almuerzo; total $21.50", JSON.stringify(gx));
  const cj = await ev(`(() => { const d = cierreData(todayStr()); return { efe: d.efe, gEfe: d.gEfe, efeCaja: d.efeCaja, pdf: cierrePDF(d, {contado:null, obs:""}).length, ex: execPDF(execData("hoy", false)).length }; })()`);
  ok(cj.gEfe === 21.5 && Math.abs(cj.efeCaja - (cj.efe - 21.5)) < 0.01 && cj.pdf > 2000 && cj.ex > 2000, `cierre de caja (efectivo ${cj.efe} − gastos 21,50 = ${cj.efeCaja}) y PDF`);

  const gp = await ev(`(async () => { go("gastos"); await __w(300); document.querySelector("[data-expnew]").click(); await __until(() => document.querySelector("#ex_d"));
    document.querySelector("#ex_cat [data-c='otros']").click(); await __w(200);
    __set("#ex_d", "Pago por transferencia"); __set("#ex_a", "7"); const bef = !!document.querySelector("#pfw_exp .proofbox");
    __set("#ex_m", "Transferencia"); await __w(300); const shown = !!document.querySelector("#pfw_exp .proofbox");
    await __attach(document.querySelector("#pfw_exp input[data-pf]"), "#16a085"); await __until(() => document.querySelector("#pfw_exp .proofprev img"), 15000);
    document.querySelector("#ex_save").click(); await __until(() => expenses.some(e => e.desc === "Pago por transferencia"), 15000); await __w(600);
    const e = expenses.find(x => x.desc === "Pago por transferencia"); const rl = await rByRef(e.id); const sn = await fb.collection("receipts").where("ref","==",e.id).get();
    return { bef, shown, proof: !!e.proof, local: rl.length, cloud: sn.size, kind: rl[0] && rl[0].kind, ok: !!rl[0] && rl[0].id === e.proof };
  })()`);
  ok(!gp.bef && gp.shown && gp.proof && gp.local === 1 && gp.cloud === 1 && gp.kind === "gasto" && gp.ok, "un gasto pagado por Transferencia también guarda su comprobante (nube y equipo)", JSON.stringify(gp));
  const pg = await ev(`(async () => {
    const img = await compressReceipt(await __img("#bbbbbb")); const old = { id: "oldrec1", ref: "zz", kind: "abono", num: "B000001", data: img, at: Date.now() - 100 * 86400000, by: "duena" };
    const keep = { id: "keeprec1", ref: "zz", kind: "abono", num: "B000002", data: img, at: Date.now() - 80 * 86400000, by: "duena" };
    for (const r of [old, keep]) { await rPut(r); await fb.collection("receipts").doc(r.id).set(r); }
    localStorage.removeItem("sc_purger_" + (me.uid || me.u));
    const n = await purgeOldReceipts();
    const cOld = await fb.collection("receipts").doc("oldrec1").get({ source: "server" }), cKeep = await fb.collection("receipts").doc("keeprec1").get({ source: "server" });
    const lOld = await rByRef("zz");
    return { n, cloudOld: cOld.exists, cloudKeep: cKeep.exists, localIds: lOld.map(r => r.id).join() };
  })()`);
  ok(pg.n >= 1 && !pg.cloudOld && pg.cloudKeep && pg.localIds === "keeprec1", "pasados 90 días el comprobante se borra de la nube y del equipo; el de 80 días se conserva", JSON.stringify(pg));

  // 8. Recepción: Taller (producción y listo), miniaturas, insumos, entrega
  await logout(); await login("maria", "Recep12345");
  const rc = await ev(`(async () => {
    const out = { role: me.role, taller: allowed("cola"), gastos: allowed("gastos") };
    await __until(() => orders.some(o => o.id === ${JSON.stringify(orderId)}) && supplies.length, 15000);
    go("cola"); await __w(400); out.enTaller = document.querySelectorAll("#view .ticket").length;
    orderSheet(${JSON.stringify(orderId)}); await __until(() => document.querySelectorAll("#phbox .thb").length === 3, 15000);
    out.thumbs = document.querySelectorAll("#phbox .thb").length; out.zipBtn = !!document.querySelector("#phZip");
    const tlen = document.querySelector("#phbox .thb img").src.length; document.querySelector("#phbox .thb").click();
    await __until(() => { const i = document.querySelector(".lightbox img"); return i && i.src.length > tlen; }, 15000);
    out.full = document.querySelector(".lightbox img").src.length > tlen * 2; document.querySelector(".lightbox").click(); closeSheet();
    await advance(${JSON.stringify(orderId)}); await __w(600); out.st1 = orders.find(o => o.id === ${JSON.stringify(orderId)}).status;
    await advance(${JSON.stringify(orderId)}); await __w(600); out.st2 = orders.find(o => o.id === ${JSON.stringify(orderId)}).status; closeSheet();
    go("gastos"); await __w(300); document.querySelector("[data-use]").click(); await __w(200); __set("#us_q", "1"); document.querySelector("#us_ok").click();
    await __until(() => supplies[0].stock === 7, 15000); out.stock = supplies[0].stock;
    go("entregas"); await __w(300);
    await advance(${JSON.stringify(orderId)}); await __until(() => document.querySelector("#doDeliver"), 8000);
    await __until(() => document.querySelectorAll("#pp_entrega img.ref").length === 3, 15000); out.refs = document.querySelectorAll("#pp_entrega img.ref").length;
    for (let i = 0; i < 3; i++) { const inp = document.querySelector("#pp_entrega [data-slot]"); if (!inp) break; await __attach(inp, "#8e44ad"); await __until(() => document.querySelectorAll("#pp_entrega .th").length === i + 1, 15000); }
    document.querySelector("#doDeliver").click();
    await __until(() => orders.find(x => x.id === ${JSON.stringify(orderId)}).status === "entregado", 15000);
    const o = orders.find(x => x.id === ${JSON.stringify(orderId)}); out.status = o.status; out.photos = o.photos; closeSheet();
    return out; })()`);
  ok(rc.role === "recepcion" && rc.taller && rc.gastos && rc.enTaller >= 1, "recepción tiene la pestaña Taller con los pedidos por producir", JSON.stringify(rc));
  ok(rc.thumbs === 3 && rc.full && rc.zipBtn, "recepción ve miniaturas, abre la foto grande y puede descargar las fotos del ticket");
  ok(rc.st1 === "produccion" && rc.st2 === "listo", "recepción pasa el pedido a producción y luego a listo", rc.st1 + " → " + rc.st2);
  ok(rc.stock === 7, "recepción registra uso de insumo (8 → 7)");
  ok(rc.refs === 3 && rc.status === "entregado" && rc.photos && rc.photos.entrega === 3, "entrega con foto por par comparando con la llegada");

  // 9. Sin internet (Chrome y Edge permiten cortar la red de la página)
  if (cdp) {
    const pre = await ev(`(async () => { await navigator.serviceWorker.ready; const ks = await caches.keys(); const c = await caches.open(ks.find(k => k.startsWith("shoe-cleaning"))); const urls = (await c.keys()).map(r => r.url);
      return { fbLibs: urls.filter(u => u.includes("firebasejs")).length, app: urls.some(u => u.endsWith("/app.js")), next: await fb.doc("config/settings").get().then(d => d.data().nextNumber) }; })()`);
    ok(pre.fbLibs === 3 && pre.app, `la app y Firebase quedan guardados en el equipo; próximo consecutivo en la nube: ${pre.next}`, JSON.stringify(pre));
    for (let k = 0; k < 3; k++) { await nav(APP); await waitApp(); await help(); await ev(`(async () => !!(await __until(() => me && orders.length, 15000)))()`); await w(1500); }
    const nx = await ev(`fb.doc("config/settings").get().then(d => d.data().nextNumber)`);
    ok(nx === pre.next, `abrir la app 3 veces no gasta números (siguen en ${nx})`, `antes ${pre.next}, después ${nx}`);
    stopWeb(); await cdp("Network.enable"); await cdp("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp("Page.reload", {}); await w(3000); const back = await waitApp(); await help();
    const off = await ev(`(async () => { await __until(() => me && orders.length, 20000);
      const out = { online: navigator.onLine, me: me && me.u, orders: orders.length };
      const reg = async (name, color) => { go("nuevo"); await __w(300); __set("#f_phone", "0987654321"); __set("#f_name", name);
        document.querySelectorAll("[data-inc]")[0].click(); await __w(200);
        await __attach(document.querySelector("#pp_recepcion [data-slot]"), color); await __until(() => document.querySelectorAll("#pp_recepcion .th").length === 1, 15000);
        const a = document.querySelector("#f_aviso"); if (!a.checked) a.click();
        const before = orders.length; document.querySelector("#save").click();
        await __until(() => orders.length > before && document.querySelector("#scrim"), 15000); const msg = document.querySelector("#scrim").innerText; closeSheet();
        const o = orders.find(x => x.name === name); return { id: o.id, num: o.num, msg }; };
      const t0 = Date.now(); out.a = await reg("Sin Internet Uno", "#34495e"); out.ms = Date.now() - t0; out.b = await reg("Sin Internet Dos", "#16a085");
      go("gastos"); await __w(300); document.querySelector("[data-expnew]").click(); await __until(() => document.querySelector("#ex_cat"));
      document.querySelector("#ex_cat [data-c='otros']").click(); await __w(200); __set("#ex_d", "Gasto sin internet"); __set("#ex_a", "2"); document.querySelector("#ex_save").click();
      await __until(() => expenses.some(e => e.desc === "Gasto sin internet"), 10000); out.exp = true;
      out.sync = document.querySelector("#sync").textContent;
      await logout(); out.stillIn = !!me;
      return out; })()`);
    ok(back && off.me === "maria" && off.orders > 0 && off.online === false, "sin internet la app vuelve a abrir con la sesión y los pedidos guardados en el equipo", JSON.stringify(off));
    ok(off.a.id && off.ms < 10000 && /PEND-/.test(off.a.num) && /PEND-/.test(off.b.num) && /por asignar/.test(off.a.msg), `sin internet registra pedidos con foto (${off.ms} ms) y quedan «por asignar» (${off.a.num})`, JSON.stringify(off.a));
    ok(off.exp && /Sin internet/.test(off.sync || ""), `sin internet registra gastos; arriba dice «${off.sync}»`);
    ok(off.stillIn, "no deja cerrar sesión mientras haya datos sin subir");
    await startWeb(); await cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const on = await ev(`(async () => { window.dispatchEvent(new Event("online")); const r = await __until(() => syncState === "ok" && /Sincronizado/.test(document.querySelector("#sync").textContent) && !orders.some(isPend), 60000); return { ok: !!r, sync: document.querySelector("#sync").textContent, nums: orders.filter(o => /Sin Internet/.test(o.name)).sort((x,y) => x.createdAt - y.createdAt).map(o => o.num) }; })()`);
    const H = { Authorization: "Bearer owner" }, B = "http://127.0.0.1:8080/v1/projects/demo-shoecleaning/databases/(default)/documents/";
    const od = await (await fetch(B + "orders/" + off.a.id, { headers: H })).json(), od2 = await (await fetch(B + "orders/" + off.b.id, { headers: H })).json();
    const th = await (await fetch(B + "thumbs?pageSize=300", { headers: H })).json(), ex = await (await fetch(B + "expenses?pageSize=300", { headers: H })).json();
    const thN = (th.documents || []).filter(d => [off.a.id, off.b.id].includes(d.fields.orderId.stringValue)).length, exOk = (ex.documents || []).some(d => d.fields.desc.stringValue === "Gasto sin internet");
    const nxt = await (await fetch(B + "config/settings", { headers: H })).json();
    ok(on.ok && od.fields.num.stringValue === fmtB(pre.next) && od2.fields.num.stringValue === fmtB(pre.next + 1) && thN === 2 && exOk,
      `al volver internet los pedidos reciben su consecutivo en orden (${on.nums.join(", ")}), con sus fotos y el gasto («${on.sync}»)`, JSON.stringify({ on, a: od.fields.num, b: od2.fields.num, thN, exOk }));
    ok(nxt.fields.nextNumber.integerValue === String(pre.next + 2), `el consecutivo de la nube queda en ${pre.next + 2} (sin saltos)`, JSON.stringify(nxt.fields.nextNumber));
  }

  // 10. Safari (iPhone/iPad) no comprime en WebP: usa JPEG
  const saf = await ev(`(async () => { const orig = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function(t, q){ return orig.call(this, t === "image/webp" ? "image/png" : t, q); };
    webpOk = null; const r = await compressImage(await __img("#16a085")); HTMLCanvasElement.prototype.toDataURL = orig; webpOk = null;
    return { f: r.data.slice(5, 15), fl: r.data.length, tl: r.thumb.length }; })()`);
  ok(saf.f === "image/jpeg" && saf.fl < 110000 && saf.tl < 19000, `sin WebP (como Safari) usa JPEG liviano: ${saf.fl} B`);
  // 11. Rol de pruebas: usa datos de ejemplo en el equipo y no toca los datos reales
  await logout(); await nav(APP); await waitApp(); await help();
  await ev(`(async () => { await __until(() => document.querySelector("#l_u")); __set("#l_u", "duena@prueba.test"); __set("#l_p", "Prueba12345"); document.querySelector("#gateForm").requestSubmit(); return !!(await __until(() => me && me.role === "admin", 20000)); })()`);
  await help();
  ok(await ev(`cloudCreateUser("tester", "Tester", "pruebas", "Prueba12345")`), "el administrador crea un usuario con rol Tester");
  ok(await ev(`(async () => { await __until(() => users().some(u => u.u === "tester"), 10000); go("tablero"); await __w(500); return !/Tester/.test(document.querySelector("#view").innerText); })()`), "el Tester no aparece en «Personal hoy» ni en las métricas del negocio");
  const orf = await ev(`(async () => {
    const sec = firebase.apps.find(a => a.name === "sec") || firebase.initializeApp(window.FIREBASE_CONFIG, "sec"); const sa = sec.auth(); try { sa.useEmulator("http://127.0.0.1:9099"); } catch (e) {}
    await sa.setPersistence(firebase.auth.Auth.Persistence.NONE); await sa.createUserWithEmailAndPassword("huerfano@shoecleaning.app", "Prueba12345"); await sa.signOut();   // cuenta creada SIN perfil
    const bad = await cloudCreateUser("Huerfano", "Huérfano", "recepcion", "OtraClave999");     // otra contraseña: no se puede completar
    const ok1 = await cloudCreateUser("huerfano", "Huérfano", "recepcion", "Prueba12345");       // misma contraseña: se completa el perfil
    await __until(() => users().some(u => u.u === "huerfano"), 10000);
    const dup = await cloudCreateUser("huerfano", "Huérfano", "recepcion", "Prueba12345");       // ya existe completo
    const den = await cloudCreateUser("denegado", "Sin permiso", "operaciones", "Prueba12345");  // rol que las reglas no permiten
    const toastTxt = [...document.querySelectorAll(".toast")].map(t => t.textContent).join(" | ");
    return { bad, ok1, dup, den, has: users().some(u => u.u === "huerfano" && u.role === "recepcion"), toastTxt };
  })()`);
  ok(!orf.bad && orf.ok1 && !orf.dup && orf.has, "una cuenta que quedó sin perfil se completa al volver a crearla con la misma contraseña; si ya existe completa, avisa", JSON.stringify(orf));
  ok(!orf.den && /Publica las reglas de Firebase/.test(orf.toastTxt), "si el perfil no se puede guardar (reglas sin publicar) el aviso lo dice con claridad", orf.toastTxt);
  const realBefore = await ev(`orders.map(o => o.num).sort().join(",")`);
  await logout(); await nav(APP); await waitApp(); await help();
  try { await ev(`(async () => { await __until(() => document.querySelector("#l_u")); __set("#l_u", "tester"); __set("#l_p", "Prueba12345"); document.querySelector("#gateForm").requestSubmit(); return true; })()`); } catch {}
  await w(5000); await waitApp(); await help();
  const sb = await ev(`(async () => { await __until(() => me && me.u, 20000);
    const out = { sandbox: SANDBOX, cloud, band: !!document.querySelector(".sbxband"), user: me && me.u, orders: orders.map(o => o.num) };
    go("nuevo"); await __w(300); __set("#f_phone", "0991112222"); __set("#f_name", "Pedido de Practica"); document.querySelectorAll("[data-inc]")[0].click(); await __w(200);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click(); const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 10000);
    out.wa = decodeURIComponent((document.querySelector("#scrim a.wa") || {}).href || ""); closeSheet();
    out.created = orders.some(o => o.name === "Pedido de Practica"); out.num = (orders.find(o => o.name === "Pedido de Practica") || {}).num;
    return out; })()`);
  ok(sb.sandbox && !sb.cloud && sb.band && sb.orders.length === 3 && /^T0000\d+$/.test(sb.orders[0]), `el rol Pruebas entra a un modo aparte con datos de ejemplo (${sb.orders.join(", ")}) y franja de aviso`, JSON.stringify(sb));
  ok(sb.created && /^T/.test(sb.num) && /\[PRUEBA\]/.test(sb.wa) && !/wa\.me\/\d/.test(sb.wa), `puede practicar: registra un pedido de prueba (${sb.num}) y WhatsApp sale marcado [PRUEBA] y sin número del cliente`, JSON.stringify(sb));
  const sb2 = await ev(`(async () => { document.querySelector(".sbxband [data-help]").click(); await __w(300); const help = !!document.querySelector("#scrim") && /Qué probar/.test(document.querySelector("#scrim").innerText); closeSheet();
    go("nuevo"); await __w(300); __set("#f_phone", "0991113333"); __set("#f_name", "Practica Transferencia"); document.querySelectorAll("[data-inc]")[0].click(); document.querySelectorAll("[data-inc]")[0].click(); await __w(200);
    document.querySelector("[data-exp='clasicos']").click(); await __w(200);
    __set("#f_method", "Transferencia"); await __w(300); await __attach(document.querySelector("#pfw_in input[data-pf]"), "#c0392b"); await __until(() => document.querySelector("#pfw_in .proofprev img"), 15000);
    const a = document.querySelector("#f_aviso"); if (!a.checked) a.click(); const nb = orders.length; document.querySelector("#save").click(); await __until(() => orders.length > nb && document.querySelector("#scrim"), 10000); closeSheet();
    const o = orders.find(x => x.name === "Practica Transferencia"); const loc = await rByRef(o.id);
    return { help, pairs: o.expressPairs, proofs: o.proofs, local: loc.length, cloud, demo: (orders.find(x => x.num === "T000001") || {}).expressPairs }; })()`);
  ok(sb2.help && sb2.pairs === 2 && sb2.proofs === 1 && sb2.local === 1 && !sb2.cloud && sb2.demo === 2, "el Tester practica express por pares y comprobante, solo en su equipo; tiene guía «¿Qué probar?»", JSON.stringify(sb2));
  const realAfter = await (async () => { const H = { Authorization: "Bearer owner" }; const d = await (await fetch("http://127.0.0.1:8080/v1/projects/demo-shoecleaning/databases/(default)/documents/orders?pageSize=300", { headers: H })).json(); return (d.documents || []).map(x => x.fields.num.stringValue).sort().join(","); })();
  ok(!/T0000/.test(realAfter) && realAfter === realBefore, "los datos reales no cambiaron: la práctica no creó nada en la nube", realAfter);
  try { await ev(`(async () => { exitSandbox(); return true; })()`); } catch {} await w(3500); await waitApp(); await help();
  ok(await ev(`!SANDBOX && !Object.keys(localStorage).some(k => k.startsWith("sbx_")) && !sessionStorage.getItem("sc_sandbox")`), "al salir de pruebas se borra todo lo de práctica");
  const errs = errors.filter(e => !/favicon|fonts\.g|ERR_INTERNET|ERR_ABORTED|ERR_CONNECTION_REFUSED|Failed to load resource|Could not reach Cloud Firestore|offline|net::/i.test(e));
  ok(errs.length === 0, "sin errores de JavaScript en la consola", errs.slice(0, 5).join(" | "));
} catch (e) { fail++; console.log("  FALLA excepción:", e.message); }
finally { close(); stopWeb(); try { (await import("node:child_process")).execSync(`taskkill /PID ${ch.pid} /T /F`, { stdio: "ignore" }); } catch {} await w(1200); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} }
if (fail && errors.length) console.log("Errores de consola:", errors.slice(0, 8));
console.log(`Resultado ${which}: ${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);
