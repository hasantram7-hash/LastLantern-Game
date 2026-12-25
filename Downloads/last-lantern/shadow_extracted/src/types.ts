export type GameScreen = 'title' | 'playing' | 'paused' | 'gameover';

export type LaneIndex = -1 | 0 | 1;

export type WorldBiome = 'bamboo' | 'frozen' | 'lava' | 'moonlit';

export type GraphicsQuality = 'low' | 'high';

export type ShopTab = 'outfits' | 'swords' | 'trails' | 'upgrades';

export type PowerupKind = 'dragon_dash' | 'shadow_decoy' | 'coin_magnet';

export type ObstacleKind =
  | 'fallen_log'
  | 'low_beam'
  | 'shoji_gate'
  | 'spike_trap'
  | 'snow_boulder'
  | 'fire_jet'
  | 'bridge_gap';

export type InputAction = 'left' | 'right' | 'jump' | 'slide' | 'slash' | 'pause';

export interface OutfitPalette {
  id: string;
  name: string;
  description: string;
  cost: number;
  primary: number;
  accent: number;
  scarf: number;
  mask: number;
  eyeGlow: number;
  hair: number;
  hairStreak: number;
  uniform: number;
  hasStormCloak?: boolean;
  cloakColor?: number;
  haoriPattern?: 'none' | 'mountain_gold';
  swatchPrimary: string;
  swatchScarf: string;
}

export interface SwordSkin {
  id: string;
  name: string;
  description: string;
  cost: number;
  bladeColor: number;
  bladeEmissive: number;
  guardColor: number;
  hiltColor: number;
  slashColor: number;
  swatchPrimary: string;
  swatchAccent: string;
}

export interface TrailStyle {
  id: string;
  name: string;
  description: string;
  cost: number;
  color: number;
  secondaryColor: number;
  swatchPrimary: string;
  swatchAccent: string;
}

export interface UpgradeConfig {
  id: PowerupKind;
  name: string;
  description: string;
  baseCost: number;
  costStep: number;
  maxLevel: number;
  swatchColor: string;
}

export interface SaveData {
  schemaVersion: number;
  bestDistance: number;
  totalCoins: number;
  unlockedOutfits: string[];
  selectedOutfit: string;
  unlockedSwords: string[];
  selectedSword: string;
  unlockedTrails: string[];
  selectedTrail: string;
  upgrades: Record<PowerupKind, number>;
  graphicsQuality: GraphicsQuality;
}

export interface GameStateSnapshot {
  screen: GameScreen;
  score: number;
  distance: number;
  coins: number;
  totalCoins: number;
  bestDistance: number;
  lives: number;
  stumbled: boolean;
  demonSurgeActive: boolean;
  speed: number;
  biome: WorldBiome;
  graphicsQuality: GraphicsQuality;
  selectedOutfit: string;
  selectedSword: string;
  selectedTrail: string;
  traversal: 'normal' | 'zipline' | 'wallrun';
  pendingTurn: 'left' | 'right' | null;
  player: {
    lane: LaneIndex;
    x: number;
    y: number;
    z: number;
    isJumping: boolean;
    jumpCount: number;
    isSliding: boolean;
    isSlashing: boolean;
  };
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startRun(): void;
  triggerAction(action: InputAction): void;
  addCoins(amount: number): void;
  triggerStumble(): void;
  setDistance(meters: number): void;
  triggerZipline?(): void;
  setGraphicsQuality?(quality: GraphicsQuality): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
