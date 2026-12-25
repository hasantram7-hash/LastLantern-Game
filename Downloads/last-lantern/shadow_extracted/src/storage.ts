import { loadState, saveState, registerAutoSave } from '@pillowfort/web-kit/platform';
import { OUTFITS, SWORDS, TRAILS } from './outfits';
import type { PowerupKind, SaveData } from './types';

const STORAGE_KEY = 'shadow_run_save_v2';
const LEGACY_KEY = 'shadow_run_save_v1';

export const DEFAULT_SAVE: SaveData = {
  schemaVersion: 2,
  bestDistance: 0,
  totalCoins: 0,
  unlockedOutfits: ['indigo_default'],
  selectedOutfit: 'indigo_default',
  unlockedSwords: ['steel_katana'],
  selectedSword: 'steel_katana',
  unlockedTrails: ['dust_classic'],
  selectedTrail: 'dust_classic',
  upgrades: {
    dragon_dash: 0,
    shadow_decoy: 0,
    coin_magnet: 0,
  },
  graphicsQuality: 'high',
};

const VALID_OUTFIT_IDS = new Set(OUTFITS.map((o) => o.id));
const VALID_SWORD_IDS = new Set(SWORDS.map((s) => s.id));
const VALID_TRAIL_IDS = new Set(TRAILS.map((t) => t.id));

function cloneDefaultSave(): SaveData {
  return {
    ...DEFAULT_SAVE,
    unlockedOutfits: [...DEFAULT_SAVE.unlockedOutfits],
    unlockedSwords: [...DEFAULT_SAVE.unlockedSwords],
    unlockedTrails: [...DEFAULT_SAVE.unlockedTrails],
    upgrades: { ...DEFAULT_SAVE.upgrades },
  };
}

function hydrateSave(raw: Partial<SaveData> | null): SaveData {
  if (!raw || typeof raw !== 'object') return cloneDefaultSave();

  const unlockedOutfits = Array.isArray(raw.unlockedOutfits)
    ? Array.from(new Set(['indigo_default', ...raw.unlockedOutfits.filter((id) => VALID_OUTFIT_IDS.has(id))]))
    : ['indigo_default'];
  const selectedOutfit =
    typeof raw.selectedOutfit === 'string' && unlockedOutfits.includes(raw.selectedOutfit)
      ? raw.selectedOutfit
      : 'indigo_default';

  const unlockedSwords = Array.isArray(raw.unlockedSwords)
    ? Array.from(new Set(['steel_katana', ...raw.unlockedSwords.filter((id) => VALID_SWORD_IDS.has(id))]))
    : ['steel_katana'];
  const selectedSword =
    typeof raw.selectedSword === 'string' && unlockedSwords.includes(raw.selectedSword)
      ? raw.selectedSword
      : 'steel_katana';

  const unlockedTrails = Array.isArray(raw.unlockedTrails)
    ? Array.from(new Set(['dust_classic', ...raw.unlockedTrails.filter((id) => VALID_TRAIL_IDS.has(id))]))
    : ['dust_classic'];
  const selectedTrail =
    typeof raw.selectedTrail === 'string' && unlockedTrails.includes(raw.selectedTrail)
      ? raw.selectedTrail
      : 'dust_classic';

  const rawUp = (raw.upgrades && typeof raw.upgrades === 'object' ? raw.upgrades : {}) as Partial<
    Record<PowerupKind, number>
  >;
  const clampLv = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(5, Math.floor(v))) : 0);

  return {
    schemaVersion: 2,
    bestDistance: Number.isFinite(raw.bestDistance) && (raw.bestDistance ?? 0) >= 0 ? Math.floor(raw.bestDistance!) : 0,
    totalCoins: Number.isFinite(raw.totalCoins) && (raw.totalCoins ?? 0) >= 0 ? Math.floor(raw.totalCoins!) : 0,
    unlockedOutfits,
    selectedOutfit,
    unlockedSwords,
    selectedSword,
    unlockedTrails,
    selectedTrail,
    upgrades: {
      dragon_dash: clampLv(rawUp.dragon_dash),
      shadow_decoy: clampLv(rawUp.shadow_decoy),
      coin_magnet: clampLv(rawUp.coin_magnet),
    },
    graphicsQuality: raw.graphicsQuality === 'low' ? 'low' : 'high',
  };
}

export async function loadPlayerSave(): Promise<SaveData> {
  let raw = await loadState<Partial<SaveData> | null>(STORAGE_KEY, null);
  if (!raw) {
    // Try localStorage direct fallback or v1 migration
    try {
      const ls = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_KEY);
      if (ls) raw = JSON.parse(ls) as Partial<SaveData>;
    } catch {
      // ignore storage errors
    }
  }
  if (!raw) {
    raw = await loadState<Partial<SaveData> | null>(LEGACY_KEY, null);
  }
  return hydrateSave(raw);
}

export async function persistPlayerSave(data: SaveData): Promise<void> {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota/private mode
  }
  await saveState(STORAGE_KEY, data);
}

export function bindAutoSave(getSnapshot: () => SaveData): () => void {
  return registerAutoSave(() => ({ [STORAGE_KEY]: getSnapshot() }), { intervalMs: 12000 });
}
