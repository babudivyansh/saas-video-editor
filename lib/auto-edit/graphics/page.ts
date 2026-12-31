// Autopilot animated graphics — the page. Options in, one self-contained HTML
// file out (fonts inlined), which graphics-worker/ turns into a transparent
// clip with HyperFrames. Pure, so it is tested and previewed without AWS.
//
// Motion is a function of time only (`frame(t)`): HyperFrames seeks each frame
// by itself. It is driven by ~20 lines of our own code, not GSAP, whose free
// licence excludes no-code animation tools that compete with Webflow.
//
// The words come from a user's transcript, so every string is escaped and
// every colour checked before it reaches a page that runs in a browser.

import { parseCounterNumber } from "../counter";

interface GraphicBase {
  /** Clip size in pixels (even numbers): only as tall as the graphic needs. */
  width: number;
  height: number;
  durationSec: number;
  fontPx: number;
  /** #rrggbb */
  color: string;
  /** Highlight bar behind the key word, #rrggbb. */
  accent: string;
}

export type Graphic =
  /** The hook title, one entry per line as the assembler wrapped it. `pill` = a box in that colour behind each line. */
  | (GraphicBase & { kind: "title"; lines: string[]; highlight: string | null; pill: string | null })
  /** A single number that rolls up to its value. */
  | (GraphicBase & { kind: "counter"; text: string });

/** base64 .ttf files; `fallback` covers what the style's font lacks (Hindi, ₹). */
export interface GraphicFonts {
  main: string;
  fallback?: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (c: string, or: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : or);
const b64 = (s: string) => {
  if (!/^[A-Za-z0-9+/]+=*$/.test(s)) throw new Error("Font is not base64");
  return s;
};

/** Black or white, whichever reads on this colour. */
export function inkOn(color: string): string {
  const n = parseInt(hex(color, "#ffffff").slice(1), 16);
  const luma = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return luma > 150 ? "#0B0F0D" : "#FFFFFF";
}

function titleBody(g: Extract<Graphic, { kind: "title" }>): string {
  let marked = false;
  return g.lines.map((line) => {
    const words = line.trim().split(/\s+/).map((w) => {
      const on = !g.pill && !marked && g.highlight !== null && w === g.highlight;
      marked ||= on;
      return `<span class="w${on ? " on" : ""}">${on ? '<i class="bar"></i>' : ""}<b>${esc(w)}</b></span>`;
    }).join(" ");
    return `<div class="line">${g.pill ? '<i class="pill"></i>' : ""}${words}</div>`;
  }).join("");
}

const TITLE_FRAME = `
  var words = document.querySelectorAll(".w"), pills = document.querySelectorAll(".pill"), bar = document.querySelector(".bar");
  function frame(t) {
    var out = ease3in(prog(t, D - 0.3, 0.26));
    pills.forEach(function (p, i) {
      p.style.transform = "scaleX(" + ease4out(prog(t, i * 0.1, 0.34)) + ")";
      p.style.opacity = prog(t, i * 0.1, 0.05) * (1 - out);
    });
    words.forEach(function (w, i) {
      var at = (pills.length ? 0.12 : 0.03) + i * STEP, p = back(prog(t, at, 0.4)), b = w.querySelector("b");
      b.style.transform = "translateY(" + ((1 - p) * 0.45 - out * 0.25) + "em) rotate(" + (1 - p) * 4 + "deg)";
      b.style.opacity = prog(t, at, 0.15) * (1 - out);
    });
    if (bar) {
      var s = ease3out(prog(t, 0.13 + words.length * STEP, 0.3));
      bar.style.transform = "skewX(-6deg) scaleX(" + s + ")";
      bar.style.opacity = 1 - out;
      bar.parentNode.style.color = s > 0.5 ? INK : "";
      bar.parentNode.classList.toggle("flat", s > 0.5);
    }
  }`;

function counterBody(g: Extract<Graphic, { kind: "counter" }>): string {
  if (!parseCounterNumber(g.text)) throw new Error("Not a countable number");
  // One column per digit; each rolls past a full turn more than the one before.
  let turn = 0;
  const cells = [...g.text.trim()].map((c) => {
    if (c === " ") return `<span class="s">&nbsp;</span>`;
    if (!/\d/.test(c)) return `<span class="s">${esc(c)}</span>`;
    const stop = Math.min(3, turn++) * 10 + Number(c);
    const strip = Array.from({ length: stop + 1 }, (_, i) => `<em>${i % 10}</em>`).join("");
    return `<span class="d" data-stop="${stop}"><span class="strip">${strip}</span></span>`;
  }).join("");
  return `<div class="num">${cells}</div><div class="track"><div class="fill"></div></div>`;
}

// Timed for a 2.2 s clip; a shorter one runs the same moves faster (S).
const COUNTER_FRAME = `
  var S = Math.min(1, D / 2.2);
  var digits = document.querySelectorAll(".d"), num = document.querySelector(".num"), fill = document.querySelector(".fill"), track = document.querySelector(".track");
  function frame(t) {
    var out = ease3in(prog(t, D - 0.26, 0.22)), p = back(prog(t, 0, 0.3 * S));
    num.style.transform = "scale(" + (0.7 + 0.3 * p - 0.1 * out) + ")";
    num.style.opacity = prog(t, 0, 0.1) * (1 - out);
    digits.forEach(function (d, i) {
      var r = ease4out(prog(t, (0.06 + i * 0.05) * S, 0.95 * S));
      d.firstChild.style.transform = "translateY(" + -r * Number(d.dataset.stop) * 1.1 + "em)";
    });
    fill.style.transform = "scaleX(" + ease4out(prog(t, 0.08 * S, 1.05 * S)) + ")";
    track.style.opacity = prog(t, 0.04, 0.12) * (1 - out);
  }`;

export function graphicHtml(g: Graphic, fonts: GraphicFonts): string {
  const w = Math.round(g.width), h = Math.round(g.height);
  const D = Math.min(8, Math.max(0.8, g.durationSec));
  const color = hex(g.color, "#FFFFFF"), accent = hex(g.accent, "#FFD400"), pill = g.kind === "title" && g.pill ? hex(g.pill, "#FFFFFF") : null;
  const count = g.kind === "title" ? g.lines.join(" ").split(/\s+/).length : 0;
  // However long the title, its last word is in by 45% of the clip.
  const step = Math.min(0.07, (D * 0.45 - 0.4) / Math.max(1, count));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${g.kind}</title><style>
@font-face { font-family: "Graphic"; src: url(data:font/ttf;base64,${b64(fonts.main)}); }
${fonts.fallback ? `@font-face { font-family: "Fallback"; src: url(data:font/ttf;base64,${b64(fonts.fallback)}); }` : ""}
* { margin: 0; box-sizing: border-box; }
html, body { width: ${w}px; height: ${h}px; overflow: hidden; background: transparent; }
#root { position: relative; width: ${w}px; height: ${h}px; font-family: "Graphic"${fonts.fallback ? ', "Fallback"' : ""}; color: ${color}; }
#card { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
#fit { font-size: ${g.fontPx}px; text-align: center; white-space: nowrap; display: flex; flex-direction: column; align-items: center; }
.line { position: relative; line-height: 1.18; padding: 0 .28em; ${pill ? "margin: .05em 0;" : "text-shadow: 0 .035em 0 rgba(0,0,0,.55), 0 .06em .2em rgba(0,0,0,.6);"} }
.pill { position: absolute; inset: 0; background: ${pill ?? "none"}; border-radius: .22em; transform-origin: center; }
.w { position: relative; display: inline-block; }
.w b { position: relative; display: inline-block; font-weight: inherit; }
.w.on { margin: 0 .08em; }
.w.flat { text-shadow: none; }
.bar { position: absolute; inset: .06em -.12em; background: ${accent}; border-radius: .07em; transform-origin: left center; }
.num { display: flex; filter: drop-shadow(0 .032em 0 rgba(0,0,0,.55)) drop-shadow(0 .05em .1em rgba(0,0,0,.5)); }
.d { display: inline-block; height: 1.1em; overflow: hidden; }
.strip, .strip em { display: block; }
.strip em { height: 1.1em; line-height: 1.1em; font-style: normal; text-align: center; }
.s { line-height: 1.1em; white-space: pre; }
.track { width: 78%; height: .075em; margin-top: .07em; border-radius: .04em; background: rgba(0,0,0,.55); overflow: hidden; }
.fill { height: 100%; border-radius: .04em; background: ${accent}; transform-origin: left center; }
</style></head><body>
<div id="root" data-composition-id="graphic" data-width="${w}" data-height="${h}" data-start="0" data-duration="${D}">
<div id="card" class="clip" data-start="0" data-duration="${D}" data-track-index="0"><div id="fit">${g.kind === "title" ? titleBody(g) : counterBody(g)}</div></div>
</div>
<script>
(function () {
  var D = ${D}, STEP = ${step.toFixed(4)}, INK = "${inkOn(accent)}";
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
  // Shrink to fit once the fonts are in, then register: nothing renders before.
  Promise.all(['100px "Graphic"'${fonts.fallback ? `, '100px "Fallback"'` : ""}].map(function (f) { return document.fonts.load(f, "A\\u0905"); })).then(function () {
    var el = document.getElementById("fit"), size = ${g.fontPx};
    while (size > 24 && (el.offsetWidth > ${Math.round(w * 0.94)} || el.offsetHeight > ${h - 40})) { size -= 2; el.style.fontSize = size + "px"; }
    tl.seek(0);
    window.__timelines["graphic"] = tl;
  });
})();
</script></body></html>
`;
}
