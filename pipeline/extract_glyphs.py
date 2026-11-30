"""把弹幕里用到的字，按阿里妈妈方圆体 Bold Round（wght 700、BEVL 100）取出字形轮廓，写成 engine/glyphs_fyr.json。
为什么：画布的 font 字符串设不了 BEVL 轴，Chrome 认 FontFace 的 variationSettings，Safari 不认（画出来是方角 Bold）。
直接用轮廓画，哪个浏览器、出成片都一样。字体文件本身不动，只是读它的轮廓来画字，不对外分发。
  python3 pipeline/extract_glyphs.py  （缺省字形时引擎自动退回系统字体 fillText）
收字范围：可选外部弹幕 JSON 中的高频字符、ASCII、常用中文标点及 GB2312 一级字表（3755 字）。"""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
FONT = os.path.join(ROOT, 'engine', 'AlimamaFangYuanTiVF.ttf')
OUT = os.path.join(ROOT, 'engine', 'glyphs_fyr.json')
LOC = {'wght': 700, 'BEVL': 100}

chars = set()
dm_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'danmaku.json')
if os.path.exists(dm_path):
    d = json.load(open(dm_path, encoding='utf-8'))
    for it in d.get('items', []): chars.update(it.get('text', ''))
    for v in (d.get('emoji') or {}).values(): chars.update(v)
chars.update(chr(c) for c in range(0x20, 0x7F))
chars.update('，。！？、；：“”‘’（）《》【】「」『』…—～·♥×✓0123456789')
for hi in range(0xB0, 0xD8):                       # GB2312 一级字
    for lo in range(0xA1, 0xFF):
        try: chars.add(bytes([hi, lo]).decode('gb2312'))
        except UnicodeDecodeError: pass

f = TTFont(FONT)
cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
gs = f.getGlyphSet(location=LOC)
out = {}
for ch in sorted(chars):
    if len(ch) != 1 or ord(ch) not in cmap: continue
    g = cmap[ord(ch)]
    pen = SVGPathPen(gs, ntos=lambda v: ('%.1f' % v).rstrip('0').rstrip('.'))
    gs[g].draw(TransformPen(pen, (1, 0, 0, -1, 0, 0)))   # 字体坐标 y 朝上，画布 y 朝下
    out[ch] = [round(gs[g].width, 1), pen.getCommands()]
json.dump({'font': 'AlimamaFangYuanTiVF Bold-Round (wght 700, BEVL 100)', 'upm': upm, 'glyphs': out},
          open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('写出', OUT, len(out), '个字', round(os.path.getsize(OUT) / 1e6, 2), 'MB；字体里没有的：',
      ''.join(sorted(c for c in chars if len(c) == 1 and ord(c) not in cmap and ord(c) > 0x2000))[:80])
