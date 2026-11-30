"""60fps 稀疏分块离线合成收帧服务器（v2 提速版，支持多端口并行分段导出）。
  python3 pipeline/raw_sink_tiled.py 41051        # 端口；并行导出时每个浏览器标签页各连一个
和第一版的区别（第一版整片约 6 小时，瓶颈是 ffmpeg 里那串「光」滤镜：每帧约 125 毫秒 CPU，再加浏览器每帧 deflate 约 39 毫秒）：
  - 浏览器不再 deflate 整帧，只发「有东西的 60×60 小块」（tframes 格式，见下）。
  - 光层合成挪到这里用 numpy / OpenCV 算，而且只算光所在的那块矩形（外面原样是底片）；没有光的帧完全不算。
    公式和第一版滤镜一样（LIGHT_MIX：kt 糊的正片叠底、ks 清楚的正片叠底、add 相加占比，其余滤色）：
      L = 光色 × α；T = 糊(1 − kt·α·(1 − 光色))；T2 = 1 − ks·α·(1 − 光色)
      m = 底 × T × T2；结果 = min(1, m + (1 − add)(L − m·L) + add·L)
  - 弹幕层在 RGB 里按 α 叠上去（第一版是在 yuv420 里叠，结果只差取整）。
  - 母版用 VideoToolbox 硬件解码成 RGB（进出都按 bt709、电视范围），编码照旧 libx264 faster crf 18，带母版声音（拼接脚本要用分段里 AAC 的起点）。
接口：
  POST /start?name=&start=&dur=&fps=&w=&h=[&fade=][&kt=&ks=&add=][&crf=]
  POST /tframes?name=   body = 若干帧，每帧 = 弹幕层块 + 光层块；每层 = u32 块数 k、k 个 u16 块号（行优先）、k 块 60×60 RGBA
  POST /end?name=       收尾，返回 {ok, out, frames, short, err}，并在旁边写 <name>.done
输出在 output/<name>.mp4"""
import hashlib, json, os, struct, subprocess, sys, threading, queue, time, zlib
import numpy as np, cv2
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

cv2.setNumThreads(2)
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OUTDIR = os.path.join(ROOT, 'output')
def load_config():
    for name in ('config.json', 'config.example.json'):
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            return json.load(open(p, encoding='utf-8'))
    return {'port': 41040, 'video': '/path/to/master_1080p60.mp4'}
VIDEO = load_config()['video']
TS = 60
JOBS = {}


def alpha4(R, a4=None):
    if a4 is None: a4 = np.empty_like(R)
    cv2.mixChannels([R], [a4], [3, 0, 3, 1, 3, 2, 3, 3]); return a4


class Pool:
    """几块预先分好的整帧大小的内存，临时数组都从这里切（切出来是 C 连续的），不每帧新分配。
    性能实测：每帧新分配约 100 MB 时，并行 4 路的 CPU 有近 40% 耗在内核里（macOS 新内存页要清零），还加重了换页"""
    def __init__(self, n, size): self.bufs = [np.zeros(size, np.uint8) for _ in range(n)]
    def __call__(self, i, shape): return self.bufs[i][:int(np.prod(shape))].reshape(shape)


def read_tiles(body, i, nx):
    (k,) = struct.unpack_from('<I', body, i); i += 4
    idx = np.frombuffer(body, '<u2', k, i).astype(np.int32); i += 2 * k
    tiles = np.frombuffer(body, np.uint8, k * TS * TS * 4, i).reshape(k, TS, TS, 4); i += k * TS * TS * 4
    return (idx // nx, idx % nx, tiles), i


class Job:
    def __init__(self, name, q):
        self.name = name
        start, self.dur, self.fps = float(q['start']), float(q['dur']), q.get('fps', '60')
        self.w, self.h = int(q.get('w', 1920)), int(q.get('h', 1080)); fade = float(q.get('fade', 0))
        assert self.w % TS == 0 and self.h % TS == 0
        self.nx, self.ny = self.w // TS, self.h // TS
        f01 = lambda k, d: min(1.0, max(0.0, float(q.get(k, d))))
        self.kt, self.ks, self.add = f01('kt', 0.75), f01('ks', 0.16), f01('add', 0.55)
        self.sig = max(2.0, 5.0 * self.w / 1920)
        self.out = os.path.join(OUTDIR, name + '.mp4')
        ss = f'{max(0.0, start - 0.005):.4f}'   # 切点前移 5ms，规避 ffmpeg -ss 卡边界丢第 0 帧问题
        self.dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-filter_threads', '1', '-hwaccel', 'videotoolbox', '-ss', ss, '-t', str(self.dur), '-i', VIDEO,
                                     '-vf', f'fps={self.fps},scale={self.w}:{self.h}:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb0',
                                     '-an', '-f', 'rawvideo', 'pipe:1'], stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
        vf = f'[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'
        af = 'anull'
        if fade > 0:
            vf += f',fade=t=in:st=0:d={fade},fade=t=out:st={max(0, self.dur - fade)}:d={fade}'
            af = f'afade=t=in:st=0:d={fade},afade=t=out:st={max(0, self.dur - fade)}:d={fade}'
        # 并行多路编码时显式限制 x264 线程数与队列长度，防止内存紧张时触发内核内存压缩
        self.enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-filter_threads', '1', '-thread_queue_size', '4',
                                     '-f', 'rawvideo', '-pix_fmt', 'rgb0', '-s', f'{self.w}x{self.h}', '-framerate', self.fps, '-i', 'pipe:0',
                                     '-ss', ss, '-t', str(self.dur), '-i', VIDEO,
                                     '-filter_complex', vf + '[v];[1:a]' + af + '[a]', '-map', '[v]', '-map', '[a]',
                                     '-c:v', 'libx264', '-crf', q.get('crf', '18'), '-preset', 'faster', '-threads', q.get('xthreads', '4'), '-pix_fmt', 'yuv420p',
                                     '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
                                     '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', self.out],
                                    stdin=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
        # 底片环形缓冲：NB 块整帧内存循环用；P = 合成用的临时内存
        NB = 8; self.bufs = [np.zeros((self.h, self.w, 4), np.uint8) for _ in range(NB)]
        self.free, self.bgq = queue.Queue(), queue.Queue()
        for i in range(NB): self.free.put(i)
        self.P = Pool(6, self.w * self.h * 4)
        self.fq = queue.Queue(maxsize=18)
        self.dbg = [] if q.get('dbg') == '1' else None   # 排查用：每帧记 (收到的数据, 底片, 合成结果) 的 md5
        self.frames = self.short = 0; self.err = None; self.t0 = time.time()
        self.recv = 0; self.lock = threading.Lock()   # 已收到帧数（浏览器重试同一批时按帧号幂等去重）
        self.stat = {'light': 0, 'lightpx': 0, 'comp': 0.0}
        threading.Thread(target=self.read_bg, daemon=True).start()
        self.worker = threading.Thread(target=self.work, daemon=True); self.worker.start()

    def read_bg(self):
        n = self.w * self.h * 4
        while True:
            i = self.free.get(); mv = memoryview(self.bufs[i].reshape(-1)); got = 0
            while got < n:
                r = self.dec.stdout.readinto(mv[got:])
                if not r: break
                got += r
            if got < n: self.bgq.put(None); return
            self.bgq.put(i)

    def light(self, out, ty, tx, tiles):
        # 光所在的矩形（多留一块 60 像素，比糊的半径 3σ=15 像素大，矩形边上 T 恒为 1，和整帧算完全一样）
        y0, y1 = max(0, int(ty.min()) - 1) * TS, min(self.ny, int(ty.max()) + 2) * TS
        x0, x1 = max(0, int(tx.min()) - 1) * TS, min(self.nx, int(tx.max()) + 2) * TS
        P, sh = self.P, (y1 - y0, x1 - x0, 4)
        R = P(0, ((y1 - y0) // TS, TS, (x1 - x0) // TS, TS, 4)); R[...] = 0
        R[ty - y0 // TS, :, tx - x0 // TS] = tiles
        R = R.reshape(sh)
        a4 = alpha4(R, P(1, sh))
        L = cv2.multiply(R, a4, dst=P(2, sh), scale=1 / 255)                                   # 光色 × α
        ia = cv2.multiply(cv2.bitwise_not(R, dst=P(3, sh)), a4, dst=P(4, sh), scale=1 / 255)    # α × (1 − 光色)
        T = cv2.GaussianBlur(cv2.addWeighted(ia, -self.kt, ia, 0, 255, dst=P(3, sh)), (0, 0), self.sig, dst=P(5, sh), borderType=cv2.BORDER_REPLICATE)
        F = cv2.multiply(T, cv2.addWeighted(ia, -self.ks, ia, 0, 255, dst=P(3, sh)), dst=P(1, sh), scale=1 / 255)
        F = cv2.multiply(F, cv2.addWeighted(L, -(1 - self.add), L, 0, 255, dst=P(3, sh)), dst=P(4, sh), scale=1 / 255)   # 结果 = 底·T·T2·(1 − (1−add)L) + L
        sub = out[y0:y1, x0:x1]
        sub[...] = cv2.add(cv2.multiply(sub, F, dst=P(0, sh), scale=1 / 255), L, dst=P(5, sh))
        self.stat['light'] += 1; self.stat['lightpx'] += (y1 - y0) * (x1 - x0)

    def work(self):
        last, dec_done = None, False
        try:
            while True:
                fr = self.fq.get()
                if fr is None: break
                (dy, dx, dt), (ly, lx, lt) = fr
                bi = None if dec_done else self.bgq.get()
                if bi is None:
                    # 母版这一段比浏览器发来的少一帧（不该出现）：重复上一帧成品，记下来，结果里 ok=false
                    dec_done = True; self.short += 1
                    out = self.bufs[last] if last is not None else np.zeros((self.h, self.w, 4), np.uint8)
                    self.enc.stdin.write(out.data); self.frames += 1
                    continue
                out = self.bufs[bi]
                if self.dbg is not None:
                    h0 = hashlib.md5(dt.tobytes() + dy.tobytes() + dx.tobytes() + lt.tobytes() + ly.tobytes() + lx.tobytes()).hexdigest()[:8]
                    h1 = hashlib.md5(out.data).hexdigest()[:8]
                s = time.time()
                if len(lt): self.light(out, ly, lx, lt)
                if len(dt):
                    # 弹幕层：按块行逐行做（块号是行优先排好的），底片的块用 np.take 取进预分好的内存，算完写回
                    P, j = self.P, 0
                    while j < len(dt):
                        ty = int(dy[j]); e = j
                        while e < len(dt) and dy[e] == ty: e += 1
                        kr = e - j; sh = (kr * TS, TS, 4)
                        vT = out[ty * TS:(ty + 1) * TS].reshape(TS, self.nx, TS, 4).transpose(1, 0, 2, 3)
                        reg = P(0, (kr, TS, TS, 4)); np.take(vT, dx[j:e], axis=0, out=reg); reg = reg.reshape(sh)
                        t = dt[j:e].reshape(sh); a4 = alpha4(t, P(1, sh))
                        m1 = cv2.multiply(reg, cv2.bitwise_not(a4, dst=P(2, sh)), dst=P(3, sh), scale=1 / 255)
                        res = cv2.add(m1, cv2.multiply(t, a4, dst=P(4, sh), scale=1 / 255), dst=P(5, sh))
                        vT[dx[j:e]] = res.reshape(kr, TS, TS, 4)
                        j = e
                self.stat['comp'] += time.time() - s
                if self.dbg is not None: self.dbg.append(f'{h0} {h1} {hashlib.md5(out.data).hexdigest()[:8]}')
                self.enc.stdin.write(out.data)
                self.frames += 1
                if last is not None: self.free.put(last)   # 上一帧的底片内存还给解码线程（留一帧，万一要重复）
                last = bi
        except Exception as e:
            self.err = repr(e)
            while self.fq.get() is not None: pass   # 出错后继续把队列吃掉，免得收帧那边卡在 put 上；/end 放进 None 时结束

    def abort(self):
        # 当客户端中止重跑时清理 ffmpeg 子进程与残余分段文件
        for p in (self.dec, self.enc):
            try: p.kill()
            except Exception: pass
        self.err = self.err or 'aborted'
        for _ in range(3): self.free.put(0)
        self.fq.put(None); self.worker.join(timeout=10)
        for p in (self.dec, self.enc):
            try: p.wait(timeout=5)
            except Exception: pass
        for f in (self.out, os.path.join(OUTDIR, self.name + '.done')):
            if os.path.exists(f): os.remove(f)

    def finish(self):
        self.fq.put(None); self.worker.join()
        try: self.enc.stdin.close()
        except Exception: pass
        err = self.enc.stderr.read().decode(errors='replace'); code = self.enc.wait()
        self.dec.kill(); self.dec.wait()
        secs = time.time() - self.t0
        res = {'ok': code == 0 and not self.err and self.short == 0, 'code': code, 'out': self.out, 'frames': self.frames, 'short': self.short,
               'secs': round(secs, 1), 'fps': round(self.frames / max(secs, 1e-6), 1), 'light_frames': self.stat['light'],
               'light_area': round(self.stat['lightpx'] / max(1, self.stat['light']) / (self.w * self.h), 3),
               'comp_ms': round(self.stat['comp'] * 1000 / max(1, self.frames), 2), 'err': ((self.err or '') + err)[-800:]}
        with open(os.path.join(OUTDIR, self.name + '.done'), 'w', encoding='utf-8') as f: json.dump(res, f, ensure_ascii=False)
        if self.dbg is not None:
            with open(os.path.join(OUTDIR, self.name + '.hash'), 'w') as f: f.write('\n'.join(self.dbg))
        return res


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a): pass

    def reply(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST'); self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Content-Length', '0'); self.end_headers()

    def do_POST(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        n = int(self.headers.get('Content-Length', 0)); body = self.rfile.read(n) if n else b''
        if len(body) < n: return self.reply(400, {'ok': False, 'err': f'body {len(body)}/{n}'})   # 连接半路断了：这批整个不要
        name = ''.join(c for c in q.get('name', '') if c.isalnum() or c in '_-·') or 'out'
        if u.path == '/start':
            if name in JOBS: return self.reply(409, {'ok': False, 'err': 'job exists ' + name})
            JOBS[name] = Job(name, q)
            return self.reply(200, {'ok': True, 'out': JOBS[name].out})
        job = JOBS.get(name)
        if not job: return self.reply(404, {'ok': False, 'err': 'no job ' + name})
        if u.path == '/abort':
            job.abort(); JOBS.pop(name, None)
            return self.reply(200, {'ok': True})
        if u.path == '/tframes':
            if job.err: return self.reply(500, {'ok': False, 'err': job.err})
            if q.get('z') == '1':   # 浏览器 deflate 过的整批
                try: body = zlib.decompress(body)
                except zlib.error as e: return self.reply(400, {'ok': False, 'err': 'zlib ' + str(e)})
            frs, i = [], 0
            while i < len(body):
                d, i = read_tiles(body, i, job.nx); l, i = read_tiles(body, i, job.nx)
                frs.append((d, l))
            i0 = int(q.get('i', job.recv))
            with job.lock:   # 同一段的几批按顺序进队；重发的批次里已经收过的帧跳过
                skip = job.recv - i0
                if skip < 0: return self.reply(409, {'ok': False, 'err': f'gap: have {job.recv}, got {i0}'})
                for fr in frs[skip:]: job.fq.put(fr)
                job.recv += max(0, len(frs) - skip)
            return self.reply(200, {'ok': True, 'recv': job.recv})
        if u.path == '/end':
            res = job.finish(); JOBS.pop(name, None)
            return self.reply(200, res)
        self.reply(404, {'ok': False})


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 41051
    print(f'收帧服务器第二版 → http://127.0.0.1:{port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
