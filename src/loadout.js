// A loadout = quick-coupler adapter (none / tilt / rotator / tiltrotator) + tool + tool size. This builds the machine attachment for it.
import { Adapter, ADAPTERS } from './adapters.js';
import { ATTACHMENTS, TOOL_SIZES, makeAttachment } from './attachments.js';

export { ADAPTERS, ATTACHMENTS, TOOL_SIZES };
export const DEFAULT_LOADOUT = { adapter: 'none', tool: 'gp', size: 2 };

/** Clamp / repair a loadout object (old saves, bad URLs ...). */
export function normalizeLoadout(l = {}) {
  const adapter = ADAPTERS.some((a) => a.id === l.adapter) ? l.adapter : 'none';
  const tool = ATTACHMENTS.some((a) => a.id === l.tool) ? l.tool : 'gp';
  const size = Number.isInteger(l.size) && l.size >= 0 && l.size < TOOL_SIZES.length ? l.size : 2;
  return { adapter, tool, size };
}

export function loadoutName(l) {
  l = normalizeLoadout(l);
  const t = ATTACHMENTS.find((a) => a.id === l.tool), a = ADAPTERS.find((x) => x.id === l.adapter);
  const sz = l.size === 2 ? '' : ` (${TOOL_SIZES[l.size].label})`;
  return t.name + sz + (l.adapter === 'none' ? '' : ' on ' + a.name.toLowerCase());
}

export function makeLoadout(l) {
  l = normalizeLoadout(l);
  const att = makeAttachment(l.tool, TOOL_SIZES[l.size].k);
  att.loadout = { ...l };
  att.adapter = null;
  att.mountGroup = att.group;
  if (l.adapter !== 'none') {
    const ad = new Adapter(l.adapter);
    ad.out.add(att.group);                     // the tool hangs on the adapter's output frame
    att.adapter = ad;
    att.mountGroup = ad.group;
    att.colliderDefs = ad.colliderDefs.concat(att.colliderDefs || []);
    // controls the adapter owns are removed from the tool; tools that need them fall back to the activate button
    const h = att.hints || {};
    att.hints = {
      activate: h.activate || null,
      aux1: ad.canTilt ? ad.hints.aux1 : h.aux1 || null,
      aux2: ad.canRotate ? ad.hints.aux2 : h.aux2 || null,
    };
  }
  att.name = loadoutName(l);
  return att;
}
