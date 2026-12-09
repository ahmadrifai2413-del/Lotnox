import { writeFileSync } from 'node:fs';
import * as iso from './vendor/iso-kit.mjs';

// Illustrative 16 GB single-rank DDR5 UDIMM. Eight x8 packages form two
// 32-bit subchannels. The rear face, including its contacts, is out of view.
const frame = { width: 860, height: 425 };
const edge = { x: -216, y: -53, w: 432, d: 108 };
const chips = [-177, -134, -91, -48, 48, 91, 134, 177];
const notch = { left: 13, right: 25 };
const contactEdge = 54;
const boardOutline = [
  [-212, -52], [212, -52], [216, -48], [216, -28], [213, -26], [211, -23], [211, -17],
  [213, -14], [216, -12], [216, 46], [211, contactEdge], [notch.right, contactEdge],
  [notch.right, 47], [23, 44], [15, 44], [notch.left, 47], [notch.left, contactEdge],
  [-211, contactEdge], [-216, 46], [-216, -12], [-213, -14], [-211, -17], [-211, -23],
  [-213, -26], [-216, -28], [-216, -48],
];
const shellOutline = [
  [-209, -33], [-192, -45], [-137, -45], [-123, -52], [124, -52], [139, -45], [191, -45],
  [209, -33], [209, 22], [199, 31], [-199, 31], [-209, 22],
];
const projection = iso.fitProjection(iso.boxCorners(edge, -7, 115), frame.width, frame.height, {
  azimuth: 73, elevation: 41, pad: 52,
});
const project = (x, y, z) => iso.iso([x, y, z], projection);
const translation = (z) => +(project(0, 0, z)[1] - project(0, 0, 0)[1]).toFixed(2);
const topPath = (points, z) => iso.onTop(points, z, projection, true);
const line = (points, className, z = 0.06) => iso.lineSvg(iso.onTop(points, z, projection), { className });
const rectPlan = (x, y, w, d, r = 0.6) => ({ x, y, w, d, r });
const rectRing = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

function solid(ring, z, height, material, options = {}) {
  const paths = iso.extrude(ring, z, height, projection, options);
  return iso.solidSvg(paths, { className: `ram-${material}`, tone: 'lo' });
}

function slab(plan, z, height, material, bevel = 0) {
  const paths = iso.slabOf(plan, z, height, projection, 3, bevel);
  return iso.solidSvg(paths, { className: `ram-${material}`, tone: 'lo' });
}

function dot(x, y, radius, className, z = 0.12) {
  const [cx, cy] = project(x, y, z);
  return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${radius}" class="${className}" />`;
}

function part(key, art) {
  return `<g data-ram-part="${key}">${art}</g>`;
}

function highlight(ring, z) {
  return `<path class="ram-trace-highlight" d="${topPath(ring, z)}"/>`;
}

function landPads(x, y, count) {
  return Array.from({ length: count }, (_, i) => x + i * 2.1).flatMap((padX) => [
    topPath(rectRing(padX, y - 1.6, 0.7, 2.4), 0.11),
    topPath(rectRing(padX, y + 36, 0.7, 2.6), 0.11),
  ]).join('');
}

function contacts() {
  const groups = [[-207, 10, 76], [28, 208, 68]];
  const d = groups.flatMap(([from, to, count]) => Array.from({ length: count }, (_, i) => {
    const pitch = (to - from) / count;
    const x = from + i * pitch + .14;
    const y = i % 15 === 0 ? 42.4 : 39.3;
    return topPath(rectRing(x, y, pitch * .71, contactEdge - y - 0.4), 0.16);
  })).join('');
  const mark = [[-208, 38], [10, 38], [10, 53.5], [-208, 53.5]];
  const rightMark = [[28, 38], [209, 38], [209, 53.5], [28, 53.5]];
  return `<path class="ram-gold-fingers" d="${d}"/>${highlight(mark, 0.17)}${highlight(rightMark, 0.17)}`;
}

function boardArt() {
  const traces = chips.map((cx) => {
    const runs = Array.from({ length: 7 }, (_, i) => {
      const x = cx - 13 + i * 4.25;
      const endX = x + (cx < 0 ? -2 : 2);
      const from = [x, 15.2];
      const to = [endX, 33 + (i % 3) * 1.25];
      return line([from, [x, 23 + (i % 3) * 0.9], [endX, 26 + (i % 3) * 0.9], to], 'ram-copper-trace')
        + dot(...from, 0.62, 'ram-via') + dot(...to, 0.62, 'ram-via');
    }).join('');
    const stubs = Array.from({ length: 7 }, (_, i) => {
      const x = cx - 12 + i * 4;
      const from = [x, -24.1];
      const to = [x + (i - 3) * .45, -34 - (i % 3) * 1.2];
      return line([from, [x, -28], to], 'ram-copper-trace') + dot(...from, 0.6, 'ram-via') + dot(...to, 0.6, 'ram-via');
    }).join('');
    return runs + stubs + `<path class="ram-lands" d="${landPads(cx - 14, -21, 14)}"/>`;
  }).join('');

  const passives = chips.flatMap((x) => [-40, 24].flatMap((y) => [-8, 0, 8].map((offset, i) => ({
    plan: rectPlan(x + offset, y + (i % 2), 4, 2, 0.3), material: i === 1 ? 'ceramic' : 'passive',
  }))));
  const supply = [[-20, -27], [-13, -27], [14, -27], [21, -27], [-19, -9], [14, -9],
    [-18, 14], [-11, 14], [13, 23], [13, 28], [-21, 23], [-21, 28]];
  for (const [x, y] of supply) passives.push({ plan: rectPlan(x, y, 5, 3.4), material: 'ceramic' });
  const details = passives.sort(({ plan: a }, { plan: b }) =>
    iso.depthOf([a.x, a.y, 0], projection) - iso.depthOf([b.x, b.y, 0], projection))
    .map(({ plan, material }) => slab(plan, 0, .9, material)).join('');
  const testPads = [-201, -190, 190, 201].flatMap((x) => [-39, -32, 18, 25].map((y) => dot(x, y, 1.25, 'ram-test-pad'))).join('');
  const silk = `<path class="ram-silk" d="${[-199, 195].flatMap((x) => [-37, 15].map((y) => topPath(rectRing(x, y, 5, 5), .09))).join('')}"/>`;
  return solid(boardOutline, -4, 4, 'pcb', { convex: false, bevel: .55 }) + traces + silk + testPads + details + highlight(boardOutline, .18);
}

function packageArt(plan, height) {
  const rim = iso.lineSvg(iso.planOutline(iso.insetPlan(plan, 2.4), height + .04, projection, 3), { className: 'ram-package-rim' });
  const index = dot(plan.x + 4, plan.y + 4, .85, 'ram-index-mark', height + .07);
  const silhouette = highlight(iso.ringOf(plan, 3), height + .1);
  return slab(plan, 0, height, 'package', .6) + rim + index + silhouette;
}

function memory() {
  return chips.map((x) => packageArt(rectPlan(x - 16.7, -23, 33.4, 40, 2.2), 6.2)).join('');
}

function heatSpreader() {
  const centerBand = [[-203, -6], [-184, -15], [-71, -15], [-57, -20], [67, -20], [82, -15], [185, -15], [203, -6], [203, 16], [191, 25], [-191, 25], [-203, 16]];
  const cutouts = Array.from({ length: 10 }, (_, i) => {
    const x = -176 + i * 39;
    return solid([[x, -35], [x + 29, -35], [x + 23, -28], [x - 6, -28]], 5.4, .4, 'groove', { bevel: .12 });
  }).join('');
  const rails = [-1, 1].map((side) => {
    const padX = side === -1 ? -195 : 180;
    return slab(rectPlan(padX, 4, 15, 27, 2), 5, 2.2, 'steel', .5);
  }).join('');
  const engraving = iso.faceTextSvg(iso.topMatrix([0, 10], 7.02, projection), 'DDR5', { size: 18, tone: 'hi', anchor: 'middle' });
  return solid(shellOutline, 0, 5.4, 'steel', { convex: false, bevel: 1.1 })
    + cutouts + solid(centerBand, 5.4, 1.55, 'band', { convex: false, bevel: .6 }) + rails + engraving + highlight(centerBand, 7.06);
}

function liftedLayer(className, packed, apart, art) {
  return `<g class="ram-layer ${className}" style="--packed:${translation(packed)}px;--apart:${translation(apart)}px">${art}</g>`;
}

const defs = `<defs>
  <linearGradient id="ram-pcb" x2="1" y2="1"><stop stop-color="#3d543e"/><stop offset=".51" stop-color="#263c2d"/><stop offset="1" stop-color="#1c2e24"/></linearGradient>
  <linearGradient id="ram-gold" x2=".17" y2="1"><stop stop-color="#8f733c"/><stop offset=".35" stop-color="#c3a36a"/><stop offset=".73" stop-color="#e1c28a"/><stop offset="1" stop-color="#9f8145"/></linearGradient>
  <linearGradient id="ram-package" x2=".7" y2="1"><stop stop-color="#555951"/><stop offset=".52" stop-color="#333830"/><stop offset="1" stop-color="#212820"/></linearGradient>
  <linearGradient id="ram-metal" x2=".31" y2="1"><stop stop-color="#c5c9bc"/><stop offset=".28" stop-color="#f0f1e8"/><stop offset=".6" stop-color="#d2d8ca"/><stop offset="1" stop-color="#9fa99a"/></linearGradient>
  <linearGradient id="ram-band" x2=".18" y2="1"><stop stop-color="#4f5a4f"/><stop offset=".45" stop-color="#323d33"/><stop offset="1" stop-color="#28342c"/></linearGradient>
  <linearGradient id="ram-pad" x2=".25" y2="1"><stop stop-color="#b6c8c4"/><stop offset="1" stop-color="#7f9d97"/></linearGradient>
</defs>`;

const shadow = `<path class="ram-board-shadow" d="${iso.haloOf({ ...edge, r: 8 }, -9, 8, projection)}"/>`;
const board = part('pcb', boardArt()) + part('contacts', contacts());
const populatedBoard = board + part('dram', memory())
  + part('pmic', packageArt(rectPlan(-9, -23, 18, 19, 1.2), 4.6))
  + part('spd', packageArt(rectPlan(-8, 9, 16, 13, 1), 3.4));
const pads = [-1, 1].map((side) => slab(rectPlan(side === -1 ? -194 : 31, -24, 163, 41, 2), 0, 2.25, 'thermal', .45)).join('');
const art = defs + shadow + populatedBoard
  + liftedLayer('ram-thermal-layer', 6.2, 47, part('spreader', pads))
  + liftedLayer('ram-cover-layer', 8.45, 103, part('spreader', heatSpreader()));

writeFileSync(new URL('../assets/ram-art.json', import.meta.url), JSON.stringify({ ...frame, art }) + '\n');
