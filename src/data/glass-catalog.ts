// Stained-glass catalogue: a standard selection of common art glass, modelled as colour families × textures.
//
// Codes follow Oceanside Glass & Tile's numbering (formerly Spectrum Glass): e.g. 110-8W =
// series 1 (transparent), colour 1 (amber), intensity 0.8 (pale), texture W (Waterglass).
// Texture suffixes: S smooth, A Artique, W Waterglass, RR rough rolled, H hammered, G granite,
// BR Baroque, K Krinkle, QR quarter-reed, GG crystal ice, Seedy.
// Most colours are made in several textures, so any colour + texture can be *requested*; only the
// standard-selection entries are commonly stocked. Others are flagged "confirm with your fabricator".
//
// Colours are hand-estimated *transmitted* (backlit) colours estimated from product photos; they are
// approximations for design, not colour-accurate references.
import type { GlassColor, TextureId } from '../model/types.ts';

export interface GlassFamily {
  id: string;
  name: string;
  /** Oceanside colour code, if known. */
  code?: string;
  hex: string;
  /** 0 clear … 1 opaque. */
  opacity: number;
  group: 'clear' | 'white' | 'gray' | 'amber' | 'yellow' | 'red' | 'purple' | 'blue' | 'green' | 'brown' | 'black';
  /** Textures Oceanside lists for this colour (from their art glass catalogue), when known. */
  madeIn?: TextureId[];
}

export interface TextureInfo { id: TextureId; name: string; suffix?: string; note: string }

export const TEXTURES: TextureInfo[] = [
  { id: 'smooth', name: 'Smooth', suffix: 'S', note: 'Flat, transparent; shows what is behind it.' },
  { id: 'waterglass', name: 'Waterglass', suffix: 'W', note: 'Flowing ripples like moving water; good privacy, lively.' },
  { id: 'artique', name: 'Artique', suffix: 'A', note: 'Subtle streaks and seeds, antique-glass feel.' },
  { id: 'baroque', name: 'Baroque', suffix: 'BR', note: 'Swirling ridged pattern.' },
  { id: 'rough-rolled', name: 'Rough Rolled', suffix: 'RR', note: 'Irregular rolled surface; strong obscuring.' },
  { id: 'hammered', name: 'Hammered', suffix: 'H', note: 'Dimpled surface.' },
  { id: 'seedy', name: 'Seedy', suffix: 'Seedy', note: 'Clear with trapped bubbles.' },
  { id: 'granite', name: 'Granite', suffix: 'G', note: 'Fine pebbled texture; good privacy.' },
  { id: 'glue-chip', name: 'Glue Chip', note: 'Fern-like frosty fractures.' },
  { id: 'reeded', name: 'Reeded', suffix: 'QR', note: 'Parallel ribs.' },
  { id: 'krinkle', name: 'Krinkle', suffix: 'K', note: 'Crinkled, crumpled surface.' },
  { id: 'ice', name: 'Ice Crystals', suffix: 'GG', note: 'Faceted, crystalline.' },
  { id: 'rain', name: 'Rain', note: 'Vertical drip-like streaks.' },
  { id: 'satin', name: 'Satin / Etched', suffix: 'SN', note: 'Frosted, diffuse; blurs everything.' },
  { id: 'opalescent', name: 'Opalescent', note: 'Milky; glows but blocks the view.' },
  { id: 'wispy', name: 'Wispy', note: 'Transparent colour with white opal streaks.' },
];

export const textureInfo = (id: TextureId) => TEXTURES.find((t) => t.id === id) ?? TEXTURES[0];

export const FAMILIES: GlassFamily[] = [
  { id: 'clear', name: 'Clear', code: '100', hex: '#eef2f0', opacity: 0, group: 'clear' },
  { id: 'pearl-white', name: 'Pearl & White Opalescent', hex: '#f2efe8', opacity: 0.8, group: 'white' },
  { id: 'white-opal', name: 'Solid White Opalescent', code: '200', hex: '#f6f5f1', opacity: 0.95, group: 'white' },
  { id: 'clear-white', name: 'Clear & White Semi Translucent', code: '309', hex: '#eceeea', opacity: 0.5, group: 'white' },
  { id: 'white-lt-amber', name: 'White & Light Amber Opalescent', code: '315-1', hex: '#f0dcbd', opacity: 0.8, group: 'white' },
  { id: 'white-med-amber', name: 'White & Medium Amber Opalescent', code: '315-2', hex: '#e9c9a0', opacity: 0.8, group: 'white' },
  { id: 'pale-gray', name: 'Pale Gray', code: '180-8', hex: '#c8c9c4', opacity: 0, group: 'gray', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled'] },
  { id: 'pale-amber', name: 'Pale Amber', code: '110-2', hex: '#ecd096', opacity: 0, group: 'amber', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled'] },
  { id: 'medium-amber', name: 'Medium Amber', code: '110-8', hex: '#d98e22', opacity: 0, group: 'amber', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled'] },
  { id: 'yellow', name: 'Yellow', code: '161', hex: '#e6c51c', opacity: 0, group: 'yellow' },
  { id: 'bronze', name: 'Bronze', code: '518-1', hex: '#9c7a66', opacity: 0, group: 'brown' },
  { id: 'cherry-red', name: 'Cherry Red', code: '151', hex: '#c8121f', opacity: 0, group: 'red', madeIn: ['smooth', 'waterglass', 'rough-rolled'] },
  { id: 'ruby-red', name: 'Ruby Red', code: '152', hex: '#9e0c20', opacity: 0, group: 'red', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled', 'granite'] },
  { id: 'pale-purple', name: 'Pale Purple', code: '140-8', hex: '#c6a8b6', opacity: 0, group: 'purple' },
  { id: 'light-purple', name: 'Light Purple', code: '142', hex: '#7c3152', opacity: 0, group: 'purple' },
  { id: 'grape', name: 'Grape', code: '543-2', hex: '#5f4b8f', opacity: 0, group: 'purple', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled'] },
  { id: 'pale-blue', name: 'Pale Blue', code: '130-8', hex: '#bccde2', opacity: 0, group: 'blue', madeIn: ['smooth', 'artique', 'waterglass', 'rough-rolled'] },
  { id: 'light-blue', name: 'Light Blue', code: '132', hex: '#3f90d8', opacity: 0, group: 'blue' },
  { id: 'deep-aqua', name: 'Deep Aqua', code: '533-3', hex: '#1b80a8', opacity: 0, group: 'blue' },
  { id: 'medium-blue', name: 'Medium Blue', code: '134', hex: '#1d5fc6', opacity: 0, group: 'blue' },
  { id: 'dark-blue', name: 'Dark Blue', code: '136', hex: '#15239c', opacity: 0, group: 'blue' },
  { id: 'steel-blue', name: 'Steel Blue', code: '538-4', hex: '#3b6c86', opacity: 0, group: 'blue', madeIn: ['smooth', 'artique', 'waterglass'] },
  { id: 'steel-blue-white', name: 'Steel Blue & White', code: '838-94', hex: '#4b7790', opacity: 0.55, group: 'blue' },
  { id: 'sea-green', name: 'Sea Green', code: '528-1', hex: '#8fb4a5', opacity: 0, group: 'green' },
  { id: 'moss-green', name: 'Moss Green', code: '526-2', hex: '#86a024', opacity: 0, group: 'green' },
  { id: 'medium-green', name: 'Medium Green', code: '123', hex: '#20893d', opacity: 0, group: 'green' },
  { id: 'deep-olive', name: 'Deep Olive Streaky', hex: '#334d1f', opacity: 0.1, group: 'green' },
  { id: 'amber-green-white', name: 'Amber, Green & White', code: '621-7', hex: '#cbc596', opacity: 0.5, group: 'green' },
  { id: 'black', name: 'Solid Black Opalescent', hex: '#121212', opacity: 1, group: 'black' },
];

export interface GlassPreset {
  id: string;
  name: string;
  family: string;
  texture: TextureId;
  textureScale?: number;
  /** In the standard selection. */
  standard: boolean;
  /** "Can be tempered and used as backer glass" (per the manufacturer). */
  backer?: boolean;
  /** Oceanside code when known. */
  code?: string;
  note?: string;
}

const P = (name: string, family: string, texture: TextureId, extra: Partial<GlassPreset> = {}): GlassPreset => ({
  id: slug(name), name, family, texture, standard: true, ...extra,
});

function slug(s: string) { return s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

/** The standard selection. */
export const STANDARD: GlassPreset[] = [
  P('1/2" Bevelled', 'clear', 'smooth', { note: 'Bevels are straight-edged clear pieces.' }),
  P('3/4" Bevelled', 'clear', 'smooth', { note: 'Bevels are straight-edged clear pieces.' }),
  P('1" Bevelled', 'clear', 'smooth', { note: 'Bevels are straight-edged clear pieces.' }),
  P('1-1/4" Bevelled', 'clear', 'smooth', { backer: true, note: 'Bevels are straight-edged clear pieces.' }),
  P('Restoration Glass', 'clear', 'smooth', { backer: true, textureScale: 2, note: 'Old-house wavy clear.' }),
  P('Clear Seedy', 'clear', 'seedy'),
  P('Clear GNA', 'clear', 'smooth'),
  P('Clear Artique', 'clear', 'artique', { code: '100A' }),
  P('Clear Baroque', 'clear', 'baroque', { code: 'BR-Clear' }),
  P('Vapor', 'clear', 'satin', { backer: true, textureScale: 1.4 }),
  P('Clear Krinkle', 'clear', 'krinkle'),
  P('Clear Waterglass', 'clear', 'waterglass', { code: '100W' }),
  P('Double Waterglass', 'clear', 'waterglass', { backer: true, textureScale: 1.6 }),
  P('Clear Rough Rolled', 'clear', 'rough-rolled', { code: '100RR' }),
  P('Clear Hammered', 'clear', 'hammered'),
  P('Clear Hammered Small', 'clear', 'hammered', { textureScale: 0.55 }),
  P('Single Glue Chip', 'clear', 'glue-chip'),
  P('Double Glue Chip', 'clear', 'glue-chip', { backer: true, textureScale: 0.6 }),
  P('Pattern 62', 'clear', 'granite', { backer: true, textureScale: 1.4 }),
  P('Rain', 'clear', 'rain', { backer: true }),
  P('Taffeta', 'clear', 'baroque', { backer: true, textureScale: 0.6 }),
  P('Arctic', 'clear', 'ice', { backer: true, textureScale: 1.6 }),
  P('Wide Reed', 'clear', 'reeded', { backer: true, textureScale: 1.6 }),
  P('Clear Granite', 'clear', 'granite', { code: '100G' }),
  P('Clear Micro Granite', 'clear', 'granite', { textureScale: 0.5 }),
  P('Chinchilla', 'clear', 'granite', { backer: true, textureScale: 0.8 }),
  P('Clear Chord', 'clear', 'reeded', { backer: true, textureScale: 0.35 }),
  P('Clear Narrow Reeded', 'clear', 'reeded', { backer: true, textureScale: 0.6 }),
  P('Clear Ice Crystals', 'clear', 'ice', { code: '100GG' }),
  P('Clear Micro Cubed', 'clear', 'granite', { textureScale: 0.3 }),
  P('Satin Etch', 'clear', 'satin', { backer: true }),
  P('Pearl & White Opalescent', 'pearl-white', 'opalescent'),
  P('Solid White Opalescent', 'white-opal', 'opalescent'),
  P('Clear & White Semi Translucent', 'clear-white', 'wispy'),
  P('White & Light Amber Opalescent', 'white-lt-amber', 'wispy'),
  P('Pale Gray Artique', 'pale-gray', 'artique', { code: '180-8A' }),
  P('Pale Gray Smooth', 'pale-gray', 'smooth', { code: '180-8S' }),
  P('Pale Gray Baroque', 'pale-gray', 'baroque'),
  P('Pale Gray Waterglass', 'pale-gray', 'waterglass', { code: '180-8W' }),
  P('Grape Artique', 'grape', 'artique', { code: '543-2A' }),
  P('Pale Blue Waterglass', 'pale-blue', 'waterglass', { code: '130-8W' }),
  P('Pale Blue Smooth', 'pale-blue', 'smooth', { code: '130-8S' }),
  P('Pale Blue Artique', 'pale-blue', 'artique', { code: '130-8A' }),
  P('Light Blue Smooth Transparent', 'light-blue', 'smooth', { code: '132S' }),
  P('Deep Aqua Rough Rolled', 'deep-aqua', 'rough-rolled'),
  P('Medium Blue Rough Rolled', 'medium-blue', 'rough-rolled', { code: '134RR' }),
  P('Dark Blue Rough Rolled', 'dark-blue', 'rough-rolled', { code: '136RR' }),
  P('Dark Blue Artique', 'dark-blue', 'artique', { code: '136A' }),
  P('Dark Blue Waterglass', 'dark-blue', 'waterglass', { code: '136W' }),
  P('Steel Blue & White Wispy', 'steel-blue-white', 'wispy', { code: '838-94' }),
  P('Solid Black Opalescent', 'black', 'opalescent'),
  P('Steel Blue Artique', 'steel-blue', 'artique', { code: '538-4A' }),
  P('Steel Blue Waterglass', 'steel-blue', 'waterglass', { code: '538-4W' }),
  P('Deep Olive Streaky Waterglass', 'deep-olive', 'waterglass'),
  P('Medium Green Waterglass', 'medium-green', 'waterglass', { code: '123W' }),
  P('Moss Green Waterglass', 'moss-green', 'waterglass'),
  P('Sea Green Waterglass', 'sea-green', 'waterglass'),
  P('Amber, Green & White Translucent', 'amber-green-white', 'wispy', { code: '621-7' }),
  P('Bronze Waterglass', 'bronze', 'waterglass'),
  P('Pale Purple Waterglass', 'pale-purple', 'waterglass', { code: '140-8W' }),
  P('Pale Purple Artique', 'pale-purple', 'artique', { code: '140-8A' }),
  P('Pale Amber Waterglass', 'pale-amber', 'waterglass', { code: '110-2W' }),
  P('White & Medium Amber Opalescent', 'white-med-amber', 'opalescent', { code: '315-2' }),
  P('Pale Amber Artique', 'pale-amber', 'artique', { code: '110-2A' }),
  P('Pale Amber Smooth Transparent', 'pale-amber', 'smooth', { code: '110-2S' }),
  P('Yellow Rough Rolled', 'yellow', 'rough-rolled'),
  P('Medium Amber Waterglass', 'medium-amber', 'waterglass', { code: '110-8W' }),
  P('Cherry Red Transparent Smooth', 'cherry-red', 'smooth', { code: '151S' }),
  P('Cherry Red Waterglass', 'cherry-red', 'waterglass', { code: '151W' }),
  P('Ruby Red Artique', 'ruby-red', 'artique', { code: '152A' }),
  P('Light Purple Artique', 'light-purple', 'artique'),
];

export const familyById = (id: string) => FAMILIES.find((f) => f.id === id);
export const presetById = (id: string) => STANDARD.find((p) => p.id === id) ?? mixFromId(id);

export type Availability = 'standard' | 'manufacturer' | 'ask';

/** How likely a fabricator can supply this family + texture. */
export function availability(familyId: string, texture: TextureId): Availability {
  if (STANDARD.some((p) => p.family === familyId && p.texture === texture)) return 'standard';
  if (familyById(familyId)?.madeIn?.includes(texture)) return 'manufacturer';
  return 'ask';
}

export const AVAILABILITY_TEXT: Record<Availability, string> = {
  standard: 'In the standard selection',
  manufacturer: 'Made by Oceanside in this texture; not in the standard selection. Confirm with your fabricator.',
  ask: 'Not in the standard selection. Confirm availability with your fabricator.',
};

/** A non-standard combination, id "mix:<family>:<texture>". */
export function mixPreset(familyId: string, texture: TextureId): GlassPreset {
  const existing = STANDARD.find((p) => p.family === familyId && p.texture === texture && !p.textureScale);
  if (existing) return existing;
  const fam = familyById(familyId)!;
  const tex = textureInfo(texture);
  const code = fam.code && tex.suffix ? `${fam.code}${tex.suffix}` : undefined;
  return { id: `mix:${familyId}:${texture}`, name: `${fam.name} ${tex.name}`, family: familyId, texture, standard: false, code };
}

function mixFromId(id: string): GlassPreset | undefined {
  const m = /^mix:([^:]+):([^:]+)$/.exec(id);
  if (!m || !familyById(m[1]) || !TEXTURES.some((t) => t.id === m[2])) return undefined;
  return mixPreset(m[1], m[2] as TextureId);
}

/** Build a palette colour from a catalogue preset (keeps the colour's id). */
export function colorFromPreset(p: GlassPreset, id: string): GlassColor {
  const fam = familyById(p.family)!;
  const c: GlassColor = { id, name: p.name, glass: p.id, hex: fam.hex, texture: p.texture, opacity: fam.opacity };
  if (p.textureScale) c.textureScale = p.textureScale;
  return c;
}

/**
 * The catalogue glass a palette colour corresponds to: its `glass` id, or else a best guess from
 * its name (e.g. "Steel Blue" + waterglass → Steel Blue Waterglass, 538-4W). Undefined = custom.
 */
export function presetForColor(c: GlassColor): GlassPreset | undefined {
  if (c.glass) return presetById(c.glass);
  const name = c.name.toLowerCase();
  const fam = [...FAMILIES].sort((a, b) => b.name.length - a.name.length).find((f) => name.startsWith(f.name.toLowerCase()));
  return fam ? mixPreset(fam.id, c.texture) : undefined;
}

/** Availability for a palette colour (custom colours = 'ask'). */
export function colorAvailability(c: GlassColor): Availability {
  const p = presetForColor(c);
  if (!p) return 'ask';
  return p.standard ? 'standard' : availability(p.family, p.texture);
}
