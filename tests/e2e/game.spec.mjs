import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_DIR = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.E2E_PORT || 8798);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SHOTS_DIR = process.env.E2E_SHOTS_DIR || '';

function findChromeBinary() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const entries = fs
      .readdirSync(cacheDir)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of entries) {
      const cand = path.join(cacheDir, dir, 'chrome-linux64', 'chrome');
      if (fs.existsSync(cand)) return cand;
      const cand2 = path.join(cacheDir, dir, 'chrome-linux', 'chrome');
      if (fs.existsSync(cand2)) return cand2;
    }
  }
  for (const sysPath of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (fs.existsSync(sysPath)) return sysPath;
  }
  return undefined;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error('Server failed to become healthy within timeout');
}

async function maybeShot(page, name) {
  if (!SHOTS_DIR) return;
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, name) });
}

async function main() {
  const chromePath = findChromeBinary();
  const server = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: REPO_DIR,
    env: { ...process.env, PORT: String(PORT) },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browser;
  const results = [];
  try {
    const health = await waitForHealth();
    assert(health.ok === true, 'Health check failed');
    results.push({ scenario: 'Server startup & /api/health', status: 'PASS' });

    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
      ],
    });

    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page1 = await ctx1.newPage();
    const errors = [];
    const failedAssets = [];
    page1.on('pageerror', (e) => errors.push(e.message));
    page1.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page1.on('response', (res) => {
      if (res.status() >= 400) failedAssets.push(`${res.status()} ${res.url()}`);
    });

    // 1. Spawn, Blender `.glb` studio model load, Solid Hitboxes & WebSocket connection
    await page1.goto(`${BASE_URL}/?room=E2EROOM&name=MIKE`, { waitUntil: 'domcontentloaded' });
    await page1.waitForFunction(
      () => window.__IRON_HORSES__ && window.__IRON_HORSES__.getSnapshot().netStatus === 'connected',
      null,
      { timeout: 12000, polling: 200 },
    );
    await page1.waitForTimeout(700);
    const bootCheck = await page1.evaluate(() => ({
      snap: window.__IRON_HORSES__.getSnapshot(),
      hasStudioModels: window.__IRON_HORSES__.hasStudioModels(),
      colliderCount: window.__IRON_HORSES__.getColliderCount(),
    }));
    const snapA = bootCheck.snap;
    assert(bootCheck.hasStudioModels === true, 'Expected all 11 Blender studio .glb models to load');
    assert(
      bootCheck.colliderCount > 320,
      `Expected > 320 solid world colliders in Redrock Valley, got ${bootCheck.colliderCount}`,
    );
    assert(snapA.mode === 'mounted', 'Expected player to start mounted on BLUEY on the Redrock Valley trail');
    assert(snapA.stable.length === 1 && snapA.stable[0].name === 'BLUEY', 'Missing starter BLUEY');
    assert(snapA.coalVeinsAvailable === 6, `Expected 6 coal veins, got ${snapA.coalVeinsAvailable}`);
    assert(snapA.compassPips.length >= 5, `Expected horizon compass pips, got ${snapA.compassPips.length}`);
    await maybeShot(page1, '01-redrock-valley-spawn.png');
    results.push({ scenario: 'Spawn mounted, 11 Blender BVH-AO GLBs, compass & WebSocket', status: 'PASS' });

    // 1a. Tactile Locomotive Physics: Boiler Pressure + Powerslide Drift
    await page1.keyboard.down('KeyW');
    await page1.waitForFunction(
      () => {
        const s = window.__IRON_HORSES__.getSnapshot();
        return s.boilerPressure > 52 && s.speedKmh > 30;
      },
      null,
      { timeout: 16000, polling: 120 },
    );
    await page1.keyboard.down('ShiftLeft');
    await page1.keyboard.down('KeyD');
    await page1.waitForFunction(() => window.__IRON_HORSES__.getSnapshot().drifting === true, null, {
      timeout: 8000,
      polling: 80,
    });
    const driftSnap = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    await page1.keyboard.up('KeyD');
    await page1.keyboard.up('ShiftLeft');
    await page1.keyboard.up('KeyW');
    assert(
      driftSnap.boilerPressure > 52,
      `Expected boilerPressure > 52 under throttle, got ${driftSnap.boilerPressure}`,
    );
    assert(driftSnap.drifting === true, 'Expected Shift+steer at speed to engage Powerslide Drift');
    results.push({ scenario: 'Live boiler pressure & powerslide drift physics', status: 'PASS' });

    // 1b. Solid Hitbox Verification: walking into the Ranch Barn wall MUST be blocked!
    await page1.evaluate(() => {
      window.__IRON_HORSES__.setCameraMode('topdown');
      // Barn center is (-22 - 30 = -52, 134 + 4 = 138), halfW=6.75 -> east wall at x=-45.25
      window.__IRON_HORSES__.teleportForTest(-43.8, 138, -Math.PI / 2, false);
    });
    await page1.waitForTimeout(300);
    await page1.keyboard.down('KeyA'); // In topdown camera, KeyA walks straight West (-X) into barn wall!
    await page1.waitForTimeout(800);
    await page1.keyboard.up('KeyA');
    const afterBarnBump = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot().coords);
    assert(
      afterBarnBump.x >= -46,
      `Expected Ranch Barn solid hitbox to block cowboy outside x=-45.25, got x=${afterBarnBump.x}`,
    );
    await page1.evaluate(() => {
      window.__IRON_HORSES__.setCameraMode('auto');
      window.__IRON_HORSES__.warpToLandmark('prairie');
    });
    await page1.waitForTimeout(250);
    results.push({ scenario: 'Solid hitbox blocks walking through Ranch Barn wall', status: 'PASS' });

    // 2. Mounted Skill-Shot Lasso Chase & Taming a Wild 4-4-0!
    await page1.evaluate(() => {
      const w = window.__IRON_HORSES__.getWildTrains().find((t) => t.breed === 'classic');
      if (w) window.__IRON_HORSES__.teleportForTest(w.x + 12, w.z + 10, 0, true);
    });
    await page1.waitForTimeout(250);
    await page1.keyboard.down('Space');
    await page1.waitForTimeout(380);
    const windingSnap = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(
      windingSnap.lasso.windingUp === true,
      'Expected mounted Space hold near wild train to wind skill-shot lasso',
    );
    await page1.keyboard.up('Space');
    await page1.waitForTimeout(300);

    const roped = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(roped.lasso.active === true, 'Expected mounted lasso active after skill-shot release');
    await maybeShot(page1, '02-mounted-rodeo.png');

    for (let i = 0; i < 36; i++) {
      const s = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
      if (s.stable.length >= 2) break;
      if (s.lasso.phase === 'cooling') {
        await page1.keyboard.press('Space');
      }
      await page1.waitForTimeout(160);
    }
    const postTame = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(
      postTame.stable.length === 2 && postTame.gold >= 250,
      `Expected 2 trains & >=$250, got ${postTame.stable.length} / $${postTame.gold}`,
    );
    results.push({ scenario: 'Mounted skill-shot lasso & tame wild 4-4-0', status: 'PASS' });

    // 3. Coal & Water survival (via Valley Map modal!) + Camera-Relative WASD regression check!
    await page1.evaluate(() => {
      window.__IRON_HORSES__.selectMount(0);
      window.__IRON_HORSES__.drainBoilerForTest();
    });
    await page1.click('[data-open-modal="map"]');
    await page1.waitForSelector('[data-warp="river"]', { timeout: 5000 });
    await page1.click('[data-warp="river"]');
    await page1.keyboard.down('KeyW');
    let refilledWater = false;
    for (let i = 0; i < 28; i++) {
      await page1.waitForTimeout(180);
      const s = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
      if (s.inWater && s.boilerWater > 42) {
        refilledWater = true;
        await maybeShot(page1, '03-river-water-refill.png');
        break;
      }
    }
    await page1.keyboard.up('KeyW');
    assert(refilledWater, 'Expected river crossing to automatically refill Boiler Water');

    // Regression check: dismount while in angled follow camera -> KeyW MUST walk in camera-forward direction!
    await page1.evaluate(() => window.__IRON_HORSES__.setCameraMode('follow'));
    await page1.keyboard.press('KeyE'); // Dismount while facing West (-X)!
    await page1.waitForTimeout(450);
    const beforeWalk = await page1.evaluate(() => ({
      mode: window.__IRON_HORSES__.getSnapshot().mode,
      coords: window.__IRON_HORSES__.getSnapshot().coords,
      camFwd: window.__IRON_HORSES__.getCameraForwardXZ(),
    }));
    assert(beforeWalk.mode === 'onfoot', `Expected onfoot after KeyE dismount, got ${beforeWalk.mode}`);
    await page1.keyboard.down('KeyW');
    await page1.waitForFunction(
      (start) => {
        const c = window.__IRON_HORSES__.getSnapshot().coords;
        return Math.hypot(c.x - start.x, c.z - start.z) >= 2;
      },
      beforeWalk.coords,
      { timeout: 6000, polling: 150 },
    );
    await page1.keyboard.up('KeyW');
    const afterWalk = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot().coords);
    const moveDx = afterWalk.x - beforeWalk.coords.x;
    const moveDz = afterWalk.z - beforeWalk.coords.z;
    const moveLen = Math.hypot(moveDx, moveDz);
    assert(moveLen >= 2, `Expected cowboy to walk when holding W, moved ${moveLen}`);
    const dot = (moveDx / moveLen) * beforeWalk.camFwd.x + (moveDz / moveLen) * beforeWalk.camFwd.z;
    assert(dot > 0.85, `Expected camera-relative W movement (dot > 0.85), got dot=${dot.toFixed(2)}`);
    await page1.evaluate(() => window.__IRON_HORSES__.setCameraMode('auto'));
    results.push({ scenario: 'Camera-relative WASD after mount/dismount (angled cam)', status: 'PASS' });

    const beforeCoal = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    await page1.evaluate(() => window.__IRON_HORSES__.moveToCoalVein(true)); // Summit Apex Coal Vein!
    await page1.waitForFunction(
      (prevCoal) => window.__IRON_HORSES__.getSnapshot().boilerCoal > prevCoal,
      beforeCoal.boilerCoal,
      { timeout: 6000, polling: 150 },
    );
    const afterCoal = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(afterCoal.boilerCoal > beforeCoal.boilerCoal, 'Expected Summit Coal Vein to refill boilerCoal');
    assert(afterCoal.gold > beforeCoal.gold, 'Expected Summit Coal Vein gold bounty');
    await maybeShot(page1, '04-summit-coal.png');
    results.push({ scenario: 'Boiler water river refill & Apex Mesa coal vein harvest', status: 'PASS' });

    // 4. Ranch Gear Shop upgrade purchase (Braided Rawhide Lasso)
    await page1.click('[data-open-modal="upgrades"]');
    await page1.waitForSelector('[data-buy-upgrade="lasso"]', { timeout: 5000 });
    await maybeShot(page1, '05-gear-shop.png');
    await page1.click('[data-buy-upgrade="lasso"]');
    await page1.waitForTimeout(200);
    await page1.click('[data-action="close-modal"]');
    const postUpgrade = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(postUpgrade.lassoTier === 2, `Expected lassoTier=2 after purchase, got ${postUpgrade.lassoTier}`);
    results.push({ scenario: 'Ranch Gear Shop upgrade purchase', status: 'PASS' });

    // 5. 2-client WebSocket multiplayer sync + 12-wrangler Giant Leviathan capture
    // Launch a dedicated second browser process for FRIEND2 (mirrors two real players & avoids SwiftShader single-GPU-process contention)
    const browser2 = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
      ],
    });
    try {
      const ctx2 = await browser2.newContext({ viewport: { width: 800, height: 500 } });
      const page2 = await ctx2.newPage();
      page2.on('pageerror', (e) => errors.push(`P2: ${e.message}`));
      page2.on('console', (m) => {
        if (m.type() === 'error') errors.push(`P2 console: ${m.text()}`);
      });
      await page2.goto(`${BASE_URL}/?room=E2EROOM&name=FRIEND2`, { waitUntil: 'domcontentloaded' });
      await page2.waitForFunction(
        () => window.__IRON_HORSES__ && window.__IRON_HORSES__.getSnapshot().playerCount === 2,
        null,
        { timeout: 20000, polling: 200 },
      );
      await page1.waitForFunction(
        () => window.__IRON_HORSES__ && window.__IRON_HORSES__.getSnapshot().playerCount === 2,
        null,
        { timeout: 8000, polling: 150 },
      );

      await page1.evaluate(() => window.__IRON_HORSES__.warpToLandmark('giants'));
      await page1.waitForTimeout(450);
      await page1.keyboard.press('KeyP');
      await page1.waitForTimeout(900);
      const giantSnap = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
      assert(
        giantSnap.lasso.active && giantSnap.lasso.targetIsGiant && giantSnap.lasso.activeWranglers === 12,
        '12-wrangler giant rodeo failed',
      );
      await maybeShot(page1, '06-giant-12-wranglers.png');

      await page1.waitForFunction(
        () => window.__IRON_HORSES__.getSnapshot().stable.some((s) => s.breed === 'giant'),
        null,
        { timeout: 20000, polling: 250 },
      );
    } finally {
      await browser2.close();
    }
    results.push({ scenario: '2-client WebSocket sync & 12-wrangler Giant capture', status: 'PASS' });

    // 6. County Fair Derby
    await page1.evaluate(() => window.__IRON_HORSES__.warpToLandmark('fair'));
    await page1.waitForTimeout(400);
    await page1.keyboard.press('KeyR');
    await page1.waitForTimeout(550);
    const raceSnap = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(raceSnap.race.active && raceSnap.race.totalRacers === 6, 'County Fair race failed to start');
    await maybeShot(page1, '07-county-fair.png');
    await page1.click('[data-action="exit-race"]');
    results.push({ scenario: 'County Fair 3-lap derby launch', status: 'PASS' });

    // 7. Cross-breeding corral & persistence across reload
    await page1.evaluate(() => window.__IRON_HORSES__.warpToLandmark('ranch'));
    await page1.waitForTimeout(300);
    await page1.keyboard.press('KeyB');
    await page1.waitForSelector('#breed-parent-a', { timeout: 5000 });
    await page1.selectOption('#breed-parent-a', '0');
    const st = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot().stable);
    const gIdx = st.findIndex((s) => s.breed === 'giant');
    await page1.selectOption('#breed-parent-b', String(gIdx));
    await page1.fill('#breed-custom-name', 'IRON COMET');
    await page1.click('[data-action="do-breed"]');
    await page1.waitForTimeout(650);
    await maybeShot(page1, '08-hybrid-born.png');

    await page1.reload({ waitUntil: 'domcontentloaded' });
    await page1.waitForFunction(() => Boolean(window.__IRON_HORSES__), null, {
      timeout: 10000,
      polling: 200,
    });
    const reloaded = await page1.evaluate(() => window.__IRON_HORSES__.getSnapshot());
    assert(
      reloaded.stable.some((s) => s.name === 'IRON COMET' && s.breed === 'hybrid'),
      'Hybrid did not persist across reload',
    );
    assert(reloaded.lassoTier === 2, 'Lasso upgrade tier did not persist across reload');
    results.push({ scenario: 'Cross-breeding & localStorage persistence across reload', status: 'PASS' });

    assert(failedAssets.length === 0, `HTTP >=400 asset failures: ${failedAssets.join(' | ')}`);
    assert(errors.length === 0, `Browser errors detected: ${errors.join(' | ')}`);
    results.push({ scenario: 'Zero console/page/WebGL/asset errors', status: 'PASS' });

    console.log(JSON.stringify({ ok: true, results }, null, 2));
  } finally {
    if (browser) await browser.close();
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
