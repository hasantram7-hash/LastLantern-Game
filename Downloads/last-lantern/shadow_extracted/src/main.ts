import { ShadowRunGame } from './game';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }
  await document.fonts.ready;
  const game = new ShadowRunGame(canvas);
  await game.init();
  const loading = document.getElementById('loading-overlay');
  if (loading) loading.style.display = 'none';
}

void bootstrap();
