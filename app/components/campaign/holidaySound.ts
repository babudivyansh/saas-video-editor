// The optional holiday jingle: sleigh bells (Christmas) or a pop and a chime
// (New Year), about a second long, made with Web Audio so there is no file to
// load. OFF for everyone until they switch it on; the choice is remembered in
// this browser. It only ever plays from a click (opening a gift), never by
// itself.

import { useSyncExternalStore } from "react";
import type { HolidaySeason } from "./HolidayDecor";

const KEY = "clipiro:holiday:sound";
const EVENT = "clipiro:holiday-sound";

function read(): boolean {
  try { return window.localStorage.getItem(KEY) === "1"; } catch { return false; }
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
}

export function useHolidaySound(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

export function setHolidaySound(on: boolean) {
  try { window.localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode: stays off */ }
  window.dispatchEvent(new Event(EVENT));
  if (on) play((a) => { bell(a, 1175, 0, 0.12); bell(a, 1568, 0.1, 0.12); });
}

let shared: AudioContext | null = null;
function play(fn: (a: AudioContext) => void) {
  try {
    shared ??= new AudioContext();
    void shared.resume();
    fn(shared);
  } catch { /* no Web Audio: silent */ }
}

function bell(a: AudioContext, freq: number, at: number, volume = 0.16) {
  [1, 2.76, 5.4].forEach((m, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.frequency.value = freq * m;
    const start = a.currentTime + at;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(volume / (i * 2 + 1), start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 1.3 / (i + 1));
    o.connect(g).connect(a.destination);
    o.start(start);
    o.stop(start + 1.5);
  });
}

function hiss(a: AudioContext, at: number, length: number, volume: number) {
  const buffer = a.createBuffer(1, a.sampleRate * length, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
  const src = a.createBufferSource();
  const g = a.createGain();
  const hp = a.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 4500;
  g.gain.value = volume;
  src.buffer = buffer;
  src.connect(hp).connect(g).connect(a.destination);
  src.start(a.currentTime + at);
}

/** Plays the season's jingle if this visitor switched sound on. */
export function playJingle(season: HolidaySeason) {
  if (!read()) return;
  play((a) => {
    if (season === "xmas") {
      [784, 988, 1175, 1568, 1319, 1175, 1568].forEach((f, i) => bell(a, f, i * 0.17));
      for (let i = 0; i < 8; i++) hiss(a, i * 0.17, 0.07, 0.09);
    } else {
      hiss(a, 0, 0.22, 0.4);
      [523, 659, 784, 1047].forEach((f, i) => bell(a, f, 0.12 + i * 0.09));
      [523, 659, 784, 1047, 1319].forEach((f) => bell(a, f, 0.62, 0.09));
    }
  });
}
