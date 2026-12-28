"""Musica de pizzicato + efectos sincronizados con guion.py + voz -> mezcla.wav"""
import sys, wave
from pathlib import Path
import numpy as np
from guion import *
A = Path(__file__).parent
with wave.open(str(A / "voz.wav")) as w: SR = w.getframerate(); v = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32768.
n = int(SR * DUR); v = np.pad(v, (0, max(0, n - len(v))))[:n]; mu = np.zeros(n); fx = np.zeros(n); rn = np.random.default_rng(5); tt = lambda s: np.arange(int(s * SR)) / SR
def pon(b, t, s, g=1.):
    k = int(t * SR)
    if k < n: s = s[:n - k]; b[k:k + len(s)] += s * g
def pluck(f, d=.42, br=.35): t = tt(d); return np.exp(-9.5 * t) * (np.sin(2 * np.pi * f * t) + br * np.sin(4 * np.pi * f * t) * np.exp(-12 * t) + .12 * np.sin(6 * np.pi * f * t) * np.exp(-20 * t)) * np.minimum(1, t * 400)
def bajo(f): t = tt(.38); return np.exp(-6 * t) * np.sin(2 * np.pi * f * t + .4 * np.sin(2 * np.pi * f * t)) * np.minimum(1, t * 200)
def ruido(d, k): t = tt(d); q = rn.normal(size=len(t)); return (q - np.convolve(q, np.ones(k) / k, "same")) if k < 9 else np.convolve(q, np.ones(k) / k, "same") * 3
def bombo(): t = tt(.22); return np.exp(-16 * t) * np.sin(2 * np.pi * (52 * t + 5 * (1 - np.exp(-35 * t))))
B = 60 / 116; h = B / 2; m2f = lambda m: 440 * 2 ** ((m - 69) / 12)
AC = [(43, 59, 62, 67), (50, 57, 62, 66), (40, 59, 64, 67), (48, 60, 64, 67)]; MEN = [(40, 59, 64, 67), (45, 57, 60, 64), (40, 59, 64, 67), (47, 59, 63, 66)]
MEL = [71, 0, 74, 71, 0, 74, 79, 0, 78, 0, 74, 69, 0, 74, 78, 0, 76, 0, 79, 76, 0, 71, 76, 0, 76, 0, 72, 76, 79, 0, 76, 74]
for i in range(int((DUR - .6) / h)):
    t = i * h; c = i // 8 % 4; serio = 17.1 < t < 20.8; X = (MEN if serio else AC)[c]; q = i % 8
    if q in (0, 3, 4, 7): pon(mu, t, bajo(m2f(X[0])), .30 if q in (0, 4) else .2)
    if q in (1, 3, 5, 6): [pon(mu, t + .006 * k, pluck(m2f(z), .3), .055) for k, z in enumerate(X[1:])]
    if MEL[i % 32] and not serio: pon(mu, t, pluck(m2f(MEL[i % 32]), .5, .5), .085 if t > 20.8 or t < 17 else .06)
    if serio and q % 2 == 0: pon(mu, t, pluck(m2f(X[1 + q // 2 % 3] + 12), .6), .06)
    if not serio:
        pon(mu, t, ruido(.05, 3) * np.exp(-70 * tt(.05)), .035 if q % 2 else .02)
        if q in (0, 4): pon(mu, t, bombo(), .30)
        if q in (2, 6): pon(mu, t, ruido(.11, 5) * np.exp(-34 * tt(.11)), .055)
def golpe(t, g=1.): pon(fx, t, bombo(), .85 * g); pon(fx, t, ruido(.12, 12) * np.exp(-38 * tt(.12)), .30 * g)
def pops(t, f=420, g=.26): x = tt(.09); pon(fx, t, np.exp(-38 * x) * np.sin(2 * np.pi * (f * x + 3000 * x * x)), g)
def aire(t, d=.4, g=.34): x = tt(d); pon(fx, t, ruido(d, 14) * np.sin(np.pi * x / d) ** 2, g)
for g, k in zip(GOLPES, (.7, .8, 1.25, .7, 1.1, .6, .7, .8)): golpe(g, k); aire(g - .42, .42, .16)
for g in PASOS: golpe(g, .55)
x = tt(.9); pon(fx, 10.10, np.exp(-5 * x) * (np.sin(2 * np.pi * 311 * x) + .6 * np.sin(2 * np.pi * 827 * x) + .3 * np.sin(2 * np.pi * 1390 * x)), .07)  # hierro
x = tt(.35); pon(fx, 4.0, np.exp(-14 * x) * (np.sin(2 * np.pi * 1480 * x) + .5 * np.sin(2 * np.pi * 2970 * x)), .06)
for g in ROTURAS: x = tt(.2); pon(fx, g, np.exp(-45 * x) * rn.normal(size=len(x)), .34); pon(fx, g, np.exp(-14 * x) * np.sin(2 * np.pi * (520 * x - 900 * x * x)), .26)
for k, g in enumerate(CAPS): pops(g, 480 + 130 * k, .32)
x = tt(.5); pon(fx, 26.05, np.exp(-7 * x) * (np.sin(2 * np.pi * 2093 * x) + .5 * np.sin(2 * np.pi * 3520 * x)), .06)
for k in range(30): x = tt(.05); pon(fx, CHECKS[0] + (CHECKS[1] - CHECKS[0]) * (k + 1) / 30, np.exp(-75 * x) * np.sin(2 * np.pi * (700 + 22 * k) * x), .13)
for t in (7.35, 7.61, 7.87): pops(t, 640, .18)
for t in (8.3, 13.45, 14.95, 17.4, 22.05, 28.15, 29.42, 31.45): pops(t)
for t in (.85, 3.55, 5.6, 7.1, 9.45, 12.2, 14.55, 16.95, 23.5, 25.55, 27.85, 31.0): aire(t)
for t in (32.85, 34.75, 36.0): pops(t, 560, .30)
for k, z in enumerate((79, 83, 86)): pon(fx, 36.02 + .07 * k, pluck(m2f(z), .7, .3), .10)
for z in (43, 59, 62, 67, 74, 79): pon(mu, DUR - 1.35, pluck(m2f(z), 1.2, .3), .10)
e = np.convolve(np.abs(v), np.ones(int(.12 * SR)) / int(.12 * SR), "same"); q = np.clip(e / .06, 0, 1); mu *= 1 - .62 * q; fx *= 1 - .35 * q
y = v * .95 + mu * .95 + fx * .75; y[-int(.3 * SR):] *= np.linspace(1, 0, int(.3 * SR)); y = np.tanh(y * 1.1); y *= .95 / np.abs(y).max(); r = lambda a: 20 * np.log10(np.sqrt(np.mean(a ** 2)) + 1e-9); print(f"voz {r(v):.1f} musica {r(mu):.1f} efectos {r(fx):.1f} dB")
with wave.open(str(A / "mezcla.wav"), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y * 32767).astype("<i2").tobytes())
