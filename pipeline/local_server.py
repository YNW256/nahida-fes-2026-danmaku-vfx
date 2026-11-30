"""本地弹幕编辑器与视频流辅助服务器（只监听 127.0.0.1）。
  python3 pipeline/local_server.py   -> http://127.0.0.1:41040
- /               engine/ 静态前端资源
- /video          母版 MP4 流式读取（支持 HTTP Range 拖拽），路径见 pipeline/config.json
- /data/danmaku   data/danmaku.json
- /api/edits      GET/POST 编辑状态
- /api/export     POST 导出排版结果"""
import json, os, re, shutil, sys, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
STATIC = os.path.join(ROOT, 'engine'); DATA = os.path.join(ROOT, 'data')
STILLS = os.path.join(ROOT, 'output')
EDITS = os.path.join(DATA, 'edits.json'); BACKUP = os.path.join(DATA, '_edits_backup'); EXPORT = os.path.join(DATA, 'exported_danmaku.json')
def load_config():
    for name in ('config.json', 'config.example.json'):
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            return json.load(open(p, encoding='utf-8'))
    return {'port': 41040, 'video': '/path/to/master_1080p60.mp4'}
CONFIG = load_config()
PORT = int(CONFIG.get('port', 41040))
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png'}


def write_atomic(path, text):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: f.write(text)
    os.replace(tmp, path)


class H(BaseHTTPRequestHandler):
    def log_message(self, fmt, *a):
        if not self.path.startswith('/video'): sys.stderr.write('%s %s\n' % (self.command, self.path))

    def send(self, code, body=b'', ctype='application/json; charset=utf-8', extra=None):
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(body)

    def do_HEAD(self): self.do_GET()

    def do_GET(self):
        p = self.path.split('?')[0]
        if p == '/video': return self.video()
        if p == '/data/danmaku': return self.file(os.path.join(DATA, 'danmaku.json'))
        if p == '/api/edits':
            return self.send(200, open(EDITS, 'rb').read() if os.path.exists(EDITS) else b'{}')
        if p == '/api/info':
            v = CONFIG['video']
            return self.send(200, json.dumps(dict(video=v, video_ok=os.path.exists(v), edits=EDITS, export=EXPORT), ensure_ascii=False).encode())
        if p.startswith('/emote/'):
            f = p[len('/emote/'):]
            if not re.fullmatch(r'[0-9a-f]{16}\.(png|gif|webp)', f): return self.send(404, b'not found', 'text/plain')
            return self.file(os.path.join(DATA, 'emotes', f))
        name = 'index.html' if p == '/' else p.lstrip('/')
        if not re.fullmatch(r'[A-Za-z0-9_.-]+', name): return self.send(404, b'not found', 'text/plain')
        return self.file(os.path.join(STATIC, name))

    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0)); raw = self.rfile.read(n)
        p = self.path.split('?')[0]
        if p == '/api/still':   # 存储抓帧到 output/
            from urllib.parse import parse_qs, urlparse
            name = parse_qs(urlparse(self.path).query).get('name', ['静帧'])[0]
            name = re.sub(r'[^\w一-鿿.·＋+-]', '_', name)[:80] or '静帧'
            sub = re.sub(r'[^\w-]', '_', parse_qs(urlparse(self.path).query).get('dir', [''])[0])[:40]   # 可选子文件夹（出小样逐帧用）
            folder = os.path.join(STILLS, sub) if sub else STILLS
            os.makedirs(folder, exist_ok=True)
            ext = 'png' if parse_qs(urlparse(self.path).query).get('ext', [''])[0] == 'png' else 'jpg'
            out = os.path.join(folder, name + '.' + ext); open(out, 'wb').write(raw)
            return self.send(200, json.dumps(dict(ok=True, path=out), ensure_ascii=False).encode())
        body = raw.decode('utf-8')
        try: obj = json.loads(body)
        except Exception: return self.send(400, b'{"ok":false,"err":"bad json"}')
        if p == '/api/edits':
            os.makedirs(BACKUP, exist_ok=True)
            if os.path.exists(EDITS):
                olds = sorted(os.listdir(BACKUP))
                if not olds or time.time() - os.path.getmtime(os.path.join(BACKUP, olds[-1])) > 600:
                    shutil.copy2(EDITS, os.path.join(BACKUP, time.strftime('编辑_%m%d_%H%M%S.json')))
            write_atomic(EDITS, json.dumps(obj, ensure_ascii=False, indent=1))
            return self.send(200, json.dumps(dict(ok=True, t=time.strftime('%H:%M:%S'))).encode())
        if p == '/api/export':
            write_atomic(EXPORT, json.dumps(obj, ensure_ascii=False, indent=1))
            return self.send(200, json.dumps(dict(ok=True, path=EXPORT, n=len(obj.get('items', []))), ensure_ascii=False).encode())
        self.send(404, b'{}')

    def file(self, path):
        if not os.path.isfile(path): return self.send(404, b'not found', 'text/plain')
        self.send(200, open(path, 'rb').read(), TYPES.get(os.path.splitext(path)[1], 'application/octet-stream'))

    def video(self):
        path = CONFIG['video']
        if not os.path.exists(path): return self.send(404, '未找到本地视频文件，请检查 config.json'.encode(), 'text/plain; charset=utf-8')
        size = os.path.getsize(path); a, b = 0, size - 1
        m = re.match(r'bytes=(\d*)-(\d*)', self.headers.get('Range', ''))
        if m:
            if m.group(1): a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else size - 1
            else: a = size - int(m.group(2))
            b = min(b, size - 1)
        n = b - a + 1
        self.send_response(206 if m else 200)
        self.send_header('Content-Type', 'video/mp4'); self.send_header('Accept-Ranges', 'bytes'); self.send_header('Content-Length', str(n))
        if m: self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, b, size))
        self.end_headers()
        if self.command == 'HEAD': return
        try:
            with open(path, 'rb') as f:
                f.seek(a)
                while n > 0:
                    chunk = f.read(min(1 << 20, n))
                    if not chunk: break
                    self.wfile.write(chunk); n -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == '__main__':
    print('弹幕版编辑器 → http://127.0.0.1:%d' % PORT, flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
