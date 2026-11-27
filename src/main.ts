import './styles.css';
import { IronHorsesEngine } from './game/engine';
import { preloadStudioModels } from './game/modelRegistry';
import { FrontierHud } from './ui/hud';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root') as HTMLElement | null;

if (!canvas || !hudRoot) {
  throw new Error('Missing #game-canvas or #hud-root in DOM');
}

async function boot(): Promise<void> {
  // Preload Blender 5.0 studio `.glb` models in parallel before constructing the 3D scene
  await preloadStudioModels();

  let hud: FrontierHud | null = null;
  const engine = new IronHorsesEngine(canvas!, (snapshot) => {
    hud?.render(snapshot);
  });
  hud = new FrontierHud(hudRoot!, engine);
  hud.render(engine.getHudSnapshot());
}

void boot();
