import { ADMOB_TEST_MODE, getActiveRewardedAdUnitId } from './adsConfig';

interface PluginListenerHandle {
  remove: () => Promise<void>;
}

interface CapacitorAdMobPlugin {
  initialize(opts?: {
    requestTrackingAuthorization?: boolean;
    testingDevices?: string[];
    initializeForTesting?: boolean;
  }): Promise<void>;
  prepareRewardVideoAd(opts: {
    adId: string;
    isTesting?: boolean;
  }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
  addListener(
    eventName: string,
    listenerFunc: (info?: unknown) => void,
  ): Promise<PluginListenerHandle> | PluginListenerHandle;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AdMob?: CapacitorAdMobPlugin;
  };
}

export interface RewardedAdHooks {
  onBeforeShow: () => void;
  onAfterClose: () => void;
}

/**
 * Capacitor + @capacitor-community/admob rewarded ads manager.
 * - Strictly native-only: on web previews (no native AdMob plugin), ads are never simulated
 *   and isRewardedReady() always returns false so offer buttons stay hidden.
 * - Handles all load/show failures gracefully without freezing gameplay.
 */
export class RewardedAdsManager {
  private plugin: CapacitorAdMobPlugin | null = null;
  private initialized = false;
  private ready = false;
  private loading = false;
  private showing = false;
  private lastFailedAt = 0;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    if (!cap?.isNativePlatform?.() || !cap.Plugins?.AdMob) {
      this.plugin = null;
      this.ready = false;
      return;
    }

    this.plugin = cap.Plugins.AdMob;
    try {
      await this.plugin.initialize({
        initializeForTesting: ADMOB_TEST_MODE,
      });
      await this.preloadRewarded();
    } catch {
      this.ready = false;
    }
  }

  isRewardedReady(): boolean {
    return this.plugin !== null && this.ready && !this.showing;
  }

  async preloadRewarded(): Promise<void> {
    if (!this.plugin || this.loading || this.ready || this.showing) return;
    if (Date.now() - this.lastFailedAt < 8000) return;

    this.loading = true;
    try {
      await this.plugin.prepareRewardVideoAd({
        adId: getActiveRewardedAdUnitId(),
        isTesting: ADMOB_TEST_MODE,
      });
      this.ready = true;
    } catch {
      this.ready = false;
      this.lastFailedAt = Date.now();
    } finally {
      this.loading = false;
    }
  }

  /**
   * Displays a rewarded ad and resolves true ONLY if AdMob confirms the reward was fully earned.
   */
  async showRewardedAd(hooks: RewardedAdHooks): Promise<boolean> {
    if (!this.isRewardedReady() || !this.plugin) {
      return false;
    }

    this.showing = true;
    this.ready = false;
    let earned = false;
    const handles: PluginListenerHandle[] = [];

    const addSafeListener = async (event: string, cb: () => void) => {
      if (!this.plugin?.addListener) return;
      try {
        const h = await this.plugin.addListener(event, cb);
        if (h) handles.push(h);
      } catch {
        // Ignore listener registration errors
      }
    };

    hooks.onBeforeShow();
    try {
      await addSafeListener('onRewardedVideoAdReward', () => {
        earned = true;
      });
      // Also listen to alternate event name used across @capacitor-community/admob versions
      await addSafeListener('rewardedVideoAdRewarded', () => {
        earned = true;
      });

      const result = await this.plugin.showRewardVideoAd();
      // In @capacitor-community/admob v5+, showRewardVideoAd resolves with { type, amount } once earned
      if (
        result &&
        typeof result === 'object' &&
        'amount' in result &&
        typeof (result as { amount?: unknown }).amount === 'number' &&
        ((result as { amount: number }).amount > 0)
      ) {
        earned = true;
      }
      return earned;
    } catch {
      this.lastFailedAt = Date.now();
      return false;
    } finally {
      for (const h of handles) {
        try {
          await h.remove();
        } catch {
          // ignore
        }
      }
      this.showing = false;
      hooks.onAfterClose();
      void this.preloadRewarded();
    }
  }
}
