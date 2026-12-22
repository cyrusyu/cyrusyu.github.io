// Drives a headless Edge on this machine's GPU, with the repo served to it alone on a random local port.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };
export async function openPage(path, { ready = "window.ready===true", root = process.cwd(), log = true, exit = true } = {}) {
  const base = resolve(root);
  const server = createServer((req, res) => {
    const file = resolve(base, "." + decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(base + sep) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = mkdtempSync(join(tmpdir(), "film-"));
  const edge = spawn(EDGE, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--use-angle=d3d11", "--ignore-gpu-blocklist", "--no-first-run", "--inprivate", "--disable-sync", "--disable-extensions", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const ws = await new Promise((r, no) => { let s = ""; edge.stderr.on("data", (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]); }); edge.on("exit", () => no(new Error("Edge closed"))); });
  const list = await (await fetch(ws.replace("ws:", "http:").replace(/\/devtools.*/, "/json"))).json();
  const socket = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  let id = 0; const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.yes(m.result); }
    else if (log && m.method === "Runtime.consoleAPICalled") console.log("[page]", ...m.params.args.map((a) => String(a.value ?? a.description).slice(0, 1500)));
    else if (log && m.method === "Runtime.exceptionThrown") console.log("[error]", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((yes, no) => { id += 1; waiting.set(id, { yes, no }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); // or the browser may decide the page is hidden, and pause it
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/${path}` });
  for (let i = 0; i < 200 && !(await evaluate(ready).catch(() => false)); i += 1) await new Promise((r) => setTimeout(r, 100));
  return { send, evaluate, async close() { await Promise.race([send("Browser.close").catch(() => {}), new Promise((r) => setTimeout(r, 4000))]); if (!edge.killed && edge.exitCode === null) setTimeout(() => edge.exitCode === null && edge.kill(), 600); server.close(); setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} if (exit) process.exit(0); }, 800); } };
}
