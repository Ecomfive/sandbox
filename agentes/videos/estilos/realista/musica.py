"""Musica original de «Misma edad, distinta rodilla» a 120 pulsos (los cortes caen en el pulso).   musica.py unica VOZ.wav SALIDA.wav"""
import sys
import numpy as np
import montar
SR, T = montar.SR, montar.T; n = int(SR * T); rng = np.random.default_rng(11); N = 2 ** 22; fr = np.fft.rfftfreq(N, 1 / SR); f = lambda m: 440 * 2 ** ((m - 69) / 12); E = lambda d: np.arange(int(d * SR)) / SR
SEC = [(0, 4), (4, 8), (8, 13), (13, 17), (17, 22), (22, 27), (27, 32)]
def filtra(x, a, b): return np.fft.irfft(np.fft.rfft(x, N) * np.exp(-(fr / b) ** 2) * (1 - np.exp(-(fr / a) ** 2)), N)[:len(x)]
RU = [filtra(rng.normal(size=SR * 2), a, b) for a, b in ((900, 3200), (5000, 12000), (300, 2200))]; RU = [r / r.std() for r in RU]
def musica(est):
    st = np.zeros((2, n + SR * 5)); eco = np.zeros_like(st)
    def pon(t, s, v, p=0., r=.25):
        i = int(t * SR); s = s[:st.shape[1] - i]; q = np.stack([s * np.sqrt(.5 - p / 2), s * np.sqrt(.5 + p / 2)]) * v; st[:, i:i + len(s)] += q; eco[:, i:i + len(s)] += q * r
    def rodas(m, d=2.2): e = E(d); return np.sin(2 * np.pi * f(m) * e + (1.1 * np.exp(-e * 5) + .15) * np.sin(2 * np.pi * f(m) * e) + .22 * np.exp(-e * 22) * np.sin(2 * np.pi * f(m) * 14 * e)) * np.exp(-e * 1.5) * np.minimum(1, e / .004) * np.minimum(1, (d - e) / .2)
    def campana(m, d=1.6): e = E(d); return (np.sin(2 * np.pi * f(m) * e) + .35 * np.sin(2 * np.pi * f(m) * 2.76 * e) * np.exp(-e * 7)) * np.exp(-e * 3.4) * np.minimum(1, e / .002)
    def marimba(m, d=.8): e = E(d); return (np.sin(2 * np.pi * f(m) * e) * np.exp(-e * 8) + .35 * np.sin(2 * np.pi * f(m) * 3.93 * e) * np.exp(-e * 26)) * np.minimum(1, e / .002)
    def guit(m, d=.7): e = E(d); return sum(np.sin(2 * np.pi * f(m) * h * e + h) / h ** 1.3 * np.exp(-e * (5 + 3.2 * h)) for h in range(1, 8)) * np.minimum(1, e / .002)
    def bajo(m, d): e = E(d); return (np.sin(2 * np.pi * f(m) * e) + .3 * np.sin(4 * np.pi * f(m) * e)) * np.minimum(1, e / .008) * np.minimum(1, (d - e) / .06) * np.exp(-e * 1.2)
    def colchon(m, d): e = E(d + 1.); return sum(np.sin(2 * np.pi * f(m) * h * (1 + .0015 * j) * e + 2 * j + h) / h ** 2 for h in range(1, 6) for j in (-1, 0, 1)) * np.clip(e / .7, 0, 1) * np.clip((d + 1 - e) / 1., 0, 1)
    def bombo(k=8): e = E(.5); return np.sin(2 * np.pi * (48 * e + 4.5 * (1 - np.exp(-e * 34)))) * np.exp(-e * k)
    def chasq(): e = E(.16); return RU[0][:len(e)] * (np.exp(-e * 60) + .5 * np.exp(-np.maximum(e - .012, 0) * 45) * (e > .012))
    def palma(): e = E(.25); return RU[2][:len(e)] * np.exp(-e * 24)
    def shk(k=60): e = E(.09); return RU[1][:len(e)] * np.exp(-e * k)
    def aire(d, sube=True): e = E(d); u = e / d; x = np.resize(RU[0], len(e)); y = np.resize(RU[1], len(e)); return (x * (1 - u) + y * u) * (u ** 2 if sube else np.sin(np.pi * u) ** 2)
    # --- 0 a 12: pulso de intriga en la menor; 12 a 21,5: se vacia; 21,5 en adelante: do mayor, luminoso
    A1 = [(45, (57, 60, 64)), (41, (57, 60, 65)), (48, (55, 60, 64)), (43, (55, 59, 62))]; OST = (0, 2, 1, 2, 3, 2, 1, 2)
    for k in range(11):
        t = 2. * k; d = 2. if k < 10 else 1.5; ba, ac = A1[k % 4]; no = [x + 12 for x in ac] + [ac[0] + 24]; vacio = t >= 12
        [pon(t, colchon(x, d), .013 if not vacio else .017, (j - 1) * .5, .5) for j, x in enumerate(ac)]
        for s in range(int(d / .25)): pon(t + s * .25, (rodas if vacio else marimba)(no[OST[s]], 1.2), (.050 if s % 2 == 0 else .034) if vacio else (.10 if s % 4 == 0 else .062), .35 * (-1) ** s, .5)
        pon(t, bajo(ba if ba < 44 else ba - 12, min(d, 1.6)), .17, 0, .1)
        if not vacio:
            for s in range(4): pon(t + s * .5, bombo(12), .20 if s % 2 == 0 else .10, 0, .1)
            [pon(t + s * .25, shk(80), .010 if s % 2 else .006, .4, .1) for s in range(8)]
    A2 = [(48, (55, 60, 64)), (43, (55, 59, 62)), (45, (57, 60, 64)), (41, (57, 60, 65))]; PM = [(0, 2), (.25, 1), (.625, 3), (1., 0), (1.25, 2), (1.625, 1)]
    ME = [(0, 79), (.375, 76), (.75, 79), (1.5, 84), (2, 83), (2.5, 79), (3, 74), (3.5, 79), (4, 81), (4.375, 76), (4.75, 72), (5.5, 76), (6, 77), (6.5, 72), (7, 74)]
    for k in range(9):
        t = 21.5 + 2 * k; ba, ac = A2[k % 4]; no = [x + 12 for x in ac] + [ac[0] + 24]; lleno = k >= 2 and t < 40
        [pon(t + o, marimba(no[i]), .12, .35 * np.sin(k + o * 5), .35) for o, i in PM]; [pon(t, colchon(x, 2.), .012, (j - 1) * .5, .4) for j, x in enumerate(ac)]; [pon(t + o, bajo(ba - 12 if ba > 44 else ba, .34), .23, 0, .05) for o in (0, .75, 1.)]
        [pon(t + o, sum(np.pad(guit(x), (j * 353, (2 - j) * 353)) for j, x in enumerate(ac)), .036, -.4, .3) for o in (.25, .75, 1.25, 1.75)]
        for s in range(16):
            u = t + s * .125; pon(u, shk(75), .012 if s % 2 == 0 else .006, .4, .1)
            if s % 4 == 0: pon(u, bombo(10), .32 if lleno else .18, 0, .05)
            if lleno and s in (4, 12): pon(u, palma(), .050, .1, .35)
    for c in (21.5, 29.5, 35.5): [pon(c + o, campana(x, 1.), .045, .35 * (-1) ** i, .5) for i, (o, x) in enumerate(ME) if c + o < (29.4 if c < 29 else 35.3 if c < 35 else 39.4)]
    fin = (48, 60, 64, 67, 72); pon(39.5, bombo(4), .30, 0, .2); [pon(39.5 + .03 * j, marimba(x, 1.4), .10, (j - 2) * .3, .5) for j, x in enumerate(fin)]; [pon(39.6 + .07 * j, campana(x + 24, 1.1), .025, (j - 2) * .35, .6) for j, x in enumerate(fin)]
    # --- efectos: golpe y roce cuando se traba (1,10 s), entradas de plano, frasco, capsulas, calendario, sellos
    def roce(d): e = E(d); return np.resize(RU[2], len(e)) * (.35 + .65 * (np.sin(2 * np.pi * 29 * e) > .2)) * np.sin(np.pi * e / d) ** .7
    if est == "A": [(pon(c, chasq(), .20, .1, .3), pon(c + .03, chasq(), .12, -.1, .3), pon(c, bombo(10), .34, 0, .25), pon(c + .04, roce(.30), .055, .2, .25)) for c in (.35, 1.05, 1.80)]
    elif est == "B": pon(.10, aire(.38), .05, 0, .3); [(pon(c, bombo(6), v, 0, .3), pon(c, palma(), v * .12, 0, .4)) for c, v in ((.48, .60), (1.35, .36), (2.15, .36))]
    elif est == "C": pon(0, bombo(5), .40, 0, .3); [pon(.12 + .15 * i, marimba(79 + (i * 5) % 7, .25), .05, .5 * (-1) ** i, .25) for i in range(12)]; pon(1.55, bombo(7), .36, 0, .3)
    else: pon(1.10, bombo(9), .42, .4, .3); pon(1.10, chasq(), .12, .4, .3)
    for t0, d, v in (((1.12, .45, .050), (1.74, .35, .036), (2.36, .35, .036)) if est == 'unica' else ()) + ((3.8, .3, .028), (4.6, .3, .028), (16.75, .40, .055), (17.45, .3, .030)): pon(t0, roce(d), v, .3, .25)
    pon(16.75, bombo(9), .34, 0, .3)
    for c in (3, 5.5, 9, 12, 15.5, 21.5, 25, 28.5, 31.5, 35): pon(c - .7, aire(.7), .030, 0, .3); pon(c, bombo(6), .24 if c >= 21.5 else .16, 0, .3)
    pon(3.0, aire(1.1, False), .05, 0, .3); pon(22.1, bombo(7), .40, 0, .25)
    for i in range(13): pon(22.47 + .085 * i, marimba(84 + (i * 5) % 7, .25), .030, .5 * (-1) ** i, .2)
    for i in range(3): pon(25.14 + .22 * i, campana((79, 84, 88)[i], .9), .055, (i - 1) * .4, .4)
    for i in range(30): pon(28.62 + .060 * i, shk(170), .030, -.4 + .027 * i, .1)
    pon(30.45, campana(91, 1.), .04, .2, .5)
    for t0, ms in ((36.47, (79, 84)), (38.02, (79, 88)), (38.92, (83, 88, 95))): [pon(t0 + .06 * i, campana(x, 1.1), .05, .3 * (-1) ** i, .5) for i, x in enumerate(ms)]
    m = int(1.6 * SR); e = np.arange(m) / SR; ir = rng.normal(size=(2, m)) * np.exp(-e * 4); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True)); return (st + np.fft.irfft(np.fft.rfft(eco, N) * np.fft.rfft(ir, N) / (1 + (fr / 5000) ** 2), N)[:, :st.shape[1]])[:, :n]
est, voz, sal = sys.argv[1:4]; mus = musica(est); assert np.isfinite(mus).all(); montar.musica = lambda: mus; montar.audio(voz, sal)
