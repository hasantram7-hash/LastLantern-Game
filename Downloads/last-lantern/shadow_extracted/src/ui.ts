import { getUpgradeCost, OUTFITS, SWORDS, TRAILS, UPGRADES } from './outfits';
import type { GameScreen, GraphicsQuality, PowerupKind, SaveData, ShopTab, WorldBiome } from './types';

export interface ShopPurchaseRequest {
  tab: ShopTab;
  id: string;
  name: string;
  cost: number;
}

interface PreviewCardItem {
  tab: ShopTab;
  id: string;
  name: string;
  desc: string;
  owned: boolean;
  equipped: boolean;
  cost: number;
  canAfford: boolean;
}

export interface UICallbacks {
  onPlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onHome: () => void;
  onToggleMute: () => boolean;
  onToggleGraphics: () => GraphicsQuality;
  onShopOpen: (open: boolean) => void;
  onShopPreviewFocus: (expanded: boolean) => void;
  onPreviewItem: (tab: ShopTab, id: string) => void;
  onEquipItem: (tab: ShopTab, id: string) => void;
  onBuyItem: (tab: ShopTab, id: string) => void;
  onAdContinue: () => void;
  onAdDouble: () => void;
}

const SWIPE_TUTORIAL_KEY = 'last_lantern_swipe_tutorial_v1';

interface TutorialStep {
  mode: 'horiz' | 'up' | 'down' | 'tap';
  title: string;
  sub: string;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  { mode: 'horiz', title: 'SWIPE LEFT / RIGHT', sub: 'Change Lane' },
  { mode: 'up', title: 'SWIPE UP', sub: 'Jump • Double Jump' },
  { mode: 'down', title: 'SWIPE DOWN', sub: 'Slide • Fast Drop' },
  { mode: 'tap', title: 'TAP', sub: 'Sword Slash' },
];

export class GameUI {
  private hud = document.getElementById('hud')!;
  private hudDist = document.getElementById('hud-dist')!;
  private hudCoins = document.getElementById('hud-coins')!;
  private hudLanternFill = document.getElementById('hud-lantern-fill')!;
  private hudMult = document.getElementById('hud-mult')!;
  private stumbleBanner = document.getElementById('stumble-banner')!;
  private traversalBanner = document.getElementById('traversal-banner')!;
  private powerupPill = document.getElementById('powerup-pill')!;
  private swipeTutorial = document.getElementById('swipe-tutorial')!;
  private tutorialIcon = document.getElementById('tutorial-icon')!;
  private tutorialTitle = document.getElementById('tutorial-title')!;
  private tutorialSub = document.getElementById('tutorial-sub')!;
  private speedFx = document.getElementById('speed-fx')!;
  private dangerFx = document.getElementById('danger-fx')!;

  private screenTitle = document.getElementById('screen-title')!;
  private titleBest = document.getElementById('title-best')!;
  private titleCoins = document.getElementById('title-coins')!;
  private btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
  private btnMuteTitle = document.getElementById('btn-mute-title') as HTMLButtonElement;
  private btnMutePause = document.getElementById('btn-mute-pause') as HTMLButtonElement;
  private btnGfxTitle = document.getElementById('btn-gfx-title') as HTMLButtonElement;
  private btnGfxPause = document.getElementById('btn-gfx-pause') as HTMLButtonElement;

  private screenPause = document.getElementById('screen-pause')!;
  private pauseWorldSub = document.getElementById('pause-world-sub')!;
  private screenGameover = document.getElementById('screen-gameover')!;
  private goReason = document.getElementById('gameover-reason')!;
  private goDist = document.getElementById('go-dist')!;
  private goBest = document.getElementById('go-best')!;
  private goCoins = document.getElementById('go-coins')!;
  private goTotalCoins = document.getElementById('go-total-coins')!;
  private newBestBadge = document.getElementById('new-best-badge')!;
  private goAdOffers = document.getElementById('go-ad-offers')!;
  private btnAdContinue = document.getElementById('btn-ad-continue') as HTMLButtonElement;
  private btnAdDouble = document.getElementById('btn-ad-double') as HTMLButtonElement;

  private screenShop = document.getElementById('screen-shop')!;
  private shopDrawer = document.getElementById('shop-drawer')!;
  private shopPreviewBar = document.getElementById('shop-preview-bar')!;
  private previewBarName = document.getElementById('preview-bar-name')!;
  private previewBarBadge = document.getElementById('preview-bar-badge')!;
  private previewBarDesc = document.getElementById('preview-bar-desc')!;
  private btnPreviewBack = document.getElementById('btn-preview-back') as HTMLButtonElement;
  private btnPreviewAction = document.getElementById('btn-preview-action') as HTMLButtonElement;
  private shopCoins = document.getElementById('shop-coins')!;
  private shopList = document.getElementById('shop-list')!;
  private shopPreviewLabel = document.getElementById('shop-preview-label')!;
  private shopTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.shop-tab'));

  private shopConfirm = document.getElementById('shop-confirm')!;
  private confirmText = document.getElementById('confirm-text')!;
  private pendingPurchase: ShopPurchaseRequest | null = null;

  private shopReturnScreen: GameScreen = 'title';
  private activeTab: ShopTab = 'outfits';
  private previewedId: string | null = null;
  private previewFocusItem: { tab: ShopTab; id: string } | null = null;
  private outfitThumbnails: Record<string, string> = {};
  private latestSave: SaveData | null = null;
  private tutorialTimers: number[] = [];

  constructor(private cb: UICallbacks) {
    this.btnPlay.addEventListener('click', () => this.cb.onPlay());
    const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
    btnPause.addEventListener('click', () => {
      btnPause.blur();
      this.cb.onPause();
    });
    document.getElementById('btn-resume')!.addEventListener('click', () => this.cb.onResume());
    document.getElementById('btn-restart-pause')!.addEventListener('click', () => this.cb.onRestart());
    document.getElementById('btn-home-pause')!.addEventListener('click', () => this.cb.onHome());
    document.getElementById('btn-retry')!.addEventListener('click', () => this.cb.onRestart());
    document.getElementById('btn-home-go')!.addEventListener('click', () => this.cb.onHome());
    this.btnAdContinue.addEventListener('click', () => this.cb.onAdContinue());
    this.btnAdDouble.addEventListener('click', () => this.cb.onAdDouble());

    document.getElementById('btn-shop-title')!.addEventListener('click', () => this.openShop('title'));
    document.getElementById('btn-shop-go')!.addEventListener('click', () => this.openShop('gameover'));
    document.getElementById('btn-shop-close')!.addEventListener('click', () => this.closeShop());
    this.btnPreviewBack.addEventListener('click', () => this.exitPreviewFocus());

    for (const btn of this.shopTabs) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as ShopTab;
        if (!tab) return;
        this.activeTab = tab;
        this.previewedId = null;
        this.exitPreviewFocus(false);
        for (const t of this.shopTabs) t.classList.toggle('active', t === btn);
        if (this.latestSave) this.renderShop(this.latestSave);
      });
    }

    document.getElementById('btn-confirm-cancel')!.addEventListener('click', () => {
      this.pendingPurchase = null;
      this.shopConfirm.classList.add('hidden');
    });
    document.getElementById('btn-confirm-ok')!.addEventListener('click', () => {
      const req = this.pendingPurchase;
      this.pendingPurchase = null;
      this.shopConfirm.classList.add('hidden');
      if (req) this.cb.onBuyItem(req.tab, req.id);
    });

    const handleMute = (e: Event) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      const muted = this.cb.onToggleMute();
      this.updateMuteLabel(muted);
    };
    this.btnMuteTitle.addEventListener('click', handleMute);
    this.btnMutePause.addEventListener('click', handleMute);

    const handleGfx = (e: Event) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      const quality = this.cb.onToggleGraphics();
      this.updateGraphicsLabel(quality);
    };
    this.btnGfxTitle.addEventListener('click', handleGfx);
    this.btnGfxPause.addEventListener('click', handleGfx);
  }

  private hasSeenSwipeTutorial(): boolean {
    try {
      return window.localStorage.getItem(SWIPE_TUTORIAL_KEY) === '1';
    } catch {
      return false;
    }
  }

  private markSwipeTutorialSeen(): void {
    try {
      window.localStorage.setItem(SWIPE_TUTORIAL_KEY, '1');
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  showSwipeTutorialIfFirstRun(): void {
    if (this.hasSeenSwipeTutorial()) {
      this.hideSwipeTutorial();
      return;
    }
    this.markSwipeTutorialSeen();
    this.clearTutorialTimers();

    const stepMs = 1400;
    this.swipeTutorial.classList.remove('hidden', 'fade-out');

    TUTORIAL_STEPS.forEach((step, idx) => {
      const applyStep = () => {
        this.tutorialIcon.className = `tutorial-icon mode-${step.mode}`;
        this.tutorialTitle.textContent = step.title;
        this.tutorialSub.textContent = step.sub;
      };
      if (idx === 0) {
        applyStep();
      } else {
        this.tutorialTimers.push(window.setTimeout(applyStep, idx * stepMs));
      }
    });

    const totalMs = TUTORIAL_STEPS.length * stepMs;
    this.tutorialTimers.push(
      window.setTimeout(() => {
        this.swipeTutorial.classList.add('fade-out');
      }, totalMs),
    );
    this.tutorialTimers.push(
      window.setTimeout(() => {
        this.swipeTutorial.classList.add('hidden');
        this.swipeTutorial.classList.remove('fade-out');
      }, totalMs + 420),
    );
  }

  hideSwipeTutorial(): void {
    this.clearTutorialTimers();
    this.swipeTutorial.classList.add('hidden');
    this.swipeTutorial.classList.remove('fade-out');
  }

  private clearTutorialTimers(): void {
    for (const id of this.tutorialTimers) {
      window.clearTimeout(id);
    }
    this.tutorialTimers.length = 0;
  }

  setOutfitThumbnails(thumbs: Record<string, string>): void {
    this.outfitThumbnails = { ...thumbs };
    if (this.latestSave && !this.screenShop.classList.contains('hidden')) {
      this.renderShop(this.latestSave);
    }
  }

  setReady(): void {
    this.btnPlay.disabled = false;
    this.btnPlay.textContent = 'PLAY';
    this.btnPlay.setAttribute('data-gate', 'ready');
  }

  updateMuteLabel(muted: boolean): void {
    const label = muted ? 'Sound: OFF' : 'Sound: ON';
    this.btnMuteTitle.textContent = label;
    this.btnMutePause.textContent = label;
  }

  updateGraphicsLabel(quality: GraphicsQuality): void {
    const label = quality === 'high' ? 'Graphics: High' : 'Graphics: Low';
    this.btnGfxTitle.textContent = label;
    this.btnGfxPause.textContent = label;
  }

  setScreen(screen: GameScreen, save: SaveData, biome: WorldBiome = 'bamboo'): void {
    this.latestSave = save;
    this.screenTitle.classList.toggle('hidden', screen !== 'title');
    this.hud.classList.toggle('hidden', screen !== 'playing');
    this.screenPause.classList.toggle('hidden', screen !== 'paused');
    this.screenGameover.classList.toggle('hidden', screen !== 'gameover');
    this.screenShop.classList.add('hidden');
    this.shopConfirm.classList.add('hidden');
    this.exitPreviewFocus(false);

    if (screen !== 'playing') {
      this.hideSwipeTutorial();
    }

    if (screen === 'title') {
      this.titleBest.textContent = `BEST ${save.bestDistance} m`;
      this.titleCoins.textContent = `${save.totalCoins}`;
      this.speedFx.style.opacity = '0';
      this.dangerFx.style.opacity = '0';
    } else if (screen === 'paused') {
      const worldTitles: Record<WorldBiome, string> = {
        bamboo: 'Ancient Bamboo Temple',
        frozen: 'Frozen Fortress',
        lava: 'Lava Caves',
        moonlit: 'Moonlit Village',
      };
      this.pauseWorldSub.textContent = worldTitles[biome];
    } else if (screen === 'gameover') {
      this.speedFx.style.opacity = '0';
      this.dangerFx.style.opacity = '0';
    }
  }

  updateHud(
    distance: number,
    coins: number,
    demonSurgeTimer: number,
    speed: number,
    bannerText: string | null,
    bannerTheme: 'default' | WorldBiome,
    powerupText: string | null,
    lanternFlame = 0.85,
    scoreMult = 1,
  ): void {
    this.hudDist.textContent = `${distance} m`;
    this.hudCoins.textContent = `${coins}`;

    const fillPct = Math.round(Math.max(0, Math.min(1, lanternFlame)) * 100);
    this.hudLanternFill.style.width = `${fillPct}%`;
    this.hudLanternFill.style.background =
      lanternFlame >= 0.72
        ? 'linear-gradient(90deg, #ffb84d, #fff099)'
        : lanternFlame >= 0.4
          ? 'linear-gradient(90deg, #e86a2c, #ffd66b)'
          : 'linear-gradient(90deg, #8c2620, #d95232)';

    this.hudMult.textContent = `x${scoreMult}`;
    this.hudMult.style.color = scoreMult >= 3 ? '#fff099' : scoreMult === 2 ? '#f5b942' : '#a6b4c8';

    const surgeActive = demonSurgeTimer > 0;
    this.stumbleBanner.classList.toggle('hidden', !surgeActive);

    if (bannerText) {
      this.traversalBanner.textContent = bannerText;
      this.traversalBanner.classList.toggle('frozen', bannerTheme === 'frozen');
      this.traversalBanner.classList.toggle('lava', bannerTheme === 'lava');
      this.traversalBanner.classList.toggle('moonlit', bannerTheme === 'moonlit');
      this.traversalBanner.classList.remove('hidden');
    } else {
      this.traversalBanner.classList.add('hidden');
    }

    if (powerupText) {
      this.powerupPill.textContent = powerupText;
      this.powerupPill.classList.remove('hidden');
    } else {
      this.powerupPill.classList.add('hidden');
    }

    const speedAlpha = Math.max(0, Math.min(1, (speed - 19) / 11));
    this.speedFx.style.opacity = speedAlpha.toFixed(2);

    // Vivid pulsing red edge glow specifically for the 2-second stumble surge
    if (surgeActive) {
      const fadeOut = Math.min(1, demonSurgeTimer / 0.45);
      const pulse = 0.65 + Math.sin(performance.now() * 0.018) * 0.25;
      this.dangerFx.style.opacity = (pulse * fadeOut).toFixed(2);
    } else {
      this.dangerFx.style.opacity = '0';
    }
  }

  showGameOver(
    distance: number,
    runCoins: number,
    save: SaveData,
    isNewBest: boolean,
    reason: string,
  ): void {
    this.goDist.textContent = `${distance} m`;
    this.goBest.textContent = `${save.bestDistance} m`;
    this.goCoins.textContent = `+${runCoins}`;
    this.goTotalCoins.textContent = `${save.totalCoins}`;
    this.goReason.textContent = reason;
    this.newBestBadge.classList.toggle('hidden', !isNewBest);
  }

  setGameOverAdOffers(canContinue: boolean, canDouble: boolean, runCoins: number): void {
    const showDouble = canDouble && runCoins > 0;
    this.btnAdContinue.classList.toggle('hidden', !canContinue);
    this.btnAdDouble.classList.toggle('hidden', !showDouble);
    if (showDouble) {
      this.btnAdDouble.textContent = `Watch Ad • Double Coins (+${runCoins})`;
    }
    this.goAdOffers.classList.toggle('hidden', !canContinue && !showDouble);
  }

  private openShop(from: GameScreen): void {
    this.shopReturnScreen = from;
    this.previewFocusItem = null;
    this.shopDrawer.classList.remove('hidden');
    this.shopPreviewBar.classList.add('hidden');
    this.screenTitle.classList.add('hidden');
    this.screenGameover.classList.add('hidden');
    this.screenShop.classList.remove('hidden');
    this.cb.onShopPreviewFocus(false);
    this.cb.onShopOpen(true);
    if (this.latestSave) this.renderShop(this.latestSave);
  }

  private closeShop(): void {
    this.screenShop.classList.add('hidden');
    this.shopConfirm.classList.add('hidden');
    this.pendingPurchase = null;
    this.previewedId = null;
    this.exitPreviewFocus(false);
    this.cb.onShopOpen(false);
    if (this.shopReturnScreen === 'title') {
      this.screenTitle.classList.remove('hidden');
    } else if (this.shopReturnScreen === 'gameover') {
      this.screenGameover.classList.remove('hidden');
    }
  }

  private enterPreviewFocus(tab: ShopTab, id: string): void {
    this.previewedId = id;
    this.previewFocusItem = { tab, id };
    this.cb.onPreviewItem(tab, id);
    this.cb.onShopPreviewFocus(true);
    this.shopDrawer.classList.add('hidden');
    this.shopPreviewBar.classList.remove('hidden');
    if (this.latestSave) this.renderPreviewBar(this.latestSave);
  }

  private exitPreviewFocus(notify = true): void {
    this.previewFocusItem = null;
    this.shopDrawer.classList.remove('hidden');
    this.shopPreviewBar.classList.add('hidden');
    if (notify) this.cb.onShopPreviewFocus(false);
  }

  private resolvePreviewCardItem(save: SaveData, tab: ShopTab, id: string): PreviewCardItem | null {
    if (tab === 'outfits') {
      const item = OUTFITS.find((o) => o.id === id);
      if (!item) return null;
      return {
        tab,
        id: item.id,
        name: item.name,
        desc: item.description,
        owned: save.unlockedOutfits.includes(item.id),
        equipped: save.selectedOutfit === item.id,
        cost: item.cost,
        canAfford: save.totalCoins >= item.cost,
      };
    }
    if (tab === 'swords') {
      const item = SWORDS.find((s) => s.id === id);
      if (!item) return null;
      return {
        tab,
        id: item.id,
        name: item.name,
        desc: item.description,
        owned: save.unlockedSwords.includes(item.id),
        equipped: save.selectedSword === item.id,
        cost: item.cost,
        canAfford: save.totalCoins >= item.cost,
      };
    }
    if (tab === 'trails') {
      const item = TRAILS.find((t) => t.id === id);
      if (!item) return null;
      return {
        tab,
        id: item.id,
        name: item.name,
        desc: item.description,
        owned: save.unlockedTrails.includes(item.id),
        equipped: save.selectedTrail === item.id,
        cost: item.cost,
        canAfford: save.totalCoins >= item.cost,
      };
    }
    return null;
  }

  private renderPreviewBar(save: SaveData): void {
    if (!this.previewFocusItem) return;
    const item = this.resolvePreviewCardItem(save, this.previewFocusItem.tab, this.previewFocusItem.id);
    if (!item) {
      this.exitPreviewFocus();
      return;
    }

    this.shopPreviewLabel.textContent = `3D Preview • ${item.name}`;
    this.previewBarName.textContent = item.name;
    this.previewBarDesc.textContent = item.desc;
    this.previewBarBadge.className = `status-pill ${item.equipped ? 'equipped' : item.owned ? 'owned' : 'locked'}`;
    this.previewBarBadge.textContent = item.equipped ? 'Equipped' : item.owned ? 'Owned' : 'Locked';

    this.btnPreviewBack.textContent =
      item.tab === 'outfits' ? 'All Outfits' : item.tab === 'swords' ? 'All Swords' : 'All Trails';

    const btn = this.btnPreviewAction;
    btn.onclick = null;
    if (item.equipped) {
      btn.className = 'outfit-btn equipped-btn';
      btn.textContent = 'Equipped';
      btn.disabled = true;
    } else if (item.owned) {
      btn.className = 'outfit-btn';
      btn.textContent = 'Equip';
      btn.disabled = false;
      btn.onclick = () => this.cb.onEquipItem(item.tab, item.id);
    } else {
      btn.className = 'outfit-btn buy';
      btn.textContent = `Buy • ${item.cost} Jade`;
      btn.disabled = !item.canAfford;
      btn.onclick = () =>
        this.askConfirmation({ tab: item.tab, id: item.id, name: item.name, cost: item.cost });
    }
  }

  private askConfirmation(req: ShopPurchaseRequest): void {
    this.pendingPurchase = req;
    this.confirmText.textContent = `Purchase ${req.name} for ${req.cost} Jade coins?`;
    this.shopConfirm.classList.remove('hidden');
  }

  renderShop(save: SaveData): void {
    this.latestSave = save;
    this.shopCoins.textContent = `${save.totalCoins}`;
    this.titleCoins.textContent = `${save.totalCoins}`;
    this.goTotalCoins.textContent = `${save.totalCoins}`;
    this.shopList.innerHTML = '';

    if (this.activeTab === 'outfits') {
      this.shopPreviewLabel.textContent = 'Tap any outfit for large 3D preview';
      for (const item of OUTFITS) {
        const owned = save.unlockedOutfits.includes(item.id);
        const equipped = save.selectedOutfit === item.id;
        this.appendShopRow({
          tab: 'outfits',
          id: item.id,
          name: item.name,
          desc: item.description,
          swatchA: item.swatchPrimary,
          swatchB: item.swatchScarf,
          thumbUrl: this.outfitThumbnails[item.id],
          owned,
          equipped,
          cost: item.cost,
          canAfford: save.totalCoins >= item.cost,
        });
      }
    } else if (this.activeTab === 'swords') {
      this.shopPreviewLabel.textContent = 'Tap any sword for large 3D preview';
      for (const item of SWORDS) {
        const owned = save.unlockedSwords.includes(item.id);
        const equipped = save.selectedSword === item.id;
        this.appendShopRow({
          tab: 'swords',
          id: item.id,
          name: item.name,
          desc: item.description,
          swatchA: item.swatchPrimary,
          swatchB: item.swatchAccent,
          owned,
          equipped,
          cost: item.cost,
          canAfford: save.totalCoins >= item.cost,
        });
      }
    } else if (this.activeTab === 'trails') {
      this.shopPreviewLabel.textContent = 'Tap any trail for large 3D preview';
      for (const item of TRAILS) {
        const owned = save.unlockedTrails.includes(item.id);
        const equipped = save.selectedTrail === item.id;
        this.appendShopRow({
          tab: 'trails',
          id: item.id,
          name: item.name,
          desc: item.description,
          swatchA: item.swatchPrimary,
          swatchB: item.swatchAccent,
          owned,
          equipped,
          cost: item.cost,
          canAfford: save.totalCoins >= item.cost,
        });
      }
    } else {
      this.shopPreviewLabel.textContent = 'Power-Up Upgrades • Coins Only';
      for (const up of UPGRADES) {
        const lv = save.upgrades[up.id as PowerupKind] ?? 0;
        const maxed = lv >= up.maxLevel;
        const cost = getUpgradeCost(up, lv);
        const row = document.createElement('div');
        row.className = `outfit-row${maxed ? ' equipped' : ''}`;

        const info = document.createElement('div');
        info.className = 'outfit-info';
        const swatch = document.createElement('div');
        swatch.className = 'swatch-pair';
        swatch.style.background = up.swatchColor;
        const textWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'outfit-name';
        nameEl.textContent = `${up.name} (Lv ${lv}/${up.maxLevel})`;
        const descEl = document.createElement('div');
        descEl.className = 'outfit-desc';
        descEl.textContent = up.description;
        textWrap.append(nameEl, descEl);
        info.append(swatch, textWrap);

        const btn = document.createElement('button');
        if (maxed) {
          btn.className = 'outfit-btn equipped-btn';
          btn.textContent = 'MAXED';
          btn.disabled = true;
        } else {
          btn.className = 'outfit-btn buy';
          btn.textContent = `${cost} Jade`;
          btn.disabled = save.totalCoins < cost;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.askConfirmation({
              tab: 'upgrades',
              id: up.id,
              name: `${up.name} Lv ${lv + 1}`,
              cost,
            });
          });
        }
        row.append(info, btn);
        this.shopList.appendChild(row);
      }
    }

    if (this.previewFocusItem) {
      this.renderPreviewBar(save);
    }
  }

  private appendShopRow(opts: {
    tab: ShopTab;
    id: string;
    name: string;
    desc: string;
    swatchA: string;
    swatchB: string;
    thumbUrl?: string;
    owned: boolean;
    equipped: boolean;
    cost: number;
    canAfford: boolean;
  }): void {
    const row = document.createElement('div');
    row.className = `outfit-row${opts.equipped ? ' equipped' : ''}${this.previewedId === opts.id ? ' previewing' : ''}`;
    row.dataset.itemId = opts.id;
    row.addEventListener('click', () => {
      this.enterPreviewFocus(opts.tab, opts.id);
    });

    const info = document.createElement('div');
    info.className = 'outfit-info';

    if (opts.thumbUrl) {
      const img = document.createElement('img');
      img.className = 'outfit-thumb';
      img.src = opts.thumbUrl;
      img.alt = `${opts.name} 3D preview`;
      info.appendChild(img);
    } else {
      const swatch = document.createElement('div');
      swatch.className = 'swatch-pair';
      swatch.style.background = opts.swatchA;
      const dot = document.createElement('div');
      dot.className = 'swatch-scarf';
      dot.style.background = opts.swatchB;
      swatch.appendChild(dot);
      info.appendChild(swatch);
    }

    const textWrap = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'outfit-name';
    nameEl.textContent = opts.name;

    const badge = document.createElement('span');
    badge.className = `status-pill ${opts.equipped ? 'equipped' : opts.owned ? 'owned' : 'locked'}`;
    badge.textContent = opts.equipped ? 'Equipped' : opts.owned ? 'Owned' : 'Locked';
    nameEl.appendChild(badge);

    const descEl = document.createElement('div');
    descEl.className = 'outfit-desc';
    descEl.textContent = opts.desc;
    textWrap.append(nameEl, descEl);
    info.appendChild(textWrap);

    const btn = document.createElement('button');
    if (opts.equipped) {
      btn.className = 'outfit-btn equipped-btn';
      btn.textContent = 'Equipped';
      btn.disabled = true;
    } else if (opts.owned) {
      btn.className = 'outfit-btn';
      btn.textContent = 'Equip';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onEquipItem(opts.tab, opts.id);
      });
    } else {
      btn.className = 'outfit-btn buy';
      btn.textContent = `${opts.cost} Jade`;
      btn.disabled = !opts.canAfford;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.previewedId = opts.id;
        this.cb.onPreviewItem(opts.tab, opts.id);
        this.askConfirmation({ tab: opts.tab, id: opts.id, name: opts.name, cost: opts.cost });
      });
    }

    row.append(info, btn);
    this.shopList.appendChild(row);
  }
}
