import type { OutfitPalette, PowerupKind, SwordSkin, TrailStyle, UpgradeConfig } from './types';

export const OUTFITS: OutfitPalette[] = [
  {
    id: 'indigo_default',
    name: 'Indigo Shinobi',
    description: 'Classic dark indigo garb & crimson scarf',
    cost: 0,
    primary: 0x1e2448,
    accent: 0x334070,
    scarf: 0xd91a2a,
    mask: 0x141726,
    eyeGlow: 0xffb824,
    hair: 0x11131f,
    hairStreak: 0x11131f,
    uniform: 0x1c1f2e,
    hasStormCloak: false,
    haoriPattern: 'none',
    swatchPrimary: '#242c57',
    swatchScarf: '#e02438',
  },
  {
    id: 'storm_ronin',
    name: 'Storm Ronin',
    description: 'Deep teal gold-lined haori, silver-teal hair & midnight crescent cloak',
    cost: 200,
    primary: 0x104c57,
    accent: 0x1f6e78,
    scarf: 0x26b5c4,
    mask: 0x181c24,
    eyeGlow: 0xffb824,
    hair: 0xe6edf5,
    hairStreak: 0x18c4b8,
    uniform: 0x252a33,
    hasStormCloak: true,
    cloakColor: 0x121c3b,
    haoriPattern: 'mountain_gold',
    swatchPrimary: '#104c57',
    swatchScarf: '#18c4b8',
  },
  {
    id: 'crimson_ghost',
    name: 'Crimson Ghost',
    description: 'Bone-white cloak with blazing ember silk',
    cost: 40,
    primary: 0xd8d5dc,
    accent: 0x99202e,
    scarf: 0xff2b3d,
    mask: 0x221720,
    eyeGlow: 0xff4757,
    hair: 0x1a151c,
    hairStreak: 0x1a151c,
    uniform: 0x241d26,
    hasStormCloak: false,
    haoriPattern: 'none',
    swatchPrimary: '#d8d5dc',
    swatchScarf: '#ff2b3d',
  },
  {
    id: 'midnight_shadow',
    name: 'Midnight Shadow',
    description: 'Obsidian stealth weave with violet aura',
    cost: 80,
    primary: 0x12131c,
    accent: 0x3f2468,
    scarf: 0x8f3dff,
    mask: 0x0b0b12,
    eyeGlow: 0xc084fc,
    hair: 0x0d0c16,
    hairStreak: 0x6b2fd6,
    uniform: 0x11111a,
    hasStormCloak: false,
    haoriPattern: 'none',
    swatchPrimary: '#161722',
    swatchScarf: '#8f3dff',
  },
  {
    id: 'jade_warrior',
    name: 'Jade Warrior',
    description: 'Emerald temple armor with golden sash',
    cost: 120,
    primary: 0x14473a,
    accent: 0x23755e,
    scarf: 0xf5b942,
    mask: 0x0e2922,
    eyeGlow: 0x38f2a8,
    hair: 0x121a17,
    hairStreak: 0x121a17,
    uniform: 0x142620,
    hasStormCloak: false,
    haoriPattern: 'none',
    swatchPrimary: '#175444',
    swatchScarf: '#f5b942',
  },
];

export const SWORDS: SwordSkin[] = [
  {
    id: 'steel_katana',
    name: 'Shinobi Steel',
    description: 'Balanced twin carbon-steel blades',
    cost: 0,
    bladeColor: 0xdbe6f2,
    bladeEmissive: 0x1c2530,
    guardColor: 0xe6b53a,
    hiltColor: 0xd91a2a,
    slashColor: 0xff4b5c,
    swatchPrimary: '#cfdceb',
    swatchAccent: '#e6b53a',
  },
  {
    id: 'jade_fang',
    name: 'Jade Fang',
    description: 'Emerald spirit-forged temple blades',
    cost: 45,
    bladeColor: 0x6ef5be,
    bladeEmissive: 0x18b578,
    guardColor: 0xf5c84c,
    hiltColor: 0x124d3b,
    slashColor: 0x2ed593,
    swatchPrimary: '#2ed593',
    swatchAccent: '#f5c84c',
  },
  {
    id: 'frost_edge',
    name: 'Frost Edge',
    description: 'Glacier-tempered blades from the Frozen Fortress',
    cost: 75,
    bladeColor: 0xb8ecff,
    bladeEmissive: 0x2ea8ff,
    guardColor: 0xdcebf7,
    hiltColor: 0x1d4e78,
    slashColor: 0x56d4ff,
    swatchPrimary: '#56d4ff',
    swatchAccent: '#dcebf7',
  },
  {
    id: 'ember_dragon',
    name: 'Ember Dragon',
    description: 'Volcanic crimson-gold katanas with blazing arc',
    cost: 110,
    bladeColor: 0xff9b54,
    bladeEmissive: 0xe82a2a,
    guardColor: 0xffd15c,
    hiltColor: 0x3b1015,
    slashColor: 0xff6230,
    swatchPrimary: '#ff5c33',
    swatchAccent: '#ffd15c',
  },
];

export const TRAILS: TrailStyle[] = [
  {
    id: 'dust_classic',
    name: 'Temple Wind',
    description: 'Crisp mist & spark trail',
    cost: 0,
    color: 0xd6d1c2,
    secondaryColor: 0xffc864,
    swatchPrimary: '#d6d1c2',
    swatchAccent: '#ffc864',
  },
  {
    id: 'crimson_petals',
    name: 'Crimson Sparks',
    description: 'Blazing ember motes behind every stride',
    cost: 35,
    color: 0xff3b52,
    secondaryColor: 0xffb347,
    swatchPrimary: '#ff3b52',
    swatchAccent: '#ffb347',
  },
  {
    id: 'storm_lightning',
    name: 'Storm Current',
    description: 'Teal-cyan wind currents & electric sparks',
    cost: 65,
    color: 0x18e0d0,
    secondaryColor: 0xbefaff,
    swatchPrimary: '#18e0d0',
    swatchAccent: '#befaff',
  },
  {
    id: 'jade_spirit',
    name: 'Jade Spirit',
    description: 'Luminous temple spirit wisps',
    cost: 90,
    color: 0x2ed593,
    secondaryColor: 0xf7e17c,
    swatchPrimary: '#2ed593',
    swatchAccent: '#f7e17c',
  },
];

export const UPGRADES: UpgradeConfig[] = [
  {
    id: 'dragon_dash',
    name: 'Dragon Dash',
    description: 'Invincible smash burst duration (+0.7s per level)',
    baseCost: 40,
    costStep: 35,
    maxLevel: 5,
    swatchColor: '#ff5c33',
  },
  {
    id: 'shadow_decoy',
    name: 'Shadow Decoy',
    description: 'Start runs with an extra hit shield & faster recovery',
    baseCost: 50,
    costStep: 40,
    maxLevel: 5,
    swatchColor: '#8f3dff',
  },
  {
    id: 'coin_magnet',
    name: 'Coin Magnet',
    description: 'Wider coin pull radius & longer magnet duration',
    baseCost: 35,
    costStep: 30,
    maxLevel: 5,
    swatchColor: '#2ed593',
  },
];

export function getOutfitById(id: string): OutfitPalette {
  return OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];
}

export function getSwordById(id: string): SwordSkin {
  return SWORDS.find((s) => s.id === id) ?? SWORDS[0];
}

export function getTrailById(id: string): TrailStyle {
  return TRAILS.find((t) => t.id === id) ?? TRAILS[0];
}

export function getUpgradeCost(cfg: UpgradeConfig, currentLevel: number): number {
  return cfg.baseCost + currentLevel * cfg.costStep;
}

export function getUpgradeLevel(upgrades: Record<PowerupKind, number>, id: PowerupKind): number {
  return Math.max(0, Math.min(5, upgrades[id] ?? 0));
}
