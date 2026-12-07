// Common caming options, plus rendering colours per finish.
import type { Caming } from '../model/types.ts';

export interface Finish {
  id: string;
  name: string;
  /** Main metal colour, the darker sheen colour, the highlight, and the solder joint colour. */
  base: string;
  shade: string;
  highlight: string;
  solder: string;
  premium?: boolean;
}

export const FINISHES: Finish[] = [
  { id: 'black-patina', name: 'Black Patina', base: '#2a2a2a', shade: '#101010', highlight: '#6d6d6a', solder: '#33322f' },
  { id: 'black-polish', name: 'Black Polish Patina', base: '#222', shade: '#0b0b0b', highlight: '#8a8a88', solder: '#2b2b2a', premium: true },
  { id: 'zinc', name: 'Zinc', base: '#8f959a', shade: '#5b6166', highlight: '#e4e8ea', solder: '#a3a8ab' },
  { id: 'brass', name: 'Brass', base: '#a8843f', shade: '#6d5422', highlight: '#f0d68e', solder: '#b39350' },
  { id: 'oil-rubbed-bronze', name: 'Oil-Rubbed Bronze', base: '#3f2c20', shade: '#21160f', highlight: '#8d6a4c', solder: '#47342a', premium: true },
  { id: 'satin-nickel', name: 'Satin Nickel', base: '#a5a6a2', shade: '#6f706c', highlight: '#e8e8e3', solder: '#b4b5b0', premium: true },
];

export const finishById = (id: string) => FINISHES.find((f) => f.id === id) ?? FINISHES[0];

export interface CamingProduct { id: string; name: string; caming: Caming; premium?: boolean }

const C = (id: string, name: string, width: number, profile: 'round' | 'flat', finish: string, premium = false): CamingProduct =>
  ({ id, name, caming: { width, profile, finish }, premium });

/** The 10 common caming products. */
export const CAMING_PRODUCTS: CamingProduct[] = [
  C('flat-black-1-2', '1/2" Flat Black Patina', 0.5, 'flat', 'black-patina'),
  C('flat-black-3-8', '3/8" Flat Black Patina', 0.375, 'flat', 'black-patina'),
  C('round-black-7-32', '7/32" Round Black Patina', 7 / 32, 'round', 'black-patina'),
  C('flat-zinc-1-2', '1/2" Flat Zinc', 0.5, 'flat', 'zinc'),
  C('flat-zinc-3-8', '3/8" Flat Zinc', 0.375, 'flat', 'zinc'),
  C('round-zinc-7-32', '7/32" Round Zinc', 7 / 32, 'round', 'zinc'),
  C('round-brass-7-32', '7/32" Round Brass', 7 / 32, 'round', 'brass'),
  C('round-black-polish-7-32', '7/32" Round Black Polish Patina', 7 / 32, 'round', 'black-polish', true),
  C('round-orb-7-32', '7/32" Round Oil-Rubbed Bronze', 7 / 32, 'round', 'oil-rubbed-bronze', true),
  C('round-satin-nickel-7-32', '7/32" Round Satin Nickel', 7 / 32, 'round', 'satin-nickel', true),
];

/** Find the standard product matching a doc's caming, if any. */
export function matchProduct(c: Caming): CamingProduct | undefined {
  return CAMING_PRODUCTS.find((p) => Math.abs(p.caming.width - c.width) < 1e-4 && p.caming.profile === c.profile && p.caming.finish === c.finish);
}
