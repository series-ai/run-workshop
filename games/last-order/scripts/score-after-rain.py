"""Render the 15-second handoff soundtrack. Requires NumPy, SciPy, and ffmpeg."""
from pathlib import Path
from subprocess import run

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 48000
FRAMES = 15 * RATE
rain_rng = np.random.default_rng(4791)
foley_rng = np.random.default_rng(651)
room = np.zeros((FRAMES, 2))
foley = np.zeros_like(room)


def seconds(length):
    return np.arange(round(length * RATE)) / RATE


def band(signal, low, high):
    return sosfilt(butter(3, [low, high], btype="bandpass", fs=RATE, output="sos"), signal)


def place(track, at, sound, pan):
    indices = (int(at * RATE) + np.arange(len(sound))) % FRAMES
    track[indices, 0] += sound * np.sqrt(1 - pan)
    track[indices, 1] += sound * np.sqrt(pan)


def close_sound(at, sound, pan):
    place(foley, at, sound, pan)
    # Two early reflections from the counter and the tiled wall.
    place(foley, at + .014, sound * .16, .46 * pan + .25)
    place(foley, at + .037, sound * .095, .83 - .59 * pan)


def attack(t, duration):
    return np.minimum(t / duration, 1)


def rain_bed():
    # Recreate the previous rain and extractor hum without its old action cues.
    t = seconds(15)
    for side in range(2):
        noise = rain_rng.normal(size=FRAMES)
        air = band(noise, 340, 2800)*.074 + band(noise, 3500, 8500)*.059
        room[:, side] += air*(.9 + .1*np.sin(t*2*np.pi/15 + side*.4))
        room[:, side] += .019*np.sin(2*np.pi*52*t + side*.1) + .008*np.sin(2*np.pi*104*t)
    for _ in range(1050):
        at = rain_rng.random()*15
        u = seconds(.08)
        hz = rain_rng.uniform(850, 5400)
        level = rain_rng.uniform(.008, .058)
        decay = rain_rng.uniform(80, 370)
        drop = np.sin(2*np.pi*(hz*u + 600*u*u)) + band(rain_rng.normal(size=len(u)), 1700, 9000)*.66
        drop *= level * np.exp(-u*decay)
        place(room, at, drop, rain_rng.uniform(.05, .95))
    u = seconds(.29)
    for at, hz, pan in [(1.60,630,.16),(3.36,740,.28),(10.47,865,.62),(12.46,610,.22),(13.82,830,.28)]:
        sound = .1*np.sin(2*np.pi*(hz*u + 1600*u*u))*np.exp(-u*20)*attack(u,.002)
        place(room, at, sound, pan)


def bowl(at, strength, pan, on_wood=False):
    t = seconds(.86)
    # The same porcelain rings at each contact. Wood damps its upper partials.
    ring = np.zeros_like(t)
    for hz, amplitude, loss in [(1096,1.,10),(2542,.47,17),(4027,.20,32),(5863,.07,46)]:
        decay = loss*(2.1 if on_wood else 1)
        ring += amplitude*np.exp(-t*decay)*np.sin(2*np.pi*hz*t)
    carrier = 194 if on_wood else 377
    ring += (.91 if on_wood else .33)*np.sin(2*np.pi*carrier*t)*np.exp(-t*42)
    noise = band(foley_rng.normal(size=len(t)), 1200, 6700)
    ring += .39*noise*np.exp(-t*135)
    close_sound(at, strength*ring*attack(t, .0014), pan)


def wrist_lift():
    duration = 1.21
    t = seconds(duration)
    velocity = np.sin(np.pi*t/duration)**1.7
    speed = 83 + 74*velocity
    phase = 2*np.pi*np.cumsum(speed)/RATE
    motor = np.sin(phase) + .36*np.sin(phase*2) + .16*np.sin(phase*5.01)
    teeth = band(foley_rng.normal(size=len(t)), 850, 2350)
    motor += .30*teeth*(.5 + .5*np.sin(phase*2))
    close_sound(5.2, .085*velocity*motor, .65)


def curtain_flap():
    # A loose hem catches the wind, then brushes the panel beside it.
    cloth_rng = np.random.default_rng(8821)
    for at, duration, level, pan in [(6.04,.28,.135,.25),(6.23,.19,.094,.29),(6.85,.34,.071,.33)]:
        t = seconds(duration)
        noise = cloth_rng.normal(size=len(t))
        weave = band(noise, 420, 2800) + .32*band(noise, 2750, 5400)
        fold = np.sin(2*np.pi*(168*t - 142*t*t)) * np.exp(-25*t)
        envelope = np.sin(np.pi*t/duration)**1.35
        close_sound(at, level*envelope*(.66*weave + .59*fold), pan)


rain_bed()
bowl(4.70, .115, .56)
wrist_lift()
curtain_flap()
bowl(13.35, .075, .39, on_wood=True)

# Match the room noise across the loop boundary.
fade = np.linspace(0, 1, 1200)[:, None]
room[-len(fade):] = room[-len(fade):]*(1-fade) + room[:len(fade)][::-1]*fade
mix = .88*(room + .75*foley)
if np.abs(mix).max() >= .89:
    raise ValueError("The mix exceeds the peak allowance.")
destination = Path(__file__).resolve().parents[1] / "src/film/art/after-rain.m4a"
run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2",
     "-i", "pipe:0", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
     str(destination)], input=mix.astype("<f4").tobytes(), check=True)
