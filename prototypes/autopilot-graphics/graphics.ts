// HyperFrames prototype — Autopilot graphics as HTML pages that HyperFrames
// renders to a transparent clip. Pure: options in, one self-contained
// index.html out, so the same function could run in the app or on a worker.
//
// Motion is a function of time only (`frame(t)`): HyperFrames seeks each frame
// by itself, possibly on different machines. It is driven by ~20 lines of our
// own code, not GSAP, whose free licence excludes no-code animation tools that
// compete with Webflow.
//
// The words come from a user's transcript, so every string is escaped and
// every colour checked before it reaches a page that runs in a browser.

import { parseCounterNumber } from "@/lib/auto-edit/counter";

export interface GraphicStyle {
  /** Highlight colour, #rrggbb. */
  accent: string;
  /** Font file in public/fonts (copied next to the page by the renderer). */
  fontFile: string;
}

export type Graphic =
  | { kind: "title"; text: string; highlight?: string; durationSec: number; style: GraphicStyle }
  | { kind: "counter"; text: string; label?: string; durationSec: number; style: GraphicStyle };

/** The clip is only as tall as the graphic needs: fewer pixels, faster render. */
export const GRAPHIC_SIZE = { title: { w: 1080, h: 640 }, counter: { w: 1080, h: 560 } } as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : "#FFD400");
const fontName = (f: string) => {
  if (!/^[\w.-]+\.ttf$/.test(f)) throw new Error(`Bad font file: ${f}`);
  return f;
};

/** Black or white, whichever reads on the accent. */
function inkOn(color: string): string {
  const n = parseInt(hex(color).slice(1), 16);
  const luma = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luma > 150 ? "#0B0F0D" : "#FFFFFF";
}

function titleBody(g: Extract<Graphic, { kind: "title" }>): string {
  const mark = g.highlight?.trim().toLowerCase();
  const words = g.text.trim().split(/\s+/).slice(0, 14);
  return `<div class="fit title" id="fit">${words.map((w) => {
    const on = mark && w.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "") === mark;
    return `<span class="w${on ? " on" : ""}">${on ? '<i class="bar"></i>' : ""}<b>${esc(w)}</b></span>`;
  }).join(" ")}</div>`;
}

const TITLE_FRAME = `
  var words = document.querySelectorAll(".w");
  var bar = document.querySelector(".bar");
  function frame(t) {
    var out = ease3in(prog(t, D - 0.32, 0.28));
    words.forEach(function (w, i) {
      var p = back(prog(t, 0.05 + i * 0.07, 0.42));
      var b = w.querySelector("b");
      b.style.transform = "translateY(" + ((1 - p) * 70 - out * 40) + "px) rotate(" + (1 - p) * 4 + "deg)";
      b.style.opacity = Math.min(1, prog(t, 0.05 + i * 0.07, 0.16)) * (1 - out);
    });
    if (bar) {
      var s = ease3out(prog(t, 0.05 + words.length * 0.07 + 0.1, 0.3));
      bar.style.transform = "skewX(-6deg) scaleX(" + s + ")";
      bar.style.opacity = 1 - out;
      bar.parentNode.style.color = s > 0.5 ? INK : "#fff";
      bar.parentNode.classList.toggle("flat", s > 0.5);
    }
  }`;

function counterBody(g: Extract<Graphic, { kind: "counter" }>): string {
  const n = parseCounterNumber(g.text);
  if (!n) throw new Error(`Not a countable number: ${g.text}`);
  // One column per digit; each rolls past a full turn more than the one before.
  let turn = 0;
  const cells = [...g.text.trim()].map((c) => {
    if (!/\d/.test(c)) return `<span class="s">${esc(c)}</span>`;
    const stop = Math.min(3, turn++) * 10 + Number(c);
    const strip = Array.from({ length: stop + 1 }, (_, i) => `<em>${i % 10}</em>`).join("");
    return `<span class="d" data-stop="${stop}"><span class="strip">${strip}</span></span>`;
  }).join("");
  return `<div class="fit num" id="fit">${cells}</div>
  <div class="track"><div class="fill"></div></div>
  ${g.label ? `<div class="label">${esc(g.label.trim().slice(0, 40))}</div>` : ""}`;
}

const COUNTER_FRAME = `
  var digits = document.querySelectorAll(".d");
  var num = document.querySelector(".num"), fill = document.querySelector(".fill");
  var track = document.querySelector(".track"), label = document.querySelector(".label");
  function frame(t) {
    var out = ease3in(prog(t, D - 0.32, 0.28));
    var p = back(prog(t, 0, 0.35));
    num.style.transform = "scale(" + (0.7 + 0.3 * p - 0.1 * out) + ")";
    num.style.opacity = prog(t, 0, 0.12) * (1 - out);
    digits.forEach(function (d, i) {
      var r = ease4out(prog(t, 0.08 + i * 0.06, 1.0));
      d.firstChild.style.transform = "translateY(" + -r * Number(d.dataset.stop) * 1.1 + "em)";
    });
    fill.style.transform = "scaleX(" + ease4out(prog(t, 0.1, 1.15)) + ")";
    track.style.opacity = prog(t, 0.05, 0.15) * (1 - out);
    if (label) {
      var l = ease3out(prog(t, 0.45, 0.35));
      label.style.transform = "translateY(" + (1 - l) * 24 + "px)";
      label.style.opacity = l * (1 - out);
    }
  }`;

export function graphicHtml(g: Graphic): string {
  const { w, h } = GRAPHIC_SIZE[g.kind];
  const accent = hex(g.style.accent);
  const D = Math.min(12, Math.max(1, g.durationSec));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${g.kind}</title><style>
@font-face { font-family: "Graphic"; src: url("assets/fonts/${fontName(g.style.fontFile)}"); }
* { margin: 0; box-sizing: border-box; }
html, body { width: ${w}px; height: ${h}px; overflow: hidden; background: transparent; }
#root { position: relative; width: ${w}px; height: ${h}px; font-family: "Graphic"; color: #fff; }
#card { position: absolute; inset: 0; padding: 40px 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.fit { font-size: 170px; line-height: 1.1; text-align: center; text-shadow: 0 6px 0 rgba(0,0,0,.55), 0 10px 34px rgba(0,0,0,.6); }
.title { font-size: 150px; line-height: 1.16; text-transform: uppercase; }
.w { position: relative; display: inline-block; padding: 0 .08em; }
.w b { position: relative; display: inline-block; font-weight: inherit; }
.w.flat { text-shadow: none; }
.bar { position: absolute; inset: .06em -.04em; background: ${accent}; border-radius: .07em; transform-origin: left center; }
.num { font-size: 250px; white-space: nowrap; display: flex; text-shadow: none; color: ${accent}; filter: drop-shadow(0 8px 0 rgba(0,0,0,.55)) drop-shadow(0 12px 26px rgba(0,0,0,.5)); }
.d { display: inline-block; height: 1.1em; overflow: hidden; }
.strip { display: block; }
.strip em { display: block; height: 1.1em; line-height: 1.1em; font-style: normal; text-align: center; }
.s { line-height: 1.1em; }
.track { width: 620px; height: 18px; margin-top: 18px; border-radius: 9px; background: rgba(0,0,0,.55); overflow: hidden; }
.fill { height: 100%; border-radius: 9px; background: ${accent}; transform-origin: left center; }
.label { margin-top: 26px; font-size: 58px; line-height: 1.15; text-transform: uppercase; text-shadow: 0 4px 0 rgba(0,0,0,.55), 0 6px 22px rgba(0,0,0,.7); }
</style></head><body>
<div id="root" data-composition-id="graphic" data-width="${w}" data-height="${h}" data-start="0" data-duration="${D}">
<div id="card" class="clip" data-start="0" data-duration="${D}" data-track-index="0">${g.kind === "title" ? titleBody(g) : counterBody(g)}</div>
</div>
<script>
(function () {
  var D = ${D}, INK = "${inkOn(accent)}";
  function prog(t, at, d) { return Math.max(0, Math.min(1, (t - at) / d)); }
  function ease3out(p) { return 1 - Math.pow(1 - p, 3); }
  function ease4out(p) { return 1 - Math.pow(1 - p, 4); }
  function ease3in(p) { return p * p * p; }
  function back(p) { var c = 1.5; return p <= 0 ? 0 : 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }
${g.kind === "title" ? TITLE_FRAME : COUNTER_FRAME}
  var now = 0;
  var tl = {
    play: function () {}, pause: function () {}, paused: function () { return true; }, add: function () {}, set: function () {},
    time: function () { return now; }, duration: function () { return D; }, totalDuration: function () { return D; },
    seek: function (t) { now = Number(t) || 0; frame(now); return tl; },
    totalTime: function (t) { return t === undefined ? now : tl.seek(t); }
  };
  window.__timelines = window.__timelines || {};
  // Shrink to fit once the font is in, then register: nothing renders before.
  document.fonts.load('100px "Graphic"').then(function () {
    var el = document.getElementById("fit"), size = parseFloat(getComputedStyle(el).fontSize);
    while (size > 40 && (el.scrollWidth > ${w - 128} || el.offsetHeight > ${g.kind === "title" ? h - 80 : 300})) { size -= 4; el.style.fontSize = size + "px"; }
    tl.seek(0);
    window.__timelines["graphic"] = tl;
  });
})();
</script></body></html>
`;
}
