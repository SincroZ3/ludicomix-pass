#!/usr/bin/env python3
"""Genera public/ludi-dark.gen.css: versione scura (antracite) dei colori chiari scritti
a mano nei fogli di stile, nei blocchi <style> delle pagine e negli style="..." in linea.
Si rilancia con:  python3 tools/gen-dark.py   (dalla cartella del portale)
Le correzioni fatte a mano stanno in public/ludi-dark.css, che viene caricato dopo."""
import re, glob, colorsys, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = 'html[data-theme="dark"]'

NAMED = {'white': (255,255,255), 'black': (0,0,0)}
COLOR_RE = re.compile(r'#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b')

def parse_color(tok):
    t = tok.strip().lower()
    if t in NAMED: return NAMED[t] + (1.0,)
    if t.startswith('#'):
        h = t[1:]
        if len(h) == 3: h = ''.join(c*2 for c in h)
        if len(h) == 8: return (int(h[0:2],16), int(h[2:4],16), int(h[4:6],16), int(h[6:8],16)/255)
        return (int(h[0:2],16), int(h[2:4],16), int(h[4:6],16), 1.0)
    m = re.match(r'rgba?\(([^)]*)\)', t)
    if m:
        parts = [p.strip() for p in re.split(r'[,\s/]+', m.group(1).strip()) if p.strip()]
        try:
            vals = []
            for p in parts[:3]:
                vals.append(float(p[:-1])*2.55 if p.endswith('%') else float(p))
            a = 1.0
            if len(parts) > 3:
                a = float(parts[3][:-1])/100 if parts[3].endswith('%') else float(parts[3])
            return (vals[0], vals[1], vals[2], a)
        except Exception:
            return None
    return None

def hls(c):
    h, l, s = colorsys.rgb_to_hls(c[0]/255, c[1]/255, c[2]/255)
    return h*360, l, s

def fmt(r, g, b, a):
    r, g, b = [max(0, min(255, int(round(x)))) for x in (r, g, b)]
    if a >= 0.999: return '#%02x%02x%02x' % (r, g, b)
    return 'rgba(%d,%d,%d,%s)' % (r, g, b, ('%.2f' % a).rstrip('0').rstrip('.'))

def from_hls(h, l, s, a):
    r, g, b = colorsys.hls_to_rgb((h % 360)/360, l, s)
    return fmt(r*255, g*255, b*255, a)

def is_navy(h, s): return 195 <= h <= 255 and s > 0.15

def map_bg(c):
    r, g, b, a = c
    h, l, s = hls(c)
    if a < 0.75: return None
    if l >= 0.88:
        if s < 0.30 or l >= 0.985:
            if l >= 0.985: return fmt(28, 28, 30, a)
            if l >= 0.96: return fmt(32, 32, 34, a)
            if l >= 0.93: return fmt(38, 38, 40, a)
            return fmt(44, 44, 46, a)
        return from_hls(h, 0.17, min(s, 0.40), a)
    if 0.6 <= l < 0.88 and s < 0.22:
        return fmt(58, 58, 60, a)
    if l < 0.32 and is_navy(h, s):
        return fmt(44, 44, 46, a) if l < 0.22 else fmt(58, 58, 60, a)
    return None

def map_fg(c):
    r, g, b, a = c
    h, l, s = hls(c)
    if a < 0.05 or l >= 0.80: return None
    if l < 0.50 or (s < 0.2 and l < 0.55):
        if s < 0.35 or is_navy(h, s):
            if l < 0.30: return fmt(242, 242, 247, a)
            if l < 0.45: return fmt(199, 199, 204, a)
            return fmt(152, 152, 159, a)
        return from_hls(h, 0.72, min(max(s, 0.45), 0.8), a)
    return None

def map_border(c):
    r, g, b, a = c
    h, l, s = hls(c)
    if a < 0.05: return None
    if l >= 0.72: return fmt(58, 58, 60, a)
    if l >= 0.5 and s < 0.2: return fmt(72, 72, 74, a)
    return None

def map_value(prop, value):
    p = prop.lower()
    if p in ('background', 'background-color', 'background-image'): fn = map_bg
    elif p in ('color', 'fill', 'stroke', 'caret-color'): fn = map_fg
    elif p.startswith('border') or p.startswith('outline'): fn = map_border
    else: return None
    changed = False
    def rep(m):
        nonlocal changed
        c = parse_color(m.group(0))
        if not c: return m.group(0)
        out = fn(c)
        if out and out.lower() != m.group(0).lower():
            changed = True
            return out
        return m.group(0)
    new = COLOR_RE.sub(rep, value)
    return new if changed else None

COLOR_PROPS = re.compile(r'^(background(-color|-image)?|color|fill|stroke|caret-color|border(-(top|right|bottom|left))?(-color)?|outline(-color)?)$', re.I)

def split_decls(body):
    out, cur, depth, q = [], '', 0, None
    for ch in body:
        if q:
            cur += ch
            if ch == q: q = None
            continue
        if ch in '"\'': q = ch; cur += ch; continue
        if ch == '(': depth += 1
        if ch == ')': depth -= 1
        if ch == ';' and depth == 0:
            out.append(cur); cur = ''
        else: cur += ch
    if cur.strip(): out.append(cur)
    res = []
    for d in out:
        if ':' not in d: continue
        k, v = d.split(':', 1)
        res.append((k.strip(), v.strip()))
    return res

def bright_bg_kept(decls):
    """True se la regola ha uno sfondo luminoso/colorato che resta invariato (giallo, arancio...):
    in quel caso il testo scuro va lasciato scuro."""
    for k, v in decls:
        if k.lower() in ('background', 'background-color', 'background-image'):
            for m in COLOR_RE.finditer(v):
                c = parse_color(m.group(0))
                if not c or c[3] < 0.75: continue
                h, l, s = hls(c)
                if l >= 0.5 and s >= 0.45 and map_bg(c) is None: return True
    return False

def dark_decls(decls):
    """Restituisce le dichiarazioni scure (solo se almeno una cambia)."""
    mapped, any_change = [], False
    keep_fg = bright_bg_kept(decls)
    for k, v in decls:
        if not COLOR_PROPS.match(k): continue
        if keep_fg and k.lower() in ('color', 'fill', 'stroke'): continue
        imp = ''
        vv = v
        m = re.search(r'\s*!important\s*$', vv, re.I)
        if m: imp = ' !important'; vv = vv[:m.start()]
        if k.lower() in ('background', 'background-color') and 'var(--brand-dark)' in vv:
            # --brand-dark è il testo chiaro nel tema scuro: usato come sfondo diventa viola profondo
            any_change = True
            mapped.append((k, vv.replace('var(--brand-dark)', '#4c2c78') + imp))
            continue
        if 'var(' in vv and not COLOR_RE.search(vv): continue
        nv = map_value(k, vv)
        if nv is not None:
            any_change = True
            mapped.append((k, nv + imp))
        else:
            mapped.append((k, vv + imp))
    return mapped if any_change else []

def strip_comments(s): return re.sub(r'/\*.*?\*/', '', s, flags=re.S)

def parse_css(text):
    """Parser minimale: ritorna elenco di ('rule', sel, decls) o ('at', header, figli)."""
    text = strip_comments(text)
    i, n = 0, len(text)
    def block(i):
        nodes = []
        while i < n:
            while i < n and text[i] in ' \t\r\n;': i += 1
            if i >= n or text[i] == '}': return nodes, i + 1
            j = i; q = None
            while j < n and (q or text[j] not in '{};'):
                if q:
                    if text[j] == q: q = None
                elif text[j] in '"\'': q = text[j]
                j += 1
            head = text[i:j].strip()
            if j >= n or text[j] == ';' or text[j] == '}':
                i = j + (1 if j < n and text[j] == ';' else 0)
                continue
            if head.startswith('@'):
                kids, k = block(j + 1)
                nodes.append(('at', head, kids)); i = k
            else:
                depth, k = 1, j + 1
                while k < n and depth:
                    if text[k] == '{': depth += 1
                    elif text[k] == '}': depth -= 1
                    k += 1
                nodes.append(('rule', head, text[j+1:k-1])); i = k
        return nodes, i
    nodes, _ = block(0)
    return nodes

def prefix_selector(sel):
    out = []
    for s in re.split(r',(?![^(]*\))', sel):
        s = s.strip()
        if not s: continue
        if re.match(r'^(html|:root)\b', s):
            s = re.sub(r'^(html|:root)', PREFIX, s, count=1)
        else:
            s = PREFIX + ' ' + s
        out.append(s)
    return ',\n'.join(out)

def emit(nodes, indent=''):
    lines = []
    for nd in nodes:
        if nd[0] == 'rule':
            _, sel, body = nd
            if '<%' in sel or '<%' in body or '%>' in sel: continue
            dd = dark_decls(split_decls(body))
            if not dd: continue
            lines.append('%s%s{%s}' % (indent, prefix_selector(sel).replace('\n', ' '), ';'.join('%s:%s' % kv for kv in dd)))
        else:
            _, head, kids = nd
            if re.match(r'@(media|supports|layer)', head):
                sub = emit(kids, indent)
                if sub: lines.append('%s%s{\n%s\n%s}' % (indent, head, '\n'.join(sub), indent))
    return lines

# --- style in linea: style="background:#fff;color:#333" -------------------------------
STYLE_ATTR = re.compile(r'style\s*=\s*\\?(["\'])(.*?)\\?\1', re.S)
def inline_rules(text):
    rules = {}
    for m in STYLE_ATTR.finditer(text):
        val = m.group(2)
        if '<%' in val or '${' in val: 
            # prova comunque sui frammenti statici più semplici
            val = re.sub(r'<%.*?%>|\$\{[^}]*\}', ';', val)
        for k, v in split_decls(val):
            if not COLOR_PROPS.match(k): continue
            vv = re.sub(r'\s*!important\s*$', '', v, flags=re.I)
            nv = map_value(k, vv)
            if nv is None or not COLOR_RE.search(vv): continue
            key = (k.lower(), vv)
            rules[key] = nv
    out = []
    for (k, vv), nv in rules.items():
        # selettore che cerca la dichiarazione scritta così com'è nell'attributo
        for sep in ('%s:%s' % (k, vv), '%s: %s' % (k, vv)):
            lit = sep.replace('\\', '\\\\').replace('"', '\\"')
            out.append('%s [style*="%s" i]{%s:%s !important}' % (PREFIX, lit, k, nv))
    return out

def main():
    css_files = sorted(glob.glob(os.path.join(ROOT, 'public', '*.css')))
    css_files = [f for f in css_files if not f.endswith('ludi-dark.css') and not f.endswith('ludi-dark.gen.css')]
    css_files += sorted(glob.glob(os.path.join(ROOT, 'ludosteria', '*.css')))
    out = ['/* GENERATO da tools/gen-dark.py - non modificare a mano (correzioni in ludi-dark.css) */']
    for f in css_files:
        text = open(f, encoding='utf-8').read()
        r = emit(parse_css(text))
        if r: out.append('/* %s */' % os.path.basename(f)); out += r
    view_files = sorted(glob.glob(os.path.join(ROOT, 'views', '**', '*.ejs'), recursive=True))
    inline = []
    for f in view_files:
        text = open(f, encoding='utf-8').read()
        blocks = re.findall(r'<style[^>]*>(.*?)</style>', text, re.S)
        r = []
        for b in blocks:
            b = re.sub(r'<%.*?%>', ' ', b, flags=re.S)
            r += emit(parse_css(b))
        if r: out.append('/* %s */' % os.path.relpath(f, ROOT)); out += r
        inline += inline_rules(text)
    for f in sorted(glob.glob(os.path.join(ROOT, 'public', '*.js')) + glob.glob(os.path.join(ROOT, 'ludosteria', '*.js'))):
        inline += inline_rules(open(f, encoding='utf-8', errors='ignore').read())
    seen = set(); inl = []
    for r in inline:
        if r not in seen: seen.add(r); inl.append(r)
    out.append('/* stili in linea */'); out += inl
    # deduplica righe uguali mantenendo l'ordine
    final, seen = [], set()
    for line in out:
        if line.startswith('/*') or line not in seen:
            final.append(line); seen.add(line)
    dest = os.path.join(ROOT, 'public', 'ludi-dark.gen.css')
    open(dest, 'w', encoding='utf-8').write('\n'.join(final) + '\n')
    print('scritto', dest, len(final), 'righe', os.path.getsize(dest)//1024, 'KB')

main()
