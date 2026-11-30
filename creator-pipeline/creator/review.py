"""The only screen you need: a local page listing drafts with Approve / Reject. Edits are optional."""
from __future__ import annotations

import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from .pipeline import approve
from .queue import PENDING, REJECTED, Queue

PAGE = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review queue</title><style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1d1d1b;--mute:#6b6a66;--line:#e3e1db;--ok:#1f7a4d;--no:#a33a2b}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1e1e1c;--ink:#eceae4;--mute:#9a988f;--line:#33322e;--ok:#4fb383;--no:#e07a69}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif}
main{max-width:1100px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:8px 0 2px} .sub{color:var(--mute);margin:0 0 16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin:0 0 14px;display:grid;grid-template-columns:220px 1fr;gap:16px}
.card.pitch{grid-template-columns:1fr} video{width:220px;border-radius:8px;background:#000}
img{width:220px;border-radius:8px} label{display:block;font-size:12px;color:var(--mute);margin:8px 0 2px}
input,textarea{width:100%;box-sizing:border-box;background:transparent;color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:6px 8px;font:inherit}
textarea{min-height:70px} .tag{font-size:12px;color:var(--mute)} .why{font-size:13px;color:var(--mute);margin-top:6px}
.btns{display:flex;gap:8px;margin-top:12px} button{border:0;border-radius:6px;padding:8px 16px;font:600 14px system-ui;cursor:pointer}
.ok{background:var(--ok);color:#fff}.no{background:transparent;color:var(--no);border:1px solid var(--no)}
.empty{color:var(--mute);padding:40px 0;text-align:center}
@media (max-width:640px){.card{grid-template-columns:1fr} video,img{width:100%}}
</style></head><body><main><h1>Review queue</h1><p class="sub" id="sub"></p><div id="list"></div></main>
<script>
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function load(){
  const r=await fetch('/api/items'); const items=await r.json();
  document.getElementById('sub').textContent=items.length?`${items.length} waiting. Approve schedules it into the next free slot.`:'';
  const list=document.getElementById('list');
  if(!items.length){list.innerHTML='<p class="empty">Nothing to review. Drop footage into workspace/inbox/.</p>';return}
  list.innerHTML=items.map(i=>i.kind==='pitch'?`
  <div class="card pitch" data-id="${i.id}"><div><span class="tag">SPONSOR PITCH &middot; ${esc(i.sponsor)}</span>
   <label>To</label><input name="to" value="${esc(i.to)}" placeholder="add the sponsorship contact">
   <label>Subject</label><input name="subject" value="${esc(i.subject)}">
   <label>Body</label><textarea name="body" style="min-height:180px">${esc(i.body)}</textarea>
   <div class="btns"><button class="ok">Approve (save as email draft)</button><button class="no">Reject</button></div></div></div>`:`
  <div class="card" data-id="${i.id}">
   ${i.kind==='short'?`<video controls preload="metadata" src="/media/${encodeURIComponent(i.file)}" poster="/media/${encodeURIComponent(i.thumbnail)}"></video>`:`<img src="/media/${encodeURIComponent(i.thumbnail)}">`}
   <div><span class="tag">${i.kind==='short'?'SHORT &middot; YouTube / Instagram / TikTok':'LONG-FORM &middot; YouTube'}</span>
   <label>Title</label><input name="title" value="${esc(i.title)}">
   ${i.title_options?`<div class="why">Other options: ${i.title_options.slice(1).map(esc).join(' &middot; ')}</div>`:''}
   <label>Description</label><textarea name="description">${esc(i.description)}</textarea>
   ${i.kind==='short'?`<label>Instagram caption</label><textarea name="cap_instagram">${esc(i.captions.instagram)}</textarea>
   <label>TikTok caption</label><textarea name="cap_tiktok">${esc(i.captions.tiktok)}</textarea>
   <div class="why">Why this clip: ${esc(i.why)}</div>`:''}
   <div class="btns"><button class="ok">Approve</button><button class="no">Reject</button></div></div></div>`).join('');
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('button'); if(!b)return; const card=b.closest('.card'); const f=n=>card.querySelector(`[name=${n}]`)?.value;
  const edits={title:f('title'),description:f('description'),subject:f('subject'),body:f('body'),to:f('to')};
  if(card.querySelector('[name=cap_instagram]'))edits.captions={instagram:f('cap_instagram'),tiktok:f('cap_tiktok')};
  Object.keys(edits).forEach(k=>edits[k]===undefined&&delete edits[k]);
  b.disabled=true;
  await fetch('/api/items/'+card.dataset.id,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:b.classList.contains('ok')?'approve':'reject',edits})});
  load();
});
load();
</script></body></html>"""


def make_handler(cfg):
    dirs = cfg.dirs()
    queue = Queue(dirs["queue"])
    allowed_root = cfg.workspace.resolve()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body: bytes, ctype="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if (self.headers.get("Host") or "").split(":")[0] not in ("127.0.0.1", "localhost"):
                return self._send(403, b"{}")
            path = urlparse(self.path).path
            if path == "/":
                return self._send(200, PAGE.encode(), "text/html; charset=utf-8")
            if path == "/api/items":
                return self._send(200, json.dumps(queue.all(PENDING)).encode())
            if path.startswith("/media/"):
                f = Path(unquote(path[len("/media/"):])).resolve()
                if not f.is_relative_to(allowed_root) or not f.is_file():
                    return self._send(404, b"{}")
                return self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")
            self._send(404, b"{}")

        def _trusted(self) -> bool:
            # Block other websites from driving this page: they can't send application/json
            # cross-origin without a CORS preflight (which we never answer), and DNS-rebinding
            # attacks arrive with a foreign Host header.
            host = (self.headers.get("Host") or "").split(":")[0]
            ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip()
            return host in ("127.0.0.1", "localhost") and ctype == "application/json"

        def do_POST(self):
            if not self._trusted():
                return self._send(403, b'{"error":"forbidden"}')
            path = urlparse(self.path).path
            if not path.startswith("/api/items/"):
                return self._send(404, b"{}")
            item_id = path.rsplit("/", 1)[-1]
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            try:
                if data.get("action") == "approve":
                    item = approve(cfg, queue, item_id, data.get("edits"))
                elif data.get("action") == "reject":
                    item = queue.update(item_id, status=REJECTED)
                else:
                    return self._send(400, b'{"error":"action must be approve or reject"}')
            except (FileNotFoundError, ValueError):
                return self._send(404, b"{}")
            self._send(200, json.dumps(item).encode())

    return Handler


def serve(cfg, port: int = 8765) -> ThreadingHTTPServer:
    # localhost only: this page can publish to your channels
    return ThreadingHTTPServer(("127.0.0.1", port), make_handler(cfg))
