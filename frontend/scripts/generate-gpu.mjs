import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as iso from './vendor/iso-kit.mjs';

// Simplified H100 SXM assembly: board and its connectors, GPU/HBM package,
// then the contact plate and fin array. Dimensions are illustrative world units.
const width = 600;
const height = 438;
const board = { x: -124, y: -67, w: 248, d: 134, r: 5 };
const cooler = { x: -106, y: -53, w: 212, d: 106, r: 4 };
const frontProjection = iso.fitProjection(iso.boxCorners(board, -6, 192), width, height, {
  azimuth: 62, elevation: 36, pad: 35,
});
let projection = frontProjection;
const assembledCoolerHeight = 10.7;
const point = (x, y, z) => iso.iso([x, y, z], projection);
const lift = (offset) => point(0, 0, offset)[1] - point(0, 0, 0)[1];
const solid = (plan, z, depth, material, bevel = 0, tone = 'lo') =>
  iso.solidSvg(iso.slabOf(plan, z, depth, projection, 4, bevel), { className: `gpu-${material}`, tone });
const box = (x, y, w, d, z, depth, material, bevel = 0) =>
  solid({ x, y, w, d, r: bevel ? 1.8 : 0.4 }, z, depth, material, bevel);
const path = (points, options) => iso.lineSvg(iso.pathOf(points.map((p) => point(...p))), options);
const outline = (plan, z, className) => iso.lineSvg(iso.planOutline(plan, z, projection), { className });
const dot = (x, y, z, r, className) => {
  const [cx, cy] = point(x, y, z);
  return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" class="${className}"/>`;
};
const depthOrder = (parts) => parts.sort((a, b) => iso.depthOf(a.at, projection) - iso.depthOf(b.at, projection))
  .map(({ svg }) => svg).join('');
const screen = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

function boardContours(clipId) {
  const surface = .08;
  const inset = iso.planOutline(iso.insetPlan(board, 3), surface, projection);
  const round = (value, width) => Math.exp(-((value / width) ** 2));
  const lines = Array.from({ length: 46 }, (_, index) => {
    const offset = -177 + index * 7.8;
    const points = Array.from({ length: 49 }, (_, step) => {
      const y = -72 + step * 3;
      const base = offset + .46 * y;
      const bend = 16 * round(base, 68) * (round(y + 28, 21) - round(y - 32, 27))
        - 10 * round(base - 72, 48) * round(y + 11, 24)
        + 6 * round(base + 81, 43) * round(y - 18, 20);
      return [base + bend, y];
    });
    return iso.onTop(points, surface, projection);
  }).join('');
  return `<clipPath id="${clipId}"><path d="${inset}"/></clipPath>`
    + `<path class="gpu-contour" clip-path="url(#${clipId})" d="${lines}"/>`;
}

function chipContours(plan, z, count, spacing) {
  const rings = Array.from({ length: count }, (_, index) =>
    iso.planOutline(iso.insetPlan(plan, 1.85 + index * spacing), z, projection, 4)
  ).join('');
  return `<path class="gpu-chip-contour" d="${rings}"/>`;
}

function fastener(x, y, z, material) {
  const washer = iso.solidSvg(iso.cylinder(x, y, 3.1, z, 1.2, projection, 16), { className: `gpu-${material}`, tone: 'lo' });
  return washer + dot(x, y, z + 1.2, 1.25, 'gpu-fastener')
    + path([[x - 1.2, y, z + 1.3], [x + 1.2, y, z + 1.3]], { tone: 'mid' });
}

function boardArt(clipId = 'gpu-contour-plane') {
  const traces = [];
  const parts = [];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const y = -48 + i * 10.2;
      const x = sign * (56 + (i % 3) * 2.1);
      const end = sign * (101 + (i % 3) * 4.3);
      traces.push(path([[x, y * .68, 0.15], [sign * 72, y * .68, 0.15], [sign * 84, y, 0.15], [end, y, 0.15]], { className: 'gpu-trace' }));
      traces.push(dot(x, y * .68, .2, .75, 'gpu-via'));
      traces.push(dot(end, y, .2, .85, 'gpu-via'));
      parts.push({ at: [sign * 106, y, 1], svg: box(sign * 106 - 3.4, y - 2.3, 6.8, 4.6, 0, 1.1, 'capacitor') });
    }
    for (let i = 0; i < 7; i++) {
      const x = -36 + i * 12;
      parts.push({ at: [x, sign * 57, 2], svg: box(x - 4, sign * 57 - 2.4, 8, 4.8, 0, 1.8, 'steel') });
    }
  }
  for (const [x, y] of iso.corners(board, 10)) {
    parts.push({ at: [x, y, 1], svg: fastener(x, y, 0, 'steel') });
  }
  const contacts = Array.from({ length: 38 }, (_, i) => {
    const x = -55 + i * 2.9;
    return box(x, 66, 1.6, 5.1, -2.5, .45, 'gold');
  }).join('');
  return [
    solid(board, -5, 5, 'board', .6),
    boardContours(clipId),
    outline(iso.insetPlan(board, 3), .08, 'gpu-board-outline'),
    ...traces,
    box(-58, 51, 116, 15.3, 0, 1, 'housing'),
    box(-57, 64, 114, 8, -4.3, 1.8, 'housing'), contacts,
    box(-91, -18, 16, 36, 0, 3.1, 'housing', .5),
    box(75, -18, 16, 36, 0, 3.1, 'housing', .5),
    depthOrder(parts),
  ].join('');
}

function packageArt() {
  const substrate = { x: -60, y: -45, w: 120, d: 90, r: 3 };
  const die = { x: -21, y: -26, w: 42, d: 52, r: 2.6 };
  const memoryPositions = [[-48, -27], [-48, -8], [-48, 11], [29, -27], [29, -8]];
  const memory = memoryPositions.map(([x, y]) => {
    return box(x, y, 19, 16, 5, 4, 'memory', .35)
      + box(x + 2, y + 2, 15, 12, 9, .4, 'steel');
  }).join('');
  const landings = Array.from({ length: 22 }, (_, i) => dot(-52 + i * 4.9, 39, 4.2, .65, 'gpu-via')).join('');
  return solid(substrate, 0, 4, 'substrate', .55)
    + chipContours(substrate, 4.2, 5, 2.5)
    + box(-25, -30, 50, 60, 4, 1.2, 'ceramic', .4)
    + memory + outline({ x: 29, y: 11, w: 19, d: 16, r: 1 }, 4.1, 'gpu-board-outline') + landings
    + solid(die, 5.2, 5.5, 'die', .8)
    + chipContours(die, 10.8, 5, 2.35)
    + iso.faceTextSvg(iso.topMatrix([0, 2.5], 10.9, projection), 'H100', { size: 7, tone: 'hi', anchor: 'middle' });
}

function coolerArt() {
  const fins = Array.from({ length: 28 }, (_, i) => {
    const x = -89 + i * 6.5;
    return { at: [x, 0, 7], svg: box(x, -46, 3.25, 92, 7, 19 - (i < 2 || i > 25 ? 2 : 0), 'fin', .2) };
  });
  const bolts = iso.corners(cooler, 7).map(([x, y]) => fastener(x, y, 7, 'steel')).join('');
  const rails = [box(-103, -51, 206, 5, 8, 3, 'steel', .35), box(-103, 46, 206, 5, 8, 3, 'steel', .35)];
  const [farRail, nearRail] = iso.towardViewer(projection)[1] > 0 ? rails : rails.reverse();
  return box(-47, -34, 94, 68, 0, 2.4, 'die', .45)
    + solid(cooler, 2.4, 4.6, 'steel', .9)
    + box(-104, -50, 208, 100, 7, 2, 'housing', .4)
    + farRail + depthOrder(fins) + bolts + nearRail;
}

function layer(name, assembled, exploded, art) {
  return `<g class="gpu-layer gpu-layer--${name}" style="--assembled:${lift(assembled).toFixed(1)}px;--exploded:${lift(exploded).toFixed(1)}px">${art}</g>`;
}

function callout({ anchor, bend, end, label, align }) {
  return `<g class="gpu-callout"><path d="M${screen(anchor)}L${screen(bend)}H${end[0]}"/><circle cx="${anchor[0]}" cy="${anchor[1]}" r="3"/><text x="${end[0]}" y="${end[1]}" text-anchor="${align}">${label}</text></g>`;
}

const mountPoints = [[-98, -45], [98, -45], [98, 45], [-98, 45]];
const guides = mountPoints.map(([x, y]) =>
  path([[x, y, .12], [x, y, 171]], { className: 'gpu-guide', dashed: true })
).join('');
const guideAnchors = mountPoints.map(([x, y]) => dot(x, y, .12, 1.1, 'gpu-via')).join('');
const shadow = () => `<path class="gpu-shadow" d="${iso.haloOf(board, -11, 13, projection)}"/>`;
const callouts = [
  { anchor: point(90, -27, 193), bend: [464, 113], end: [574, 104], label: '01 / HEATSINK', align: 'end' },
  { anchor: point(-19, 16, 96), bend: [110, 224], end: [32, 215], label: '02 / GPU DIE', align: 'start' },
  { anchor: point(104, 48, 0), bend: [473, 368], end: [574, 359], label: '03 / SXM BOARD', align: 'end' },
].map(callout).join('');
const art = `<svg viewBox="0 0 ${width} ${height}" class="iso-svg gpu-art" role="img" aria-label="Illustrative H100 SXM module with a heatsink, GPU die, HBM memory, and circuit board">
<g class="gpu-assembly">${shadow()}<g class="gpu-guides">${guides}</g>${layer('board', 0, 0, boardArt())}<g class="gpu-guides">${guideAnchors}</g>${layer('package', 0, 85, packageArt())}${layer('cooler', assembledCoolerHeight, 171, coolerArt())}</g><g class="gpu-callouts">${callouts}</g></svg>`;

writeFileSync(new URL('../assets/gpu-art.json', import.meta.url), JSON.stringify(art) + '\n');

// Render the same assembled geometry from a full range of camera angles.
// The atlas is optional when regenerating the static drawing. It needs Chromium and ImageMagick.
if (process.argv.includes('--orbit')) {
  const { chromium } = await import('playwright-core');
  const orbit = { frames: 84, columns: 8, x: 92, y: 141, width: 416, height: 314, stageWidth: width };
  const atlasWidth = orbit.width * orbit.columns;
  const atlasHeight = orbit.height * Math.ceil(orbit.frames / orbit.columns);
  const frames = Array.from({ length: orbit.frames }, (_, index) => {
    const turn = index / orbit.frames;
    projection = {
      ...frontProjection,
      azimuth: frontProjection.azimuth + 360 * turn,
      elevation: frontProjection.elevation + 5 * Math.sin(Math.PI * turn) ** 2,
    };
    return `<svg class="iso-svg gpu-art" viewBox="${orbit.x} ${orbit.y} ${orbit.width} ${orbit.height}">${shadow()}${boardArt(`gpu-orbit-${index}`)}${packageArt()}${layer('cooler', assembledCoolerHeight, 0, coolerArt())}</svg>`;
  }).join('');
  const anatomy = readFileSync(new URL('../assets/anatomy.css', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8').replace(/^@import[^\n]+\n/, '');
  const temp = mkdtempSync(join(tmpdir(), 'gpu-orbit-'));
  try {
    const capture = join(temp, 'atlas.png');
    const page = `<!doctype html><meta charset="utf-8"><style>${anatomy}\n${styles}
      html, body { margin: 0; background: transparent; }
      .atlas { display: grid; grid-template-columns: repeat(${orbit.columns}, ${orbit.width}px); }
      .atlas .gpu-art { width: ${orbit.width}px; height: ${orbit.height}px; overflow: hidden; }
      .atlas .gpu-layer--cooler { transform: translateY(var(--assembled)); transition: none; }
      </style><div class="atlas iso" data-theme="light">${frames}</div>`;
    const sandbox = process.argv.includes('--no-sandbox') ? ['--no-sandbox'] : [];
    const browser = await chromium.launch({
      executablePath: process.env.GPU_ORBIT_CHROMIUM || '/usr/bin/chromium',
      args: sandbox,
    });
    try {
      const tab = await browser.newPage({ viewport: { width: atlasWidth, height: atlasHeight } });
      await tab.setContent(page);
      await tab.screenshot({ path: capture, omitBackground: true });
    } finally {
      await browser.close();
    }
    const atlas = fileURLToPath(new URL('../public/gpu-orbit.webp', import.meta.url));
    execFileSync('convert', [capture, '-quality', '83', '-define', 'webp:alpha-quality=96', atlas]);
    writeFileSync(new URL('../assets/gpu-orbit.json', import.meta.url), JSON.stringify(orbit) + '\n');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
