"""Tiempos, camaras y piezas de «La rodilla por dentro» (dibujo de taller). frame(i,t) -> uniformes."""
import math
FPS = 30; DUR = 38.5; N = int(DUR * FPS); FOC = 2.25
lim = lambda x: max(0., min(1., x)); sua = lambda x: lim(x) ** 3 * (lim(x) * (6 * lim(x) - 15) + 10); mez = lambda a, b, u: a + (b - a) * u
def cae(t, g, alto=5.):  # altura de algo que cae y toca en g (rebote corto)
    if t < g - .5: return 40.
    if t < g: return alto * (1 - ((t - g + .5) / .5) ** 2)
    x = t - g; return .16 * abs(math.sin(x * 13)) * math.exp(-9 * x)
def sale(t, g): return 0 if t < g else 26 * (t - g) ** 2 if t < g + .6 else 40.  # se va hacia arriba
GOLPES = [2.10, 4.00, 10.10, 17.45, 20.95, 26.05, 28.35, 32.35]  # escalera, bisagra, pesa, reloj, frasco, vaso, calendario, caja
PASOS = [10.95, 11.35, 11.75]; ROTURAS = [18.62, 19.42]; CAPS = [24.05, 24.40, 24.75]; CHECKS = (28.75, 30.45); LIMA = (7.35, 12.3); CORTE1, CORTE2 = 12.55, 20.5
#  t, azimut, altura, distancia, mira(x,y,z), 1 = golpe de camara / 0 = lento
CAM = {0: [(0, .16, 2.55, 4.3, .10, 2.35, 0, 0), (.75, .20, 2.6, 4.1, .10, 2.35, 0, 0), (1.25, .20, 2.9, 8.4, -.42, 2.3, 0, 1), (3.55, .34, 2.8, 8.0, -.45, 2.3, 0, 0), (3.95, .26, 2.6, 7.4, -.62, 2.15, 0, 1), (5.6, .14, 2.6, 6.9, -.60, 2.15, 0, 0), (6.0, .30, 2.6, 4.7, .05, 2.36, 0, 1), (7.1, .26, 2.6, 4.2, .05, 2.36, 0, 0), (7.45, .16, 2.35, 3.2, .06, 2.30, 0, 1), (9.45, .02, 2.75, 3.0, .06, 2.30, 0, 0), (9.85, .24, 3.4, 9.3, .12, 3.0, 0, 1), (12.1, .12, 3.2, 8.2, .12, 3.0, 0, 0), (12.6, .10, 2.4, 2.2, -.1, 2.42, 0, 1)],
       1: [(12.55, .30, 2.7, 4.6, .05, 2.5, 0, 0), (12.95, .30, 2.9, 8.2, .25, 2.4, 0, 1), (14.55, .16, 2.9, 7.7, .25, 2.4, 0, 0), (14.9, .10, 2.7, 3.7, 0, 2.55, 0, 1), (16.95, -.12, 2.3, 3.3, 0, 2.5, 0, 0), (17.35, .20, 2.9, 8.6, -.55, 2.35, 0, 1), (20.5, .06, 2.7, 7.9, -.55, 2.35, 0, 0)],
       2: [(20.5, .16, 1.7, 5.4, 0, .95, 0, 0), (23.5, -.04, 1.6, 4.8, 0, .92, 0, 0), (23.85, .10, 2.5, 4.4, 1.45, .55, .2, 1), (25.55, .04, 2.4, 4.1, 1.50, .5, .2, 0), (25.95, .02, 2.2, 5.0, 1.62, .72, 0, 1), (27.85, -.06, 2.1, 4.7, 1.62, .72, 0, 0), (28.25, .02, 1.7, 5.0, -1.9, .95, -.2, 1), (31.0, -.08, 1.6, 4.5, -1.92, .98, -.2, 0), (31.4, .12, 1.7, 6.2, -.22, .28, 0, 1), (38.5, -.02, 1.65, 5.9, -.22, .28, 0, 0)]}

def esc(t): return 0 if t < CORTE1 else 1 if t < CORTE2 else 2
def cam(t, s):
    K = CAM[s]; a, b = next(((p, q) for p, q in zip(K, K[1:]) if p[0] <= t <= q[0]), (K[-2], K[-1])); u = lim((t - a[0]) / (b[0] - a[0])); u = sua(u) if b[7] else u
    az, y, d, x0, y0, z0 = [mez(p, q, u) for p, q in zip(a[1:7], b[1:7])]; te = 0
    for g in GOLPES + PASOS + ROTURAS:
        if t >= g and t - g < .6: te += (.05 if g in (10.10, 20.95) else .022) * d / 7 * math.exp(-9 * (t - g)) * math.sin(60 * (t - g))
    return [x0 + d * math.sin(az), y + te, z0 + d * math.cos(az)], [x0, y0 + te, z0]
def flex(t):
    o = lambda x: .42 - .38 * math.cos(2 * math.pi * x / 1.2)
    if t < 5.6: return o(t)
    f = mez(o(5.6), .30 + .18 * math.sin((t - 5.6) * 2.4), sua((t - 5.6) / .5)); f = mez(f, .10, sua((t - 9.5) / .4))
    for g, k in [(10.10, .42)] + [(p, .30) for p in PASOS]:
        x = t - g
        if x > 0: f += k * math.exp(-6 * x) * math.sin(min(x * 16, math.pi / 2 + x * 9))
    return max(0., f)
def apla(t, g): return 1 if t < g - .3 else 1.10 if t < g else 1 - .26 * math.exp(-7 * (t - g)) * math.cos(20 * (t - g))
def frame(i, t):
    s = esc(t); co, ct = cam(t, s); u = dict(T=t, CO=co, CT=ct, FOC=FOC)
    if s == 0:
        li = lim((t - LIMA[0]) / .1); li = float(int((t - LIMA[0]) / .13) % 2 == 0) if LIMA[0] < t < LIMA[0] + .55 else li
        u.update(FLEX=flex(t), LIMA=li, ESC=max(cae(t, 2.10), sale(t, 3.45)), BIS=max(cae(t, 4.0), sale(t, 5.55)), PES=cae(t, 10.10, 4.) - .0 - (0 if t < 10.10 else 0))
    if s == 1:
        ro = [0., 0., 0.]
        for k, g in zip((1, 2), ROTURAS): ro[k] = 0 if t < g else .02 + .98 * (1 - (1 - lim((t - g) / .75)) ** 3)
        ten = math.sin((t - 18.2) * 40) * .03 if 18.2 < t < 18.62 or 19.1 < t < 19.42 else 0
        u.update(TW=(t - 12.5) * .9 + ten * 3, ROM=ro, REL=cae(t, 17.45), ARENA=lim((t - 17.4) / 3.2))
    if s == 2:
        jy = 0 if t >= 20.95 else 4.9 * (20.95 - t) + 14 * (20.95 - t) ** 2; ck = 0 if t < CHECKS[0] else int(30 * lim((t - CHECKS[0]) / (CHECKS[1] - CHECKS[0]))) 
        u.update(JR=(.05 if t < 31.2 else .08) - math.atan2(co[0] - ct[0], co[2] - ct[2]), JP=[0, jy, 0] if t < 31.2 else [.32, 0, .25], JS=apla(t, 20.95), CAPS=[cae(t, g, 3.) for g in CAPS] if t < 31.2 else [40.] * 3, VASO=cae(t, 26.05) if t < 31.2 else 40., CAL=cae(t, 28.35) if t < 31.2 else 40., CHK=ck, CAJ=-20. if t < 31.2 else -.84 - 6 * (1 - lim((t - 31.95) / .4)) ** 2 + .12 * math.exp(-8 * max(0, t - 32.35)) * math.sin(22 * max(0, t - 32.35)))
    return dict(i=i, s=s, late=int(t * 10) % 5, u=u)
def pro(t, p, W=1080, H=1920):  # punto del mundo -> pixel
    co, ct = cam(t, esc(t)); n = lambda v: [c / math.sqrt(sum(q * q for q in v)) for c in v]; w = n([b - a for a, b in zip(co, ct)]); x = n([-w[2], 0, w[0]]); y = [x[1] * w[2] - x[2] * w[1], x[2] * w[0] - x[0] * w[2], x[0] * w[1] - x[1] * w[0]]
    v = [a - b for a, b in zip(p, co)]; d = lambda a: sum(q * r for q, r in zip(v, a)); z = d(w); return W / 2 + d(x) / z * FOC * H / 2, H / 2 - d(y) / z * FOC * H / 2, FOC * H / 2 / z
