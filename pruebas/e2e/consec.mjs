// Prueba de consecutivos con DOS tablets a la vez (dos navegadores) contra los emuladores.
import { spawn, execSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const w = ms => new Promise(r => setTimeout(r, ms));
const APP = "http://127.0.0.1:8096/";
async function launch(port) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "sc-cons-"));
  const ch = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, "--user-data-dir=" + prof, "--no-first-run", "about:blank"], { stdio: "ignore" });
  let t; for (let i = 0; i < 80; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some(x => x.type === "page")) break; } catch {} await w(250); }
  const ws = new WebSocket(t.find(x => x.type === "page").webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const pend = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(r => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Page.enable"); await send("Runtime.enable");
  const ev = async e => { const r = await send("Runtime.evaluate", { expression: `(async () => JSON.stringify(await (window.__ev("(" + ${JSON.stringify(e)} + ")"))))()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); const v = r.result.result.value; return v === undefined ? undefined : JSON.parse(v); };
  const close = () => { try { ws.close(); } catch {} try { execSync(`taskkill /PID ${ch.pid} /T /F`, { stdio: "ignore" }); } catch {} };
  return { send, ev, close, nav: async u => { await send("Page.navigate", { url: u }); await w(2500); } };
}
const login = async (b, u, p) => { await b.nav(APP); for (let i = 0; i < 40; i++) { try { if (await b.ev(`!!document.querySelector("#l_u")`)) break; } catch {} await w(400); }
  await b.ev(`(async () => { const s = (q, v) => { const x = document.querySelector(q); x.value = v; x.dispatchEvent(new Event("input", {bubbles:true})); }; s("#l_u", ${JSON.stringify(u)}); s("#l_p", ${JSON.stringify(p)}); document.querySelector("#gateForm").requestSubmit(); for (let i = 0; i < 60 && !(me && me.u && orders); i++) await new Promise(r => setTimeout(r, 300)); await new Promise(r => setTimeout(r, 1500)); return true; })()`); };
const A = await launch(9361), B = await launch(9362);
let ok = true;
try {
  await login(A, "maria", "Recep12345"); await login(B, "duena@prueba.test", "Prueba12345");
  const H = { Authorization: "Bearer owner" }, BASE = "http://127.0.0.1:8080/v1/projects/demo-shoecleaning/databases/(default)/documents/";
  const before = await (await fetch(BASE + "config/settings", { headers: H })).json();
  console.log("contador antes:", before.fields.nextNumber.integerValue, "prefijo:", before.fields.prefix && before.fields.prefix.stringValue);
  const work = (tag) => `(async () => { nextNumberTx = (orig => (...a) => orig(...a).catch(e => { window.__txerr = (window.__txerr || []).concat(String(e.code || e.message).slice(0, 80)); throw e; }))(nextNumberTx); const out = []; for (let i = 0; i < 12; i++) { const num = await takeNumber(); const id = uid();
      await fb.collection("orders").doc(id).set({ id, num, name: "Stress ${tag} " + i, phone: "0990000000", phoneKey: "0990000000", items: [{ key: "clasicos", label: "Zapatos", qty: 1, price: 4 }], subtotal: 4, total: 4, abono: 4, status: "recibido", createdAt: Date.now(), createdBy: me.u, photos: { recepcion: 0, entrega: 0 }, avisoOk: true }); out.push(num); } return { out, errs: window.__txerr || [] }; })()`;
  const [ra, rb] = await Promise.all([A.ev(work("A")), B.ev(work("B"))]);
  console.log("errores A:", JSON.stringify(ra.errs), "B:", JSON.stringify(rb.errs)); const all = [...ra.out, ...rb.out]; ra.join = () => ra.out.join(" "); rb.join = () => rb.out.join(" "); console.log("A:", ra.join(" ")); console.log("B:", rb.join(" ")); const nums = all.filter(x => /^B\d{6}$/.test(x)).map(x => parseInt(x.slice(1), 10)).sort((a, b) => a - b);
  const uniq = new Set(all).size === all.length;
  const contiguous = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  const after = await (await fetch(BASE + "config/settings", { headers: H })).json();
  console.log("dos tablets a la vez:", all.length, "pedidos · únicos:", uniq, "· consecutivos sin saltos:", contiguous, "· rango", nums[0], "-", nums[nums.length - 1], "· contador después:", after.fields.nextNumber.integerValue);
  ok = uniq && contiguous && Number(after.fields.nextNumber.integerValue) === nums[nums.length - 1] + 1;
  // Tras reabrir 3 veces cada tablet el contador no cambia
  for (const t of [A, A, B]) { await t.nav(APP); await w(3500); }
  const after2 = await (await fetch(BASE + "config/settings", { headers: H })).json();
  console.log("contador tras reabrir las tablets:", after2.fields.nextNumber.integerValue);
  ok = ok && after2.fields.nextNumber.integerValue === after.fields.nextNumber.integerValue;
} catch (e) { ok = false; console.log("ERROR", e.message); }
A.close(); B.close();
console.log(ok ? "RESULTADO: OK" : "RESULTADO: FALLA");
process.exit(ok ? 0 : 1);
