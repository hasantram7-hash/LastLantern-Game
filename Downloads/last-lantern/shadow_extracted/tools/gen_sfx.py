#!/usr/bin/env python3
"""Generate layered procedural WAV sound effects for Shadow Run: Kai's Path."""
import math
import os
import wave
import numpy as np

SR = 44100
OUT_DIR = "/workspace/assets/audio"
os.makedirs(OUT_DIR, exist_ok=True)


def save_wav(name: str, samples: np.ndarray) -> None:
    peak = np.max(np.abs(samples))
    if peak > 0.95:
        samples = samples * (0.92 / peak)
    pcm = np.clip(samples * 32767.0, -32767, 32767).astype(np.int16)
    path = os.path.join(OUT_DIR, name)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def env_exp(n: int, decay: float, attack: float = 0.004) -> np.ndarray:
    t = np.linspace(0.0, n / SR, n, endpoint=False)
    att = np.minimum(1.0, t / max(attack, 1e-4))
    return att * np.exp(-decay * t)


def lowpass(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    alpha = dt / (rc + dt)
    out = np.empty_like(x)
    y = 0.0
    for i in range(len(x)):
        y += alpha * (x[i] - y)
        out[i] = y
    return out


def gen_jump() -> np.ndarray:
    dur = 0.19
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    freq = 220.0 * np.exp(t * 7.2)
    phase = 2 * math.pi * np.cumsum(freq) / SR
    tone = 0.45 * np.sin(phase) + 0.18 * np.sin(phase * 2.0)
    rng = np.random.default_rng(1)
    whoosh = lowpass(rng.normal(0, 0.35, n), 1400.0) * env_exp(n, 16.0, 0.01)
    return (tone * env_exp(n, 14.0, 0.005) + whoosh) * 0.85


def gen_double_jump() -> np.ndarray:
    dur = 0.24
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    freq = 360.0 * np.exp(t * 6.5)
    phase = 2 * math.pi * np.cumsum(freq) / SR
    tone = 0.42 * np.sin(phase) + 0.24 * np.sin(phase * 1.5)
    rng = np.random.default_rng(2)
    air = lowpass(rng.normal(0, 0.45, n), 2400.0) * env_exp(n, 13.0, 0.008)
    return (tone * env_exp(n, 11.0, 0.004) + air) * 0.85


def gen_slide() -> np.ndarray:
    dur = 0.26
    n = int(SR * dur)
    rng = np.random.default_rng(3)
    noise = rng.normal(0, 0.6, n)
    filt = lowpass(noise, 950.0) - lowpass(noise, 220.0)
    t = np.linspace(0, dur, n, endpoint=False)
    env = np.minimum(1.0, t / 0.025) * np.exp(-8.5 * t)
    sub = 0.25 * np.sin(2 * math.pi * (140 - 60 * t / dur) * t) * np.exp(-12 * t)
    return (filt * env * 1.3 + sub) * 0.8


def gen_lane() -> np.ndarray:
    dur = 0.11
    n = int(SR * dur)
    rng = np.random.default_rng(4)
    noise = lowpass(rng.normal(0, 0.4, n), 1800.0) - lowpass(rng.normal(0, 0.2, n), 400.0)
    t = np.linspace(0, dur, n, endpoint=False)
    tone = 0.22 * np.sin(2 * math.pi * (320 + 260 * t / dur) * t)
    return (noise * 0.8 + tone) * env_exp(n, 26.0, 0.004) * 0.65


def gen_slash() -> np.ndarray:
    dur = 0.20
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    rng = np.random.default_rng(5)
    # Crisp metallic blade swish + high steel ring
    noise = rng.normal(0, 0.7, n)
    swish = (lowpass(noise, 4800.0) - lowpass(noise, 900.0)) * env_exp(n, 19.0, 0.006)
    f_ring = 1480.0 * np.exp(-t * 3.8)
    ring = 0.30 * np.sin(2 * math.pi * np.cumsum(f_ring) / SR) * env_exp(n, 16.0, 0.002)
    ring2 = 0.18 * np.sin(2 * math.pi * 2960.0 * t) * env_exp(n, 22.0, 0.002)
    return (swish * 1.1 + ring + ring2) * 0.9


def gen_shatter() -> np.ndarray:
    dur = 0.30
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    rng = np.random.default_rng(6)
    # Crisp wood crack + bamboo clatter
    crack = (lowpass(rng.normal(0, 0.9, n), 3200.0) - lowpass(rng.normal(0, 0.5, n), 250.0))
    env = env_exp(n, 13.0, 0.002)
    clack1 = 0.4 * np.sin(2 * math.pi * 520 * t) * np.exp(-38 * t)
    clack2 = 0.3 * np.sin(2 * math.pi * 780 * np.maximum(0, t - 0.035)) * np.exp(-32 * np.maximum(0, t - 0.035)) * (t >= 0.035)
    punch = 0.45 * np.sin(2 * math.pi * (140 * np.exp(-12 * t)) * t) * np.exp(-18 * t)
    return (crack * env * 0.85 + clack1 + clack2 + punch) * 0.92


def gen_coin() -> np.ndarray:
    dur = 0.22
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    # Jade chime pentatonic two-note sparkle (D6 -> A6)
    n1 = np.sin(2 * math.pi * 1174.66 * t) * env_exp(n, 18.0, 0.002)
    t2 = np.maximum(0.0, t - 0.045)
    mask2 = (t >= 0.045).astype(np.float64)
    n2 = (0.85 * np.sin(2 * math.pi * 1760.0 * t2) + 0.3 * np.sin(2 * math.pi * 3520.0 * t2)) * np.exp(-15.0 * t2) * mask2
    return (0.45 * n1 + 0.50 * n2) * 0.8


def gen_stumble() -> np.ndarray:
    dur = 0.38
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    rng = np.random.default_rng(7)
    # Heavy taiko thud + demon growl rumble
    thud_f = 150.0 * np.exp(-t * 9.0) + 42.0
    thud = 0.75 * np.sin(2 * math.pi * np.cumsum(thud_f) / SR) * env_exp(n, 9.0, 0.003)
    grit = lowpass(rng.normal(0, 0.65, n), 750.0) * env_exp(n, 12.0, 0.005)
    growl = 0.3 * np.sin(2 * math.pi * 78.0 * t + 3.0 * np.sin(2 * math.pi * 24.0 * t)) * env_exp(n, 6.0, 0.02)
    return (thud + grit + growl) * 0.92


def gen_gameover() -> np.ndarray:
    dur = 0.75
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    # Dramatic descending Japanese shamisen/taiko hit + gong decay
    boom_f = 110.0 * np.exp(-t * 4.0) + 36.0
    boom = 0.7 * np.sin(2 * math.pi * np.cumsum(boom_f) / SR) * env_exp(n, 4.2, 0.004)
    gong = (
        0.35 * np.sin(2 * math.pi * 220.0 * t)
        + 0.25 * np.sin(2 * math.pi * 293.66 * t)
        + 0.20 * np.sin(2 * math.pi * 415.3 * t)
    ) * env_exp(n, 3.5, 0.008)
    rng = np.random.default_rng(8)
    wash = lowpass(rng.normal(0, 0.3, n), 1200.0) * env_exp(n, 4.5, 0.01)
    return (boom + gong + wash) * 0.9


def gen_ui_click() -> np.ndarray:
    dur = 0.075
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    # Wooden clapper (hyoshigi) tap
    tone = 0.55 * np.sin(2 * math.pi * 920.0 * t) + 0.30 * np.sin(2 * math.pi * 1840.0 * t)
    return tone * env_exp(n, 48.0, 0.001) * 0.75


if __name__ == "__main__":
    save_wav("jump.wav", gen_jump())
    save_wav("double_jump.wav", gen_double_jump())
    save_wav("slide.wav", gen_slide())
    save_wav("lane.wav", gen_lane())
    save_wav("slash.wav", gen_slash())
    save_wav("shatter.wav", gen_shatter())
    save_wav("coin.wav", gen_coin())
    save_wav("stumble.wav", gen_stumble())
    save_wav("gameover.wav", gen_gameover())
    save_wav("ui_click.wav", gen_ui_click())
    print("Generated 10 SFX WAV files in", OUT_DIR)
