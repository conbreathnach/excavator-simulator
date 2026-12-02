// Map definitions: terrain, strata, hazards, scenery and props for each biome.
import * as THREE from 'three';
import { MAT, MATS } from './terrain-data.js';
import { setupWorkPad } from './mapgen.js';
import { clamp, lerp, smoothstep, hash01, Rand } from './util.js';
import { Builder } from './gfx.js';

const DEFAULT_PAL = MATS.map((m) => m.color);
const pal = (over) => { const p = DEFAULT_PAL.slice(); for (const k of Object.keys(over)) p[+k] = over[k]; return p; };

/** N-S haul road through the pad at x=8.5 (the truck route). */
function haulRoad(ctx, o = {}) {
  const half = ctx.half;
  const pts = [];
  const xo = (z) => 8.5 + Math.sin(z * 0.018) * 22 * smoothstep(50, 95, Math.abs(z));
  for (let z = half + 2; z >= -half - 2; z -= 16) pts.push([xo(z), z]);
  ctx.road(pts, { width: o.width ?? 6.5, blend: o.blend ?? 5, surf: o.surf ?? MAT.GRAVEL, skin: o.skin ?? 0.5, sub: o.sub, pave: o.pave, keep: 4 });
  const bay = { x: 8.5, z: -3, yaw: Math.PI };   // truck faces -z; the bay marks the centre of its load bed
  ctx.truck.in = pts.filter((p) => p[1] > bay.z + 6).map((p) => ({ x: p[0], z: p[1] })).concat([{ x: bay.x, z: bay.z }]);
  ctx.truck.out = pts.filter((p) => p[1] < bay.z - 14).map((p) => ({ x: p[0], z: p[1] }));
  ctx.truck.bay = bay;
}

function padBlend(ctx, x, z) { return 1 - smoothstep(ctx.pad.r0, ctx.pad.r1, Math.hypot(x - ctx.pad.x, z - ctx.pad.z)); }

function scatterTrees(ctx, sc, count, kinds, densFn, tint) {
  count = Math.round(count * (ctx.world.q.sceneryDensity ?? 1));
  const pts = ctx.scatter(count, (x, z, h, sl) => (sl > 0.5 ? false : densFn(x, z, h)), 60);
  for (const [x, z] of pts) {
    const kind = kinds[(ctx.rng.next() * kinds.length) | 0];
    sc.tree(kind, x, z, 0.8 + ctx.rng.next() * 0.6);
  }
}

function boulders(ctx, props, count, rmin, rmax, o = {}) {
  count = Math.round(count * (0.55 + 0.45 * (ctx.world.q.sceneryDensity ?? 1)));
  const pts = ctx.scatter(count, (x, z, h, sl) => (o.fn ? o.fn(x, z, h, sl) : true), 40);
  for (const [x, z] of pts) {
    const r = rmin + Math.pow(ctx.rng.next(), o.pow ?? 2.2) * (rmax - rmin);
    const embed = ctx.rng.next() < (o.embed ?? 0.35);
    props.rock(x, z, r, embed ? { fixed: true, embed: 0.4 + ctx.rng.next() * 0.2 } : { sleep: true, drop: 0.05 });
  }
}

function padProps(ctx, sc, props, o = {}) {
  const hf = ctx.hf, rng = ctx.rng;
  // portable cabin, container, materials
  if (o.cabin !== false) sc.cabin(-30, -22, 0.3);
  if (o.container !== false) { sc.container(32, -26, 0.15, 0x2f6fa3); sc.container(32.4, -23.2, 0.12, 0xb23a2e); }
  sc.stack(-28, 8, 0.2, 'brick'); sc.stack(-30.5, 9.4, 0.1, 'block');
  // pipes, crates, barrels, cones, barriers
  for (let i = 0; i < 4; i++) props.prop('pipeC', -10 + i * 0.1, 22 + (i % 2) * 0.1, { yaw: 0, drop: 0.7 + Math.floor(i / 2) * 1.2, sleep: false });
  for (let i = 0; i < 6; i++) props.prop('pipeS', 14 + rng.range(-1, 1), 20 + i * 0.5, { yaw: 1.5708 + rng.range(-0.05, 0.05), drop: 0.3 + i * 0.35 });
  for (let i = 0; i < 6; i++) props.prop('crate', 24 + rng.range(-1.5, 1.5), 14 + rng.range(-1.5, 1.5), { drop: 0.5 + i * 0.1 });
  for (let i = 0; i < 8; i++) props.prop('barrel', 34 + rng.range(-2, 2), -10 + rng.range(-2, 2), { drop: 0.6 });
  const dz = ctx.digZone;
  for (let k = 0; k < 10; k++) {
    const t = k / 10; const x = lerp(dz.x0 - 3, dz.x1 + 3, t), z = dz.z1 + 3.2;
    props.prop('cone', x, z, { drop: 0.4 });
  }
  // palletised materials: a job for the pallet forks
  props.prop('palletBricks', -20, 17, { yaw: 0.04, drop: 0.1 });
  props.prop('palletBricks', -20, 20.4, { yaw: -0.03, drop: 0.1 });
  props.prop('palletBags', -23.6, 18.4, { yaw: 1.5708, drop: 0.1 });
  sc.barrierLine(-10, 13, 4, 13);
  sc.lamp(-14, 8, { h: 7 }); sc.lamp(20, 6, { h: 7, yaw: 3.14 });
  sc.sign(-7, 11, 'DANGER');
}

// ============================================================ MAPS
export const MAPS = [
  // ---------------------------------------------------------------- countryside
  {
    id: 'countryside', name: 'Countryside', icon: '🌾', accent: '#7cc04a',
    blurb: 'Rolling farmland with a pond, barns and hay bales. Soft soil, easy digging, perfect to learn on.',
    palette: pal({ [MAT.GRASS]: 0x5f8f3b, [MAT.TOPSOIL]: 0x4a3626, [MAT.DIRT]: 0x7d5c3b, [MAT.CLAY]: 0xa06f48, [MAT.GRAVEL]: 0x908b84 }),
    grassAlt: 0xa8a04a, stones: [0x8a857c, 0x6f6a63, 0x9a9187, 0x7b6d5d], rocks: [0x7a766f, 0x8a857c, 0x6b6660, 0x9a8f80],
    decor: { grassDensity: 3.6, pebbleScale: 1.0, grass: [0x5e8f3a, 0x77a143, 0x4f7f33, 0x8aa84a] },
    weather: 'clear', time: 10.5, gravity: 9.81, treeTint: [1, 1, 1],
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      const c0 = n.fbm(0, 0, 5) * 9 + n.fbm(9, 0, 3) * 1.4;
      ctx.heights((x, z) => {
        let h = n.fbm(x * 0.0052, z * 0.0052, 5) * 9 + n.fbm(x * 0.022 + 9, z * 0.022, 3) * 1.3 - c0;
        const w = padBlend(ctx, x, z);
        return lerp(h, 0, w);
      });
      ctx.rim(60, 8, 22, 0.6);
      ctx.pad.y = 0;
      // pond
      const pond = { x: -70, z: 56, r: 17 };
      ctx.flattenCircle(pond.x, pond.z, 6, pond.r, -5.5);
      hf.waterLevel = -3.0;
      ctx.markCircle(pond.x, pond.z, pond.r + 8);
      haulRoad(ctx, { surf: MAT.GRAVEL });
      ctx.strata({ surf: MAT.GRASS, skin: 0.06, top: 0.4, subs: [[MAT.CLAY, 0.5], [MAT.DIRT, 0.3], [MAT.GRAVEL, 0.2]], rock: [4.5, 10], outcrop: 0.62 });
      ctx.paintCircle(0, 0, 40, MAT.DIRT, 0.5, 0.35);
      ctx.paintCircle(pond.x, pond.z, pond.r + 3, MAT.MUD, 0.5, 0.4);
      // farm
      const fx = -90, fz = -70;
      ctx.flattenCircle(fx, fz, 22, 34, hf.heightAt(fx, fz));
      ctx.markCircle(fx, fz, 38);
      setupWorkPad(ctx);
      ctx.finish();
      sc.barn(fx + 8, fz - 8, { yaw: 0.2 }); sc.silo(fx + 24, fz - 12); sc.silo(fx + 24, fz - 4, { r: 2.1, h: 12 });
      sc.house(fx - 14, fz + 8, { yaw: -0.3, color: 0xefe5d0, roof: 0x8f3a2a });
      sc.fence(fx - 30, fz - 28, fx + 38, fz - 28, 'wood'); sc.fence(fx + 38, fz - 28, fx + 38, fz + 22, 'wood'); sc.fence(fx - 30, fz + 22, fx + 38, fz + 22, 'wood');
      for (let i = 0; i < 8; i++) props.prop('bale', fx + 12 + (i % 4) * 2.2, fz + 10 + Math.floor(i / 4) * 2.4, { drop: 0.7, rx: 0 });
      // fields fences along the road
      sc.fence(-60, 10, -60, -40, 'wire'); sc.fence(-60, -40, -30, -60, 'wire'); sc.fence(60, 20, 60, -50, 'wire');
      // trees / bushes
      const clump = (x, z) => smoothstep(0.05, 0.45, n.fbm(x * 0.017 + 5, z * 0.017 - 3, 3) + 0.15);
      scatterTrees(ctx, sc, 300, ['oak', 'oak', 'birch', 'pine'], (x, z, h) => (h > -2.5 ? clump(x, z) : 0));
      scatterTrees(ctx, sc, 160, ['bush', 'shrub'], (x, z) => 0.8);
      for (let i = 0; i < 7; i++) { const a = i * 0.8; sc.tree('birch', pond.x + Math.cos(a) * 22, pond.z + Math.sin(a) * 22, 1.0); }
      boulders(ctx, props, 55, 0.35, 1.5, { fn: (x, z, h, sl) => (sl < 0.5 ? 0.7 : false), embed: 0.45 });
      boulders(ctx, props, 90, 0.1, 0.22, { pow: 1 });
      sc.windTurbine(105, -92); sc.windTurbine(92, -118, { h: 52 }); sc.windTurbine(-104, 100, { h: 58 });
      padProps(ctx, sc, props);
    },
  },

  // ----------------------------------------------------------------------- city
  {
    id: 'city', name: 'City Site', icon: '🏙️', accent: '#7fa8ff',
    blurb: 'A downtown construction lot surrounded by towers. Asphalt streets, a tower crane, old foundations to break and buried utilities - dig carefully!',
    palette: pal({ [MAT.GRASS]: 0x6f8a4a, [MAT.TOPSOIL]: 0x4b3a2c, [MAT.DIRT]: 0x7b6046, [MAT.CLAY]: 0x9b7a55, [MAT.ASPHALT]: 0x35373a, [MAT.CONCRETE]: 0xa3a39e }),
    grassAlt: 0x9a9a52, stones: [0x8f8d88, 0x77746e, 0xa09a90], rocks: [0x8a8884, 0x77756f, 0x9a968e],
    decor: { grassDensity: 0.8, pebbleScale: 1.2, grass: [0x6f8f45, 0x83a24f] },
    weather: 'clear', time: 14, gravity: 9.81, treeTint: [0.9, 1, 0.9],
    sky: { horizon: 0xbcc3c9, fog: 0xbcc3c9, mix: 0.4 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      ctx.heights((x, z) => n.fbm(x * 0.01, z * 0.01, 3) * 0.7 * (1 - padBlend(ctx, x, z)));
      ctx.rim(40, 6, 5, 0.3);
      ctx.pad.y = 0; ctx.pad.r0 = 46; ctx.pad.r1 = 60;
      hf.waterLevel = -7.5;
      ctx.flattenRect(0, 0, 66, 66, 0, 24, 0);
      // roads: ring streets (asphalt) + haul avenue
      haulRoad(ctx, { surf: MAT.GRAVEL, skin: 0.5 });
      ctx.strata({ surf: MAT.DIRT, skin: 0.1, top: 0.5, subs: [[MAT.CLAY, 0.55], [MAT.DIRT, 0.25], [MAT.GRAVEL, 0.2]], rock: [6, 10] });
      ctx.paintRect(0, 0, 80, 80, 0, MAT.DIRT, 0.6);
      const street = (cx, cz, hw, hd) => { ctx.pave(cx, cz, hw, hd, 0, MAT.ASPHALT, 0.28); ctx.markRect(cx, cz, hw, hd, 0, 1); };
      street(0, 70, 128, 7); street(0, -70, 128, 7); street(70, 0, 7, 128); street(-70, 0, 7, 128);
      street(0, 100, 128, 5); street(0, -100, 128, 5);
      // sidewalks (concrete) next to the ring
      const walk = (cx, cz, hw, hd) => { ctx.pave(cx, cz, hw, hd, 0, MAT.CONCRETE, 0.16); ctx.markRect(cx, cz, hw, hd, 0, 1); };
      walk(0, 61.5, 128, 2); walk(0, -61.5, 128, 2); walk(61.5, 0, 2, 128); walk(-61.5, 0, 2, 128);
      // old foundations inside the lot (to break up)
      ctx.pave(24, 10, 9, 6, 0.0, MAT.CONCRETE, 0.4); ctx.pave(-28, -26, 7, 7, 0.0, MAT.CONCRETE, 0.35); ctx.pave(-8, 30, 5, 4, 0, MAT.ASPHALT, 0.2);
      ctx.paintRect(24, 10, 9, 6, 0, MAT.CONCRETE, 0.4); ctx.paintRect(-28, -26, 7, 7, 0, MAT.CONCRETE, 0.35);
      ctx.markRect(24, 10, 10, 7); ctx.markRect(-28, -26, 8, 8);
      setupWorkPad(ctx);
      ctx.finish();
      // buildings around the ring
      const rr = new Rand(ctx.seed + 5);
      const blocks = [];
      for (let side = 0; side < 4; side++) {
        for (let k = 0; k < 6; k++) {
          const t = -112 + k * 36 + rr.range(-4, 4);
          const off = 84 + rr.range(0, 6);
          const w = rr.range(20, 30), d = rr.range(18, 28), h = rr.range(16, 70);
          let x = 0, z = 0;
          if (side === 0) { x = t; z = off + d / 2; } else if (side === 1) { x = t; z = -(off + d / 2); } else if (side === 2) { x = off + d / 2; z = t; } else { x = -(off + d / 2); z = t; }
          if (Math.abs(x) > 118 || Math.abs(z) > 118) continue;
          const style = rr.next() < 0.5 ? 'office' : 'apt';
          const col = style === 'office' ? rr.pick([0x8d9ba8, 0x9aa4ad, 0x7d8a94, 0xb3b8bd]) : rr.pick([0xc9b9a3, 0xb8a58e, 0xa9533f, 0xd6cfc1, 0x9c8f82]);
          ctx.flattenRect(x, z, w / 2 + 4, d / 2 + 4, 0, 5, 0);
          sc.building(x, z, { w, d, h, style, color: col });
        }
      }
      // lot fence with gaps for the haul road, barriers, cabins, crane
      const f = 46;
      sc.fence(-f, -f, -f, f, 'hoard'); sc.fence(f, -f, f, f, 'hoard');
      sc.fence(-f, -f, 2, -f, 'hoard'); sc.fence(15, -f, f, -f, 'hoard'); sc.fence(-f, f, 2, f, 'hoard'); sc.fence(15, f, f, f, 'hoard');
      sc.crane(36, -34, { h: 46 });
      sc.cabin(-38, 36, 0, 0xe2e4e6); sc.cabin(-30, 36, 0, 0xe2e4e6); sc.cabin(-38, 30, 1.57, 0xd8dde0);
      sc.container(36, 34, 0, 0xc2412f); sc.container(36, 31.4, 0.02, 0x2d5f8a); sc.container(36, 34, 0, 0xd0a21a, 1, { y0: hf.heightAt(36, 34) });
      sc.container(-40, -36, 0.1, 0x3d7a4a);
      for (let i = 0; i < 6; i++) sc.lamp(-60 + i * 24, 58, { h: 9, yaw: 0 }), sc.lamp(-60 + i * 24, -58, { h: 9, yaw: 3.14 });
      for (let i = 0; i < 4; i++) sc.sign(-40 + i * 24, 47, i % 2 ? 'HARD HAT AREA' : 'DANGER');
      sc.stack(40, 8, 0.1, 'block'); sc.stack(-40, 10, 0, 'bag'); sc.stack(-42, -8, 0, 'brick');
      // buried utilities (static colliders below ground; visible when exposed)
      const util = new Builder();
      const pipeRun = (x0, z0, x1, z1, y, r, color) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const a = new THREE.Vector3(x0, y, z0), b = new THREE.Vector3(x1, y, z1);
        util.rod(a, b, r, color, 10);
        world.physics.addStaticBox((x0 + x1) / 2, y, (z0 + z1) / 2, len / 2, r, r, Math.atan2(-(z1 - z0), x1 - x0), 'utility');
      };
      pipeRun(-14, -40, -14, 40, hf.heightAt(-14, 0) - 1.7, 0.22, 0x2b74c9);      // water main
      pipeRun(-40, -12, 40, -12, hf.heightAt(0, -12) - 1.35, 0.14, 0xe6c200);     // gas line
      pipeRun(12, -40, 12, 20, hf.heightAt(12, 0) - 1.05, 0.1, 0xe3631b);         // cable duct
      const ug = util.build();
      world.group.add(ug);
      world.utilityMarkers = [[-14, 0, 'water'], [0, -12, 'gas'], [12, -10, 'cable']];
      // props
      padProps(ctx, sc, props, { cabin: false, container: false });
      for (let i = 0; i < 10; i++) props.prop('block', -44 + (i % 5) * 1.4, -4 + Math.floor(i / 5) * 0.7, { yaw: 0, drop: 0.4 + Math.floor(i / 5) * 0.6 });
      for (let i = 0; i < 12; i++) props.prop('cone', rr.range(-40, 40), rr.range(-40, 40), { drop: 0.3 });
      boulders(ctx, props, 14, 0.3, 0.8, { embed: 0.2 });
    },
  },

  // --------------------------------------------------------------------- quarry
  {
    id: 'quarry', name: 'Granite Quarry', icon: '⛰️', accent: '#d9b98a',
    blurb: 'A terraced open pit full of boulders and shallow bedrock. Bring the rock breaker - the heavy machines love it here.',
    palette: pal({ [MAT.GRASS]: 0x77804a, [MAT.TOPSOIL]: 0x5a4a38, [MAT.DIRT]: 0x8c7254, [MAT.CLAY]: 0xa08460, [MAT.GRAVEL]: 0x9a948a, [MAT.ROCK]: 0x85807a, [MAT.SAND]: 0xc9b58a }),
    grassAlt: 0x8a8648, stones: [0x9c978e, 0x827d75, 0xb0a99b, 0x6e6a62], rocks: [0x8d8880, 0x77726a, 0xa39c90, 0x6b665e],
    decor: { grassDensity: 0.4, pebbleScale: 1.8, grass: [0x7a8a48, 0x8a8f4e] },
    weather: 'clear', time: 11.5, gravity: 9.81, treeTint: [0.9, 0.95, 0.8],
    sky: { horizon: 0xd8cdb8, fog: 0xd2c6b0, mix: 0.45 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      const bench = (r) => 4 * (smoothstep(46, 58, r) + smoothstep(68, 80, r) + smoothstep(90, 104, r));
      ctx.heights((x, z) => {
        const r = Math.hypot(x, z);
        const wob = n.fbm(x * 0.02, z * 0.02, 3) * 6;
        const rw = r + wob;
        let h = -12 + bench(rw) + n.fbm(x * 0.05, z * 0.05, 3) * 0.7 + smoothstep(100, 150, r) * 14 * (0.6 + 0.4 * n.fbm(x * 0.01, z * 0.01, 3));
        return lerp(h, -12, padBlend(ctx, x, z));
      });
      ctx.rim(40, 4, 16, 0.5);
      ctx.pad.y = -12; ctx.pad.r0 = 38; ctx.pad.r1 = 52;
      hf.waterLevel = -1e4;
      haulRoad(ctx, { surf: MAT.DIRT, skin: 0.6, width: 8 });
      ctx.strata({ surf: MAT.GRAVEL, skin: 0.45, top: 0.9, subs: [[MAT.GRAVEL, 0.5], [MAT.DIRT, 0.3], [MAT.CLAY, 0.2]], rock: [0.8, 3.2], outcrop: 0.3 });
      // steep slopes show bedrock
      const W = hf.W;
      for (let j = 1; j < hf.N; j++) for (let i = 1; i < hf.N; i++) {
        const idx = j * W + i;
        const dx = (hf.h[idx + 1] - hf.h[idx - 1]) * hf.invCell * 0.5, dz = (hf.h[idx + W] - hf.h[idx - W]) * hf.invCell * 0.5;
        if (dx * dx + dz * dz > 0.5) hf.rk[idx] = hf.h[idx] + 1;
      }
      ctx.paintCircle(0, 0, 42, MAT.GRAVEL, 0.7, 0.3);
      const cpLevel = hf.heightAt(-60, -50);
      ctx.flattenRect(-60, -50, 17, 15, 0, 9, cpLevel);
      ctx.flattenRect(-50, -26, 8, 8, 0, 5, hf.heightAt(-50, -26));
      ctx.markRect(-60, -50, 19, 17);
      setupWorkPad(ctx, { heapA: MAT.GRAVEL, heapB: MAT.SAND });
      ctx.finish();
      // stockpile of blasted rock with boulders
      ctx.hf; for (let i = 0; i < 30; i++) { const a = ctx.rng.next() * 6.28, rr = ctx.rng.range(0, 8); props.rock(-17 + Math.cos(a) * rr, -6 + Math.sin(a) * rr, ctx.rng.range(0.3, 1.0), { drop: 3 + ctx.rng.next() * 3 }); }
      boulders(ctx, props, 90, 0.5, 2.0, { embed: 0.3, fn: (x, z, h, sl) => (Math.hypot(x, z) < 130 ? 0.8 : 0.1) });
      boulders(ctx, props, 140, 0.1, 0.25, { pow: 1 });
      // crusher plant
      const cp = world.scenery.b(-60, -50);
      const gy = hf.heightAt(-60, -50);
      cp.box(10, 7, 8, 0x4b5a63, -60, gy + 3.5, -50); cp.box(8, 1.5, 6, 0xf2b705, -60, gy + 7.7, -50);
      cp.box(22, 0.9, 1.6, 0x2f3438, -42, gy + 6, -50, 0, 0, 0.35);
      cp.box(1.2, 8, 1.2, 0x666b70, -70, gy + 4, -44); cp.box(1.2, 8, 1.2, 0x666b70, -70, gy + 4, -56);
      world.physics.addStaticBox(-60, gy + 3.5, -50, 5, 3.5, 4, 0);
      sc.silo(-78, -64, { r: 3, h: 16 }); sc.container(-44, -34, 0.3, 0xd0a21a); sc.cabin(-50, -26, 0.2);
      sc.fence(-90, -10, -90, 40, 'wire');
      for (let i = 0; i < 6; i++) sc.lamp(-30 + i * 12, -42, { h: 8 });
      padProps(ctx, sc, props, { cabin: false });
      // dead trees / scrub
      scatterTrees(ctx, sc, 40, ['dead', 'shrub', 'bush'], (x, z) => (Math.hypot(x, z) > 100 ? 0.5 : 0.04));
    },
  },

  // --------------------------------------------------------------------- desert
  {
    id: 'desert', name: 'Desert Dunes', icon: '🏜️', accent: '#e8b765',
    blurb: 'Deep sand over sandstone. Dunes slump and collapse realistically; the sandstone needs the breaker or ripper.',
    palette: pal({ [MAT.GRASS]: 0xb7a05c, [MAT.SAND]: 0xe2c58e, [MAT.TOPSOIL]: 0xc9a974, [MAT.DIRT]: 0xb89363, [MAT.CLAY]: 0xb8794a, [MAT.GRAVEL]: 0xa8957c, [MAT.SANDSTONE]: 0xc48a58, [MAT.ROCK]: 0xb07a50 }),
    grassAlt: 0xc9b06a, stones: [0xb7926a, 0x9a7a55, 0xc9a77c, 0x8a6a4a], rocks: [0xb98657, 0xa4724a, 0xc89868, 0x92623f],
    decor: { grassDensity: 0, pebbleScale: 0.7, grass: [0xb7a05c] },
    weather: 'clear', time: 13, gravity: 9.81, treeTint: [1, 0.95, 0.8],
    sky: { zenith: 0x4a8fd8, horizon: 0xf0d9b0, fog: 0xe6cfa6, mix: 0.6 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      hf.rockMat = MAT.SANDSTONE;
      const base = (x, z) => {
        const warp = n.noise2(x * 0.004, z * 0.004) * 40;
        const d = n.ridged(x * 0.0045 + warp * 0.002, z * 0.012 + 3, 4);
        return d * 11 + n.fbm(x * 0.03, z * 0.03, 3) * 0.8;
      };
      const c0 = base(0, 0);
      ctx.heights((x, z) => lerp(base(x, z) - c0, 0, padBlend(ctx, x, z)));
      // mesas at the edges
      const W = hf.W;
      ctx.rim(70, 10, 26, 0.5);
      for (let j = 0; j <= hf.N; j++) for (let i = 0; i <= hf.N; i++) {
        const idx = j * W + i;
        if (hf.h[idx] > 14) hf.h[idx] = 14 + (hf.h[idx] - 14) * 0.15; // flat-topped mesas
      }
      ctx.pad.y = 0; hf.waterLevel = -1e4;
      haulRoad(ctx, { surf: MAT.GRAVEL, skin: 0.4 });
      ctx.strata({ surf: MAT.SAND, skin: 3.0, top: 3.0, subs: [[MAT.SAND, 0.7], [MAT.CLAY, 0.3]], rock: [2.8, 6.5], outcrop: 0.5 });
      // steep mesa walls expose sandstone
      for (let j = 1; j < hf.N; j++) for (let i = 1; i < hf.N; i++) {
        const idx = j * W + i;
        const dx = (hf.h[idx + 1] - hf.h[idx - 1]) * hf.invCell * 0.5, dz = (hf.h[idx + W] - hf.h[idx - W]) * hf.invCell * 0.5;
        if (dx * dx + dz * dz > 0.7) hf.rk[idx] = hf.h[idx] + 1;
      }
      ctx.paintCircle(0, 0, 36, MAT.SAND, 3, 0.3);
      setupWorkPad(ctx, { heapA: MAT.SAND, heapB: MAT.GRAVEL, heapC: MAT.SAND });
      ctx.finish();
      scatterTrees(ctx, sc, 55, ['cactus'], (x, z, h) => 0.7);
      scatterTrees(ctx, sc, 28, ['dead'], (x, z, h) => 0.6);
      scatterTrees(ctx, sc, 180, ['shrub', 'bush'], (x, z, h) => 0.7);
      boulders(ctx, props, 50, 0.3, 1.4, { embed: 0.4 });
      boulders(ctx, props, 110, 0.1, 0.22, { pow: 1 });
      // camp
      sc.cabin(-30, -22, 0.1, 0xe8dcc0); sc.cabin(-30, -14, 0.1, 0xe8dcc0); sc.container(34, -20, 0.2, 0xb8884a);
      // fuel tanks
      const fb = sc.b(40, 20); const fy = hf.heightAt(40, 20);
      fb.cyl(1.6, 1.6, 5, 0xd0d4d8, 14, 40, fy + 1.8, 20, 'x'); fb.cyl(1.6, 1.6, 5, 0xd0d4d8, 14, 40, fy + 1.8, 24, 'x');
      fb.box(0.3, 1.6, 4, 0x555, 38.5, fy + 0.8, 22); fb.box(0.3, 1.6, 4, 0x555, 41.5, fy + 0.8, 22);
      world.physics.addStaticBox(40, fy + 1.8, 22, 3, 1.8, 3.2, 0);
      // pumpjacks on the horizon
      for (const [px, pz] of [[-95, 70], [-110, 40], [100, 85]]) {
        const pj = new THREE.Group(); const pb = new Builder(); const py = hf.heightAt(px, pz);
        pb.box(3, 1, 6, 0x45494d, 0, 0.5, 0); pb.box(0.4, 4, 0.4, 0xc23b22, 0, 3, -1); pb.box(0.4, 4, 0.4, 0xc23b22, 0, 3, 1);
        pj.add(pb.build());
        const beam = new THREE.Group(); const bb = new Builder();
        bb.box(0.4, 0.5, 7, 0xc23b22, 0, 0, 0); bb.box(0.6, 1.2, 1.2, 0x45494d, 0, -0.3, 3.4); bb.cyl(0.35, 0.35, 0.3, 0x555, 8, 0, 0.3, -3.4, 'x');
        beam.add(bb.build()); beam.position.set(0, 5, 0); pj.add(beam);
        pj.position.set(px, py, pz); pj.rotation.y = hash01(px | 0, pz | 0, 2) * 6.28; sc.group.add(pj);
        sc.animated.push((dt, t) => { beam.rotation.x = Math.sin(t * 1.1 + px) * 0.3; });
        world.physics.addStaticBox(px, py + 2, pz, 1.5, 2, 3, 0);
      }
      padProps(ctx, sc, props, { cabin: false });
    },
  },

  // ---------------------------------------------------------------------- snow
  {
    id: 'winter', name: 'Winter Site', icon: '❄️', accent: '#a9d7ff',
    blurb: 'Snow over frozen ground and a frozen lake. Snow digs easily, but the frost layer needs the breaker or ripper.',
    palette: pal({ [MAT.GRASS]: 0xdde6ec, [MAT.SNOW]: 0xeef3f8, [MAT.TOPSOIL]: 0x4f4338, [MAT.FROZEN]: 0x6a5f55, [MAT.DIRT]: 0x75604a, [MAT.CLAY]: 0x8f6e50, [MAT.ICE]: 0xbcd8e8, [MAT.GRAVEL]: 0x8d8a86 }),
    grassAlt: 0xcbd7de, stones: [0x7a7872, 0x666460, 0x8d8a85], rocks: [0x7c7a76, 0x6a6864, 0x8a8782],
    decor: { grassDensity: 0, pebbleScale: 0.3, grass: [0xdde6ec] },
    weather: 'snow', time: 12, gravity: 9.81, treeTint: [0.95, 1, 1],
    sky: { zenith: 0x7fa4c9, horizon: 0xdfe8ef, fog: 0xdfe8ee, mix: 0.5 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      hf.topMat = MAT.FROZEN;
      const c0 = n.fbm(0, 0, 4) * 8;
      const lake = { x: 62, z: -58, r: 32 };
      ctx.heights((x, z) => {
        let h = n.fbm(x * 0.0058, z * 0.0058, 5) * 8 + n.fbm(x * 0.025, z * 0.025, 3) * 0.9 - c0 + 4.5;
        h = lerp(h, 4.5, padBlend(ctx, x, z));
        return h;
      });
      ctx.rim(60, 8, 20, 0.6);
      ctx.pad.y = 4.5;
      ctx.flattenCircle(lake.x, lake.z, lake.r * 0.6, lake.r * 1.35, 0.4);
      hf.waterLevel = 0.3;
      haulRoad(ctx, { surf: MAT.GRAVEL, skin: 0.4, sub: MAT.GRAVEL });
      ctx.strata({ surf: MAT.SNOW, skin: 0.5, top: 1.0, subs: [[MAT.CLAY, 0.5], [MAT.DIRT, 0.3], [MAT.GRAVEL, 0.2]], rock: [3.5, 8], outcrop: 0.6 });
      ctx.pave(lake.x, lake.z, lake.r * 0.78, lake.r * 0.78, 0.4, MAT.ICE, 1.0);
      ctx.paintCircle(lake.x, lake.z, lake.r * 0.9, MAT.ICE, 1.0, 0.1);
      ctx.markCircle(lake.x, lake.z, lake.r * 1.4);
      ctx.paintCircle(0, 0, 36, MAT.SNOW, 0.5, 0.4);
      setupWorkPad(ctx);
      ctx.finish();
      scatterTrees(ctx, sc, 420, ['snowpine', 'snowpine', 'snowpine', 'dead'], (x, z, h) => (h > 1.5 ? smoothstep(0.0, 0.5, n.fbm(x * 0.015 + 2, z * 0.015, 3) + 0.2) : 0));
      scatterTrees(ctx, sc, 60, ['shrub'], () => 0.5);
      boulders(ctx, props, 40, 0.3, 1.2, { embed: 0.5 });
      boulders(ctx, props, 50, 0.1, 0.2, { pow: 1 });
      sc.cabin(-30, -22, 0.2, 0xb7473a); sc.cabin(-30, -15, 0.2, 0xb7473a);
      sc.container(-60, 40, 0.3, 0x3a6a8f);
      const fb = sc.b(40, 20); const fy = hf.heightAt(40, 20);
      fb.cyl(1.4, 1.4, 4, 0xc23b22, 14, 40, fy + 1.6, 20, 'x'); world.physics.addStaticBox(40, fy + 1.6, 20, 2.2, 1.6, 1.5, 0);
      for (let i = 0; i < 5; i++) props.prop('log', 22 + rngf(ctx, -1, 1), 25 + i * 0.7, { yaw: 0.05, drop: 0.4 + Math.floor(i / 3) * 0.6 });
      padProps(ctx, sc, props, { cabin: false });
    },
  },

  // --------------------------------------------------------------------- forest
  {
    id: 'forest', name: 'Logging Forest', icon: '🌲', accent: '#5fa55a',
    blurb: 'Dense woodland with a stream, muddy logging roads, stumps and log piles. Try the grapple on the logs!',
    palette: pal({ [MAT.GRASS]: 0x4e7a34, [MAT.TOPSOIL]: 0x5a4531, [MAT.DIRT]: 0x7a5d3f, [MAT.CLAY]: 0x946b47, [MAT.MUD]: 0x45362a, [MAT.GRAVEL]: 0x7f7a72 }),
    grassAlt: 0x7a8a3c, stones: [0x6f6b62, 0x5d5a52, 0x80796c], rocks: [0x6a675f, 0x7a766c, 0x5b5850],
    decor: { grassDensity: 2.6, pebbleScale: 0.9, grass: [0x45752f, 0x5a8a38, 0x3d6a2c] },
    weather: 'cloudy', time: 9.5, gravity: 9.81, treeTint: [0.85, 0.95, 0.85],
    sky: { zenith: 0x5d86a8, horizon: 0xb9c9ca, fog: 0xa9b9b2, mix: 0.5 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      const c0 = n.fbm(0, 0, 5) * 12;
      ctx.heights((x, z) => lerp(n.fbm(x * 0.0058, z * 0.0058, 5) * 12 + n.fbm(x * 0.03, z * 0.03, 3) * 1.1 - c0, 0, padBlend(ctx, x, z)));
      ctx.rim(60, 8, 24, 0.6);
      ctx.pad.y = 0;
      hf.waterLevel = -2.6;
      // stream
      const stream = [[-128, 40], [-100, 52], [-70, 44], [-52, 70], [-20, 82], [10, 74], [40, 96], [70, 88], [128, 100]];
      ctx.road(stream.map((p) => [p[0], p[1]]), { width: 4.5, blend: 7, level: -4.2, surf: MAT.MUD, skin: 0.6, keep: 8, crown: 0 });
      haulRoad(ctx, { surf: MAT.MUD, skin: 0.5, width: 6 });
      ctx.strata({ surf: MAT.GRASS, skin: 0.05, top: 0.5, subs: [[MAT.CLAY, 0.45], [MAT.DIRT, 0.4], [MAT.GRAVEL, 0.15]], rock: [3, 8], outcrop: 0.58 });
      ctx.paintCircle(0, 0, 40, MAT.TOPSOIL, 0.5, 0.35);
      setupWorkPad(ctx);
      ctx.finish();
      const dens = (x, z, h) => (h > -2 ? smoothstep(-0.25, 0.25, n.fbm(x * 0.012 + 8, z * 0.012 - 6, 3)) * 0.95 + 0.05 : 0);
      scatterTrees(ctx, sc, 780, ['pine', 'pine', 'oak', 'birch', 'pine'], dens);
      scatterTrees(ctx, sc, 220, ['bush', 'shrub'], () => 0.8);
      // stumps + fallen logs
      const st = ctx.scatter(60, (x, z, h, sl) => (sl < 0.4 ? 1 : false));
      for (const [x, z] of st) sc.tree('stump', x, z, 0.8 + ctx.rng.next() * 0.6);
      const lg = ctx.scatter(46, (x, z, h, sl) => (sl < 0.35 ? 1 : false));
      for (const [x, z] of lg) props.prop('log', x, z, { drop: 0.6, yaw: ctx.rng.next() * 6.28 });
      // log piles near the pad
      for (let layer = 0; layer < 3; layer++) for (let k = 0; k < 5 - layer; k++) props.prop('log', 30 + layer * 0.5 + 0, 20 + k * 0.7 + layer * 0.35, { yaw: 0, drop: 0.5 + layer * 0.6 });
      boulders(ctx, props, 55, 0.3, 1.3, { embed: 0.5 });
      boulders(ctx, props, 90, 0.1, 0.22, { pow: 1 });
      sc.cabin(-30, -22, 0.2, 0x5a7b55); sc.container(34, -24, 0.2, 0x7a4a2a);
      padProps(ctx, sc, props, { cabin: false, container: false });
    },
  },

  // ---------------------------------------------------------------------- coast
  {
    id: 'coast', name: 'Harbour Coast', icon: '⚓', accent: '#5cc7e8',
    blurb: 'A beach and harbour quay. Dig near the water and it floods; build a sea wall from the armour stones.',
    palette: pal({ [MAT.GRASS]: 0x6f9a4a, [MAT.SAND]: 0xe3d2a2, [MAT.TOPSOIL]: 0x6b5a40, [MAT.DIRT]: 0x8a6e4a, [MAT.GRAVEL]: 0x9d9a92, [MAT.CONCRETE]: 0xb4b4ae, [MAT.MUD]: 0x4a4030 }),
    grassAlt: 0xa8a85a, stones: [0x8f8a80, 0xa59e90, 0x77736a], rocks: [0x8d8982, 0x77736c, 0x9e988c],
    decor: { grassDensity: 1.8, pebbleScale: 1.1, grass: [0x7aa04a, 0x8fb353, 0x6b9442] },
    weather: 'clear', time: 15.5, gravity: 9.81, treeTint: [1, 1, 0.95],
    sky: { zenith: 0x2f86e4, horizon: 0xc8e4f6, fog: 0xc4e0f2, mix: 0.6 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      ctx.heights((x, z) => {
        const land = 3.2 + n.fbm(x * 0.007, z * 0.007, 4) * 4.5 + n.fbm(x * 0.03, z * 0.03, 3) * 0.6;
        let h = lerp(land, 3.2, padBlend(ctx, x, z));
        // beach slope into the sea on the south side
        const shore = smoothstep(30, 82, z + n.fbm(x * 0.02, 0, 2) * 12);
        h = lerp(h, -9, shore);
        return h;
      });
      ctx.rim(50, 6, 14, 0.5);
      // rim only on the non-sea sides: pull the south edge back down
      for (let j = 0; j <= hf.N; j++) for (let i = 0; i <= hf.N; i++) {
        const z = hf.minZ + j * hf.cell;
        if (z > 70) hf.h[j * hf.W + i] = Math.min(hf.h[j * hf.W + i], -4 - (z - 70) * 0.05);
      }
      ctx.pad.y = 3.2;
      hf.waterLevel = 0.0;
      // harbour quay (concrete) on the east side
      ctx.flattenRect(70, 50, 28, 12, 0, 10, 1.6);
      ctx.pave(70, 50, 28, 12, 0, MAT.CONCRETE, 0.5);
      ctx.markRect(70, 50, 30, 14);
      haulRoad(ctx, { surf: MAT.GRAVEL, skin: 0.4 });
      ctx.strata({ surf: MAT.GRASS, skin: 0.05, top: 0.4, subs: [[MAT.SAND, 0.45], [MAT.GRAVEL, 0.3], [MAT.CLAY, 0.25]], rock: [5, 10] });
      // beach sand where the land is low
      const W = hf.W;
      for (let j = 0; j <= hf.N; j++) for (let i = 0; i <= hf.N; i++) {
        const idx = j * W + i;
        if (hf.h[idx] < 2.1 && ctx.pav[idx] === 0) { hf.surf[idx] = MAT.SAND; hf.skin[idx] = 150; hf.top[idx] = 160; }
      }
      ctx.paintCircle(0, 0, 38, MAT.DIRT, 0.5, 0.35);
      setupWorkPad(ctx);
      ctx.finish();
      // armour stones piled at the shore east of the quay & loose pile
      for (let i = 0; i < 46; i++) { const a = (i / 46) * 1.4 - 0.3; props.rock(34 + Math.cos(a) * 14 + ctx.rng.range(-2, 2), 52 + Math.sin(a) * 8 + ctx.rng.range(-2, 2), ctx.rng.range(0.7, 1.4), { drop: 0.5 + ctx.rng.next() * 3 }); }
      boulders(ctx, props, 25, 0.3, 1.0, { embed: 0.3 });
      boulders(ctx, props, 70, 0.1, 0.2, { pow: 1 });
      for (let k = 0; k < 3; k++) for (let m = 0; m < 2; m++) sc.container(54 + k * 6.2, 44 + (m ? 3.0 : 0), 0, [0x2f6fa3, 0xb23a2e, 0xd0a21a][(k + m) % 3]);
      sc.container(60, 56, 0, 0x3d7a4a); sc.container(66, 56, 0, 0xb23a2e); sc.container(60, 56, 0, 0x2f6fa3, 1, { y0: hf.heightAt(60, 56) });
      sc.crane(88, 56, { h: 30 });
      // lighthouse
      const lb = sc.b(100, 20), ly = hf.heightAt(100, 20);
      for (let i = 0; i < 6; i++) lb.cyl(2.6 - i * 0.22, 2.8 - i * 0.22, 4, i % 2 ? 0xe8e8e8 : 0xc23b22, 14, 100, ly + 2 + i * 4, 20);
      lb.cyl(1.6, 1.6, 2, 0xfff0a0, 10, 100, ly + 25, 20, 'y', 'emissive'); lb.cyl(2.2, 0.1, 1.6, 0x333, 10, 100, ly + 27, 20);
      world.physics.addStaticCapsule(100, ly, 20, 100, ly + 24, 20, 2.6);
      scatterTrees(ctx, sc, 24, ['palm'], (x, z, h) => (h > 2 && h < 4.5 ? 0.6 : 0));
      scatterTrees(ctx, sc, 90, ['bush', 'shrub'], (x, z, h) => (h > 2 ? 0.7 : 0));
      padProps(ctx, sc, props);
    },
  },

  // ----------------------------------------------------------------------- mars
  {
    id: 'mars', name: 'Mars Colony', icon: '🪐', accent: '#ff8a5c',
    blurb: 'Build the first colony! Craters, red regolith and just 38% gravity - soil flies further and falls slower.',
    palette: pal({ [MAT.GRASS]: 0xa65a3a, [MAT.REDSOIL]: 0xa8512f, [MAT.TOPSOIL]: 0x8e4a2e, [MAT.DIRT]: 0x9a5233, [MAT.CLAY]: 0x8a4a30, [MAT.SAND]: 0xc2774a, [MAT.GRAVEL]: 0x7a5a48, [MAT.ROCK]: 0x4c403a, [MAT.FILL]: 0x93502f }),
    grassAlt: 0xb86a44, stones: [0x6a4a3a, 0x7e5640, 0x594035, 0x8f6045], rocks: [0x5a4338, 0x6e4e3e, 0x4a3a32, 0x7d5a46],
    decor: { grassDensity: 0, pebbleScale: 1.4, grass: [0xa65a3a] },
    weather: 'clear', time: 12.5, gravity: 3.71, treeTint: [1, 1, 1],
    sky: { zenith: 0x9a6a4a, horizon: 0xe3b48a, fog: 0xd4966a, mix: 0.92, hemiGnd: 0x7a4a30 },
    gen(ctx) {
      const { hf, noise: n, world } = ctx, sc = world.scenery, props = world.props;
      const craters = [];
      for (let i = 0; i < 26; i++) { const r = ctx.rng.range(7, 30); craters.push([ctx.rng.range(-125, 125), ctx.rng.range(-125, 125), r]); }
      ctx.heights((x, z) => {
        let h = n.fbm(x * 0.006, z * 0.006, 5) * 5 + n.fbm(x * 0.04, z * 0.04, 3) * 0.7;
        for (const [cx, cz, r] of craters) {
          const d = Math.hypot(x - cx, z - cz) / r;
          if (d < 1.5) h += -r * 0.16 * Math.pow(1 - Math.min(d, 1) ** 2, 1.4) * (d < 1 ? 1 : 0) + r * 0.05 * Math.exp(-Math.pow((d - 1.05) * 4, 2));
        }
        return lerp(h, 0, padBlend(ctx, x, z));
      });
      ctx.rim(60, 8, 22, 0.6);
      ctx.pad.y = 0; hf.waterLevel = -1e4;
      haulRoad(ctx, { surf: MAT.GRAVEL, skin: 0.4 });
      ctx.strata({ surf: MAT.REDSOIL, skin: 2.5, top: 2.5, subs: [[MAT.REDSOIL, 0.6], [MAT.CLAY, 0.4]], rock: [3.2, 7], outcrop: 0.6 });
      ctx.paintCircle(0, 0, 38, MAT.REDSOIL, 2.5, 0.3);
      setupWorkPad(ctx, { heapA: MAT.REDSOIL, heapB: MAT.GRAVEL, heapC: MAT.SAND });
      ctx.finish();
      boulders(ctx, props, 80, 0.3, 1.5, { embed: 0.4 });
      boulders(ctx, props, 200, 0.08, 0.22, { pow: 1 });
      // habitat modules
      const hb = sc.b(-40, -30);
      const mod = (x, z, len, yaw) => {
        const y = hf.heightAt(x, z);
        hb.cyl(2.2, 2.2, len, 0xe9ecef, 16, x, y + 2.3, z, 'x', 'solid', 0, yaw, 0);
        hb.sphere(2.2, 0xe9ecef, x + Math.cos(yaw) * len / 2, y + 2.3, z - Math.sin(yaw) * len / 2, 1, 1, 1, 10);
        hb.sphere(2.2, 0xe9ecef, x - Math.cos(yaw) * len / 2, y + 2.3, z + Math.sin(yaw) * len / 2, 1, 1, 1, 10);
        hb.box(1.2, 1.6, 0.2, 0x2a2e33, x, y + 1.2, z + 2.2);
        world.physics.addStaticBox(x, y + 2.3, z, len / 2 + 1.8, 2.2, 2.2, yaw);
      };
      mod(-40, -30, 9, 0); mod(-40, -38, 9, 0); mod(-26, -34, 7, 1.57);
      // solar panels, antenna, rover
      for (let i = 0; i < 6; i++) { const x = -58 + i * 4.2, z = -52, y = hf.heightAt(x, z); hb.box(3.6, 0.08, 2.2, 0x1d2f55, x, y + 1.5, z, -0.45, 0, 0); hb.box(0.1, 1.5, 0.1, 0x777, x, y + 0.75, z); }
      const ay = hf.heightAt(-20, -50);
      hb.cyl(0.15, 0.25, 12, 0xcfd3d6, 8, -20, ay + 6, -50); hb.sphere(1.5, 0xe9ecef, -20, ay + 12, -50, 1, 0.4, 1, 10);
      world.physics.addStaticCapsule(-20, ay, -50, -20, ay + 12, -50, 0.5);
      const rv = sc.b(24, -34), ry = hf.heightAt(24, -34);
      rv.box(2.2, 0.8, 3, 0xd8d8d8, 24, ry + 1.0, -34); rv.box(0.3, 1.0, 0.3, 0x777, 24, ry + 1.8, -34);
      for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 0], [1.2, 0], [-1.2, 1.2], [1.2, 1.2]]) rv.cyl(0.4, 0.4, 0.3, 0x222, 10, 24 + dx, ry + 0.4, -34 + dz, 'x');
      padProps(ctx, sc, props, { cabin: false });
    },
  },
];

function rngf(ctx, a, b) { return ctx.rng.range(a, b); }
export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));
