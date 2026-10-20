// Draws the demo brand's teardown still frames as simple illustrations (no real footage, no real people).
// Run: node --experimental-strip-types scripts/build-demo-seed.ts --frames > /tmp/frames.json
//      node scripts/render-demo-frames.mjs /tmp/frames.json
// Output: public/demo/teardown/<teardown id>/<n>.jpg (360×640, served as static files for the demo only).
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const specs = JSON.parse(readFileSync(process.argv[2], "utf8"));
const OUT = path.resolve("public/demo/teardown");

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---- products -------------------------------------------------------------------------------------
function product(name, x, y, s = 1) {
  if (/cream/i.test(name)) {
    return `<g transform="translate(${x} ${y}) scale(${s})">
      <ellipse cx="0" cy="62" rx="62" ry="12" fill="#00000022"/>
      <rect x="-58" y="0" width="116" height="62" rx="14" fill="#fbf7f2" stroke="#e6d9cf" stroke-width="2"/>
      <rect x="-62" y="-26" width="124" height="34" rx="10" fill="#6b2a45"/>
      <text x="0" y="40" text-anchor="middle" font-family="Georgia, serif" font-size="17" fill="#6b2a45" letter-spacing="2">CLOUD</text>
    </g>`;
  }
  if (/lip/i.test(name)) {
    return `<g transform="translate(${x} ${y}) scale(${s}) rotate(-12)">
      <rect x="-18" y="-80" width="36" height="150" rx="10" fill="#f2b7c3"/>
      <rect x="-20" y="62" width="40" height="34" rx="6" fill="#6b2a45"/>
      <text x="0" y="0" text-anchor="middle" font-family="Georgia, serif" font-size="13" fill="#6b2a45" transform="rotate(-90)" letter-spacing="2">LIP MASK</text>
    </g>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="0" cy="96" rx="44" ry="9" fill="#00000022"/>
    <rect x="-9" y="-58" width="18" height="34" rx="6" fill="#2b1a20"/>
    <ellipse cx="0" cy="-60" rx="13" ry="9" fill="#3a2329"/>
    <rect x="-40" y="-26" width="80" height="122" rx="18" fill="#c98a4b" opacity=".92"/>
    <rect x="-40" y="-26" width="80" height="122" rx="18" fill="url(#glass)"/>
    <rect x="-30" y="10" width="60" height="58" rx="6" fill="#fbf4ea"/>
    <text x="0" y="34" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#6b2a45" letter-spacing="1.5">DEW</text>
    <text x="0" y="50" text-anchor="middle" font-family="Georgia, serif" font-size="12" fill="#6b2a45" letter-spacing="1.5">DROP</text>
  </g>`;
}

const skin = (id, a, b) => `<radialGradient id="${id}" cx="45%" cy="40%" r="75%"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
const face = (x, y, s = 1, mouth = "smile") => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-110 210 C-100 120 100 120 110 210 Z" fill="#7d5a6a"/>
  <ellipse cx="0" cy="0" rx="78" ry="98" fill="url(#skinA)"/>
  <path d="M-84 -20 C-90 -110 90 -120 86 -20 C70 -70 -60 -80 -84 -20Z" fill="#3b2a26"/>
  <path d="M-34 -6 q10 -8 20 0" stroke="#3b2a26" stroke-width="4" fill="none" stroke-linecap="round"/>
  <path d="M14 -6 q10 -8 20 0" stroke="#3b2a26" stroke-width="4" fill="none" stroke-linecap="round"/>
  ${mouth === "open" ? `<ellipse cx="0" cy="44" rx="14" ry="10" fill="#8a3d4b"/>` : `<path d="M-18 40 q18 14 36 0" stroke="#8a3d4b" stroke-width="5" fill="none" stroke-linecap="round"/>`}
  <ellipse cx="-44" cy="24" rx="16" ry="9" fill="#e8a09a" opacity=".45"/>
  <ellipse cx="44" cy="24" rx="16" ry="9" fill="#e8a09a" opacity=".45"/>
</g>`;
const hand = (x, y, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r})">
  <path d="M-30 80 C-34 30 -30 -10 -22 -40 C-18 -52 -6 -50 -6 -38 L-4 -6 L0 -56 C2 -70 16 -70 16 -56 L16 -6 L22 -46 C24 -58 38 -56 36 -44 L32 0 L40 -26 C44 -36 56 -32 54 -20 L44 40 C40 66 26 84 10 92 Z" fill="#e2b49a"/>
</g>`;

function scene(kind, prod) {
  switch (kind) {
    case "problem":
      return `<rect width="360" height="640" fill="url(#skinA)"/>
        ${Array.from({ length: 26 }, (_, i) => `<path d="M${30 + (i * 53) % 300} ${120 + (i * 97) % 420} l${10 + (i % 4) * 4} ${-4 + (i % 3) * 3}" stroke="#b57d69" stroke-width="2" opacity=".55" stroke-linecap="round"/>`).join("")}
        <ellipse cx="180" cy="330" rx="200" ry="260" fill="url(#vignette)"/>`;
    case "product":
      return `<rect width="360" height="640" fill="url(#bath)"/>${tiles()}${hand(176, 440, -8)}${product(prod, 180, 300, 1.25)}`;
    case "pump":
      return `<rect width="360" height="640" fill="url(#skinB)"/>
        <ellipse cx="150" cy="420" rx="70" ry="40" fill="#e2b49a"/><ellipse cx="225" cy="440" rx="62" ry="36" fill="#dba98e"/>
        <ellipse cx="185" cy="395" rx="20" ry="14" fill="#fff8e8" opacity=".9"/><ellipse cx="180" cy="390" rx="6" ry="4" fill="#fff"/>
        ${product(prod, 180, 250, 1.0)}`;
    case "apply":
      return `<rect width="360" height="640" fill="url(#bath)"/>${tiles()}${face(180, 300, 1.3)}${hand(90, 340, 20)}${hand(272, 340, -20)}`;
    case "touch":
      return `<rect width="360" height="640" fill="url(#skinA)"/>${hand(200, 380, -30)}
        <text x="110" y="260" font-size="40" fill="#fff" opacity=".9">✦</text><text x="250" y="210" font-size="26" fill="#fff" opacity=".9">✦</text>`;
    case "result":
      return `<rect width="180" height="640" fill="url(#skinDull)"/><rect x="180" width="180" height="640" fill="url(#skinA)"/>
        ${Array.from({ length: 12 }, (_, i) => `<path d="M${20 + (i * 37) % 140} ${160 + (i * 71) % 380} l12 -3" stroke="#a87765" stroke-width="2" opacity=".6"/>`).join("")}
        <ellipse cx="270" cy="300" rx="40" ry="18" fill="#fff" opacity=".35"/><ellipse cx="250" cy="420" rx="26" ry="10" fill="#fff" opacity=".3"/>
        <rect x="178" width="4" height="640" fill="#ffffffcc"/>
        <text x="90" y="520" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="20" fill="#fff">DAY 1</text>
        <text x="270" y="520" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="20" fill="#fff">DAY 14</text>`;
    case "texture":
      return `<rect width="360" height="640" fill="url(#marble)"/>
        <ellipse cx="180" cy="360" rx="120" ry="70" fill="#f7e2b8" opacity=".55"/>
        <ellipse cx="180" cy="350" rx="80" ry="44" fill="#fbecc8" opacity=".85"/><ellipse cx="150" cy="335" rx="26" ry="10" fill="#fff" opacity=".85"/>
        <path d="M180 120 C170 170 190 220 180 270" stroke="#f3d79e" stroke-width="12" stroke-linecap="round" opacity=".8"/>`;
    case "talking":
      return `<rect width="360" height="640" fill="url(#bed)"/><rect x="0" y="470" width="360" height="170" fill="#c9b6c0"/>${face(180, 310, 1.35, "open")}`;
    case "unbox":
      return `<rect width="360" height="640" fill="url(#bed)"/><rect x="0" y="380" width="360" height="260" fill="#e9dfe6"/>
        <rect x="60" y="300" width="240" height="160" rx="8" fill="#d8c3a5"/><path d="M60 300 l40 -70 h160 l40 70z" fill="#e7d3b5"/>
        <path d="M90 300 q40 -50 90 -10 q50 -40 90 10" fill="#f4eef6"/>
        ${product(prod, 130, 300, .6)}<rect x="210" y="220" width="40" height="110" rx="8" fill="#9fc3d8"/><rect x="255" y="250" width="34" height="90" rx="10" fill="#e6b0a4"/>
        ${hand(70, 520, 30)}${hand(300, 520, -30)}`;
    case "cta":
      return `<rect width="360" height="640" fill="url(#bath)"/>${tiles()}${product(prod, 180, 280, 1.3)}
        <g transform="translate(70 470)"><rect width="220" height="54" rx="27" fill="#fe2c55"/>
        <text x="110" y="35" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="20" fill="#fff">🛒  Shop now</text></g>`;
    case "explainer":
      return `<rect width="360" height="640" fill="url(#clinic)"/>${face(180, 420, 1.1)}
        <g transform="translate(24 200)"><rect width="150" height="56" rx="12" fill="#fff" opacity=".95"/><text x="75" y="35" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="16" fill="#6b2a45">Niacinamide</text></g>
        <g transform="translate(186 250)"><rect width="150" height="56" rx="12" fill="#fff" opacity=".95"/><text x="75" y="35" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="16" fill="#6b2a45">Hyaluronate</text></g>`;
    case "pov":
      return `<rect width="360" height="640" fill="url(#bath)"/>${tiles()}<rect x="40" y="90" width="280" height="420" rx="140" fill="#dfe7ea" stroke="#c9d3d6" stroke-width="8"/>${face(180, 320, 1.05)}`;
    default:
      return `<rect width="360" height="640" fill="url(#bath)"/>`;
  }
}
const tiles = () => Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="${i * 80}" x2="360" y2="${i * 80}" stroke="#ffffff55"/><line x1="${i * 60}" y1="0" x2="${i * 60}" y2="640" stroke="#ffffff40"/>`).join("");

const DEFS = `<defs>
  ${skin("skinA", "#f4cdb4", "#d9a084")}${skin("skinB", "#efc4a8", "#c98e72")}${skin("skinDull", "#d8b6a2", "#b08b77")}
  <linearGradient id="bath" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8eef0"/><stop offset="1" stop-color="#c9d4d8"/></linearGradient>
  <linearGradient id="bed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9d9cf"/><stop offset="1" stop-color="#cdb5a8"/></linearGradient>
  <linearGradient id="clinic" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1ece9"/><stop offset="1" stop-color="#d7cdd3"/></linearGradient>
  <linearGradient id="marble" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6f2ee"/><stop offset=".5" stop-color="#e8e1dc"/><stop offset="1" stop-color="#f3eeea"/></linearGradient>
  <linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient>
  <radialGradient id="vignette" cx="50%" cy="50%" r="50%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></radialGradient>
</defs>`;

function page(s) {
  const caption = s.text ? `<div class="cap">${esc(s.text)}</div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{margin:0;padding:0;box-sizing:border-box} body{width:360px;height:640px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;position:relative}
    svg{position:absolute;inset:0}
    .cap{position:absolute;top:118px;left:50%;transform:translateX(-50%);max-width:300px;background:#fff;color:#111;font-weight:700;font-size:21px;line-height:1.2;padding:8px 14px;border-radius:10px;text-align:center}
    .rail{position:absolute;right:12px;bottom:150px;display:flex;flex-direction:column;gap:18px;align-items:center}
    .rail span{display:block;width:40px;height:40px;border-radius:50%;background:#00000035}
    .user{position:absolute;left:14px;bottom:56px;color:#fff;font-weight:700;font-size:15px;text-shadow:0 1px 3px #0008}
    .tag{position:absolute;left:12px;top:12px;background:#00000055;color:#fff;font-size:10px;letter-spacing:.08em;padding:3px 7px;border-radius:4px;text-transform:uppercase}
  </style></head><body>
    <svg width="360" height="640" viewBox="0 0 360 640">${DEFS}${scene(s.scene, s.product)}</svg>
    ${caption}<div class="rail"><span></span><span></span><span></span></div>
    <div class="user">@${esc(s.creator ?? "creator")}</div><div class="tag">Sample illustration</div>
  </body></html>`;
}

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const tab = await browser.newPage({ viewport: { width: 360, height: 640 } });
for (const s of specs) {
  const dir = path.join(OUT, s.teardownId);
  mkdirSync(dir, { recursive: true });
  await tab.setContent(page(s));
  await tab.screenshot({ path: path.join(dir, `${s.n}.jpg`), type: "jpeg", quality: 72 });
}
await browser.close();
console.log(`Rendered ${specs.length} frames into ${OUT}`);
