// Stained-glass catalogue: a standard selection of common art glass, modelled as colour families × textures.
// The families are Oceanside's full sheet-glass line (src/data/oceanside-glass.ts, generated from their
// listing by tools/import-oceanside.ts), with the textures each colour is actually made in.
//
// Codes follow Oceanside Glass & Tile's numbering (formerly Spectrum Glass): e.g. 110-8W =
// series 1 (transparent), colour 1 (amber), intensity 0.8 (pale), texture W (Waterglass).
// Texture suffixes: S smooth, A Artique, W Waterglass, RR rough rolled, H hammered, G granite,
// BR Baroque, K Krinkle, QR quarter-reed, GG crystal ice, Seedy.
// Most colours are made in several textures, so any colour + texture can be *requested*; only the
// standard-selection entries are commonly stocked. Others are flagged "confirm with your fabricator".
//
// Colours are measured from Oceanside's backlit swatch photos; they are approximations for design,
// not colour-accurate references.
import type { GlassColor, TextureId } from '../model/types.ts';
import { OCEANSIDE, type OceansideProduct } from './oceanside-glass.ts';

export interface GlassFamily {
  id: string;
  name: string;
  /** Oceanside colour code, if known. */
  code?: string;
  hex: string;
  /** 0 clear … 1 opaque. */
  opacity: number;
  group: 'clear' | 'white' | 'gray' | 'amber' | 'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'blue' | 'green' | 'brown' | 'black';
  /** Textures Oceanside makes this colour in. */
  madeIn?: TextureId[];
  /** Oceanside's products in this colour. */
  products?: OceansideProduct[];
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

/** Family ids that predate the Oceanside import (saved designs use them), by Oceanside colour code. */
const LEGACY_IDS: Record<string, string> = {
  '100': 'clear', '200': 'white-opal', '309': 'clear-white', '315-1': 'white-lt-amber', '315-2': 'white-med-amber',
  '838-94': 'steel-blue-white', '422-1': 'deep-olive', '621-7': 'amber-green-white', '1009': 'black',
};

function buildFamilies(): GlassFamily[] {
  const used = new Set<string>();
  const fams = OCEANSIDE.map((c): GlassFamily => {
    let id = LEGACY_IDS[c.code] ?? slug(c.name);
    if (used.has(id)) id = `${id}-${slug(c.code)}`;
    used.add(id);
    return {
      id, name: c.name, code: c.code, hex: c.hex, opacity: c.opacity, group: c.group as GlassFamily['group'],
      madeIn: [...new Set(c.products.map((p) => p.texture))], products: c.products,
    };
  });
  // In the standard selection but not identifiable in Oceanside's line.
  fams.push({ id: 'pearl-white', name: 'Pearl & White Opalescent', hex: '#f2efe8', opacity: 0.8, group: 'white' });
  return fams;
}

/** Every Oceanside sheet-glass colour (in their listing order), plus standard-selection extras. */
export const FAMILIES: GlassFamily[] = buildFamilies();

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

const FAMILY_BY_ID = new Map(FAMILIES.map((f) => [f.id, f]));
export const familyById = (id: string) => FAMILY_BY_ID.get(id);

/** Display name of an Oceanside product, e.g. "Ruby Red Waterglass", "Clear Cord", "Pewter Opal". */
function productName(f: GlassFamily, p: OceansideProduct) {
  if (p.texture === 'opalescent' || p.texture === 'wispy') return f.name;
  if (p.texture === 'baroque' && f.code !== '100') return `${f.name} Baroque`;
  return `${f.name} ${p.label ?? textureInfo(p.texture).name}`;
}

/** Every Oceanside product, id "oc:<code>" (e.g. oc:152W). */
export const OCEANSIDE_PRESETS: GlassPreset[] = FAMILIES.flatMap((f) => (f.products ?? []).map((p) => {
  const preset: GlassPreset = { id: `oc:${p.code}`, name: productName(f, p), family: f.id, texture: p.texture, standard: false, code: p.code };
  if (p.textureScale) preset.textureScale = p.textureScale;
  return preset;
}));
const OC_BY_ID = new Map(OCEANSIDE_PRESETS.map((p) => [p.id, p]));

/** Oceanside products in a family. */
export const productsOf = (familyId: string) => OCEANSIDE_PRESETS.filter((p) => p.family === familyId);

/** A preset by id ("ruby-red-artique", "oc:152W", "mix:ruby-red:krinkle") or by Oceanside code ("152W"). */
export const presetById = (id: string) =>
  STANDARD.find((p) => p.id === id) ?? OC_BY_ID.get(id) ?? mixFromId(id) ?? STANDARD.find((p) => p.code === id) ?? OC_BY_ID.get(`oc:${id}`);

export type Availability = 'standard' | 'manufacturer' | 'ask';

/** How likely a fabricator can supply this family + texture. */
export function availability(familyId: string, texture: TextureId): Availability {
  if (STANDARD.some((p) => p.family === familyId && p.texture === texture)) return 'standard';
  if (familyById(familyId)?.madeIn?.includes(texture)) return 'manufacturer';
  return 'ask';
}

/** Availability of a specific preset (an Oceanside product at its own scale counts as made). */
export function presetAvailability(p: GlassPreset): Availability {
  if (p.standard) return 'standard';
  if (p.id.startsWith('oc:') && p.textureScale) return 'manufacturer';
  return availability(p.family, p.texture);
}

export const AVAILABILITY_TEXT: Record<Availability, string> = {
  standard: 'In the standard selection',
  manufacturer: 'In Oceanside\'s current line; not in the standard selection. Confirm with your fabricator.',
  ask: 'Not in the standard selection. Confirm availability with your fabricator.',
};

/**
 * A family in a texture: the standard-selection glass if there is one, else Oceanside's product, else
 * a hypothetical combination with id "mix:<family>:<texture>" (no code, since Oceanside doesn't list it).
 */
export function mixPreset(familyId: string, texture: TextureId): GlassPreset {
  const sameLook = (p: GlassPreset) => p.family === familyId && p.texture === texture && !p.textureScale;
  const existing = STANDARD.find(sameLook) ?? OCEANSIDE_PRESETS.find(sameLook);
  if (existing) return existing;
  const fam = familyById(familyId)!;
  return { id: `mix:${familyId}:${texture}`, name: `${fam.name} ${textureInfo(texture).name}`, family: familyId, texture, standard: false };
}

function mixFromId(id: string): GlassPreset | undefined {
  const m = /^mix:([^:]+):([^:]+)$/.exec(id);
  if (!m || !familyById(m[1]) || !TEXTURES.some((t) => t.id === m[2])) return undefined;
  return mixPreset(m[1], m[2] as TextureId);
}

/**
 * Bring a palette colour that names a catalogue glass up to date with the catalogue's look (colour,
 * opacity, texture). Returns false, leaving it alone, when `glass` isn't in the catalogue.
 */
export function refreshFromCatalog(c: GlassColor): boolean {
  const p = c.glass ? presetById(c.glass) : undefined;
  if (!p) return false;
  const fam = familyById(p.family)!;
  c.hex = fam.hex;
  c.opacity = fam.opacity;
  c.texture = p.texture;
  if (p.textureScale) c.textureScale = p.textureScale; else delete c.textureScale;
  return true;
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
  return p ? presetAvailability(p) : 'ask';
}
