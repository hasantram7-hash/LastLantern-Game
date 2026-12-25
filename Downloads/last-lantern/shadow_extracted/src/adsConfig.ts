/**
 * Google AdMob configuration for Android export via Capacitor + @capacitor-community/admob.
 * Keep ADMOB_TEST_MODE = true during development/testing; switch to false only for production release builds.
 */
export const ADMOB_TEST_MODE = false;

export const ADMOB_CONFIG = {
  test: {
    rewardedAdUnitId: 'ca-app-pub-3940256099942544/5224354917',
  },
  release: {
    androidAppId: 'ca-app-pub-1352153538954102~2384550673',
    rewardedAdUnitId: 'ca-app-pub-1352153538954102/3559554050',
  },
} as const;

export function getActiveRewardedAdUnitId(): string {
  return ADMOB_TEST_MODE
    ? ADMOB_CONFIG.test.rewardedAdUnitId
    : ADMOB_CONFIG.release.rewardedAdUnitId;
}
