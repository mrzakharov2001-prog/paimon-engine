# Оригинальные фоны (SVG). Дизайнер может заменить файлы в assets/bg/ на свои.
import random, math
W, H = 900, 1600

def stars(n, top, bot, col):
    return ''.join(f'<circle cx="{random.randrange(W)}" cy="{random.randrange(top,bot)}" r="{random.choice([.7,.9,1.2,1.6,2.2])}" fill="{col}" opacity="{random.uniform(.25,.9):.2f}"/>' for _ in range(n))

def glow(x, y, rx, ry, col, op, i):
    return f'<radialGradient id="g{i}"><stop stop-color="{col}" stop-opacity="{op}"/><stop offset="1" stop-color="{col}" stop-opacity="0"/></radialGradient><ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="url(#g{i})"/>'

def ridge(base, amp, col, op, step=60):
    y, pts = base, [f'0,{H}']
    for x in range(0, W + step, step):
        y = base - random.random() * amp
        pts.append(f'{x},{y:.0f}')
    pts.append(f'{W},{H}')
    return f'<polygon points="{" ".join(pts)}" fill="{col}" opacity="{op}"/>'

def island(x, y, s, col, edge):
    under = f'M{x-s},{y} Q{x-s*.5},{y+s*.35} {x-s*.2},{y+s*.55} L{x},{y+s*1.05} L{x+s*.18},{y+s*.5} Q{x+s*.7},{y+s*.3} {x+s},{y}'
    top = f'M{x-s},{y} Q{x-s*.4},{y-s*.22} {x},{y-s*.12} Q{x+s*.5},{y-s*.26} {x+s},{y} Z'
    tower = f'M{x-s*.12},{y-s*.1} v{-s*.45} l{s*.07},{-s*.18} l{s*.07},{s*.18} v{s*.45}Z'
    return f'<path d="{under}Z" fill="{col}"/><path d="{top}" fill="{col}"/><path d="{tower}" fill="{col}"/><path d="{top}" fill="none" stroke="{edge}" stroke-width="2" opacity=".55"/>'

def constellation(x, y, col):
    p = [(x, y)]
    for _ in range(5):
        p.append((p[-1][0] + random.randint(30, 90), p[-1][1] + random.randint(-60, 60)))
    line = ' '.join(f'{a},{b}' for a, b in p)
    return f'<polyline points="{line}" fill="none" stroke="{col}" opacity=".3"/>' + ''.join(f'<circle cx="{a}" cy="{b}" r="3" fill="{col}" opacity=".75"/>' for a, b in p)

def scene(name, sky, neb, far, mid, near, star, seed, rings=True):
    random.seed(seed)
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">',
         '<linearGradient id="s" x1="0" y1="0" x2="0" y2="1">' + ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in zip((0, .55, 1), sky)) + '</linearGradient>',
         f'<rect width="{W}" height="{H}" fill="url(#s)"/>']
    for i, (x, y, rx, ry, c, op) in enumerate(neb):
        s.append(glow(x, y, rx, ry, c, op, i))
    s.append(stars(260, 0, 1100, star))
    s.append(constellation(70, 260, star) + constellation(480, 560, star))
    if rings:
        for r, o in ((150, .28), (185, .14), (240, .08)):
            s.append(f'<circle cx="680" cy="300" r="{r}" fill="none" stroke="{star}" opacity="{o}"/>')
        s.append(glow(680, 300, 130, 130, star, .5, 20) + f'<circle cx="680" cy="300" r="46" fill="{star}" opacity=".85"/>')
    s.append(ridge(1230, 260, far, .55, 75) + glow(450, 1230, 640, 120, star, .16, 21))
    s.append(island(190, 930, 120, mid, star) + island(720, 760, 62, mid, star) + island(520, 1080, 40, far, star))
    s.append(ridge(1390, 190, mid, .9, 60) + glow(300, 1400, 600, 90, star, .1, 22) + ridge(1540, 120, near, 1, 45))
    s.append('</svg>')
    open(f'assets/bg/{name}.svg', 'w').write(''.join(s))

scene('main-a', ('#070a22', '#1b1f5c', '#3a2a6b'), [(150, 420, 520, 300, '#4a5cff', .35), (760, 800, 460, 360, '#c04fd0', .28), (380, 1150, 600, 220, '#f0a960', .22)], '#2b2f6e', '#141843', '#090b24', '#ffe9b8', 1)
scene('main-b', ('#f7eeda', '#eeddb8', '#d9b98a'), [(150, 420, 520, 300, '#ffffff', .6), (760, 800, 460, 360, '#e0a46a', .25), (380, 1150, 600, 220, '#fff6d8', .5)], '#c4a270', '#b08a58', '#977043', '#9a6a30', 2)
scene('main-c', ('#031a22', '#0a4752', '#127a78'), [(150, 420, 520, 300, '#59f0d0', .25), (760, 800, 460, 360, '#4aa0ff', .28), (380, 1150, 600, 220, '#b8fff0', .2)], '#1b6a70', '#0a3c46', '#04222a', '#c8fff2', 3)
for i, (el, dark, col) in enumerate([('pyro', '#2a0a10', '#ff6a3d'), ('hydro', '#06163a', '#3d9bff'), ('cryo', '#0a2438', '#9fe8ff'), ('electro', '#180a34', '#b070ff'),
                                     ('dendro', '#0b2410', '#8fe04a'), ('anemo', '#07282a', '#5ff0c4'), ('geo', '#2a1d05', '#ffc445')]):
    scene(f'el-{el}', (dark, dark, '#05060f'), [(600, 380, 560, 520, col, .55), (120, 980, 420, 340, col, .28), (500, 1400, 700, 180, col, .35)], '#151527', '#0c0c18', '#05050c', col, 10 + i, rings=False)
