import type { LocomotiveGenome } from '../../shared/types';
import { BOILER_TIERS, LASSO_TIERS } from '../../shared/upgrades';
import type { HudSnapshot, IronHorsesEngine } from '../game/engine';

type ModalTab = 'stable' | 'breed' | 'upgrades' | 'multiplayer' | null;

const BIOME_LABELS: Record<string, string> = {
  prairie: 'Sunlit Prairie',
  river: 'Red-Rock River',
  mesa: 'Mesa Cliffs',
  savanna: 'Predator Savanna',
  fairgrounds: 'County Fair',
  ranch: 'Iron Horse Ranch',
};

export class FrontierHud {
  private root: HTMLElement;
  private engine: IronHorsesEngine;
  private activeModal: ModalTab = null;
  private breedParentA = 0;
  private breedParentB = 1;
  private breedCustomName = '';
  private roomInput = '';
  private lastSnap: HudSnapshot | null = null;
  private lastModalKey = '';

  private elBiome!: HTMLElement;
  private elGold!: HTMLElement;
  private elTrophies!: HTMLElement;
  private elMountLabel!: HTMLElement;
  private elSpeed!: HTMLElement;
  private elCoalBadge!: HTMLElement;
  private elWaterBadge!: HTMLElement;
  private elClimbBadge!: HTMLElement;

  private elNetDot!: HTMLElement;
  private elNetText!: HTMLElement;
  private elStableCount!: HTMLElement;
  private elCamBtn!: HTMLElement;
  private elMuteBtn!: HTMLElement;

  private elBanner!: HTMLElement;
  private elBannerTitle!: HTMLElement;
  private elBannerSub!: HTMLElement;

  private elRaceCard!: HTMLElement;
  private elRaceBig!: HTMLElement;
  private elRaceMeta!: HTMLElement;
  private elRaceAgainBtn!: HTMLElement;

  private elRodeoPanel!: HTMLElement;
  private elRodeoTitle!: HTMLElement;
  private elRodeoPhase!: HTMLElement;
  private elRodeoSub!: HTMLElement;
  private elRodeoTrack!: HTMLElement;
  private elRodeoFill!: HTMLElement;
  private elTensionRow!: HTMLElement;
  private elTensionFill!: HTMLElement;
  private elRallyBtn!: HTMLElement;
  private elCutRopeBtn!: HTMLElement;

  private elToast!: HTMLElement;

  private elMountBtn!: HTMLElement;
  private elWhistleBtn!: HTMLElement;
  private elBellBtn!: HTMLElement;
  private elLassoHintBtn!: HTMLElement;
  private elFairRaceBtn!: HTMLElement;
  private elCorralBtn!: HTMLElement;
  private elQualityBtn!: HTMLElement;
  private elMusicBtn!: HTMLElement;
  private elSpaceLegend!: HTMLElement;

  private elModalBackdrop!: HTMLElement;
  private elModalTabStable!: HTMLElement;
  private elModalTabBreed!: HTMLElement;
  private elModalTabUpgrades!: HTMLElement;
  private elModalTabMp!: HTMLElement;
  private elModalBody!: HTMLElement;

  constructor(root: HTMLElement, engine: IronHorsesEngine) {
    this.root = root;
    this.engine = engine;
    this.mountStaticDom();
    window.addEventListener('keydown', this.onGlobalKey);
  }

  private mountStaticDom(): void {
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-card hud-interactive">
          <div class="brand-row">
            <span class="brand-title">IRON HORSES</span>
            <span class="biome-pill" id="hud-biome">Sunlit Prairie</span>
          </div>
          <div class="stats-row">
            <span class="stat-gold" id="hud-gold">$150</span>
            <span id="hud-trophies">🏆 0</span>
            <span class="stat-mount" id="hud-mount">🤠 BLUEY</span>
            <span id="hud-speed">0 km/h</span>
            <span class="fuel-pill" id="hud-coal">🪨 100%</span>
            <span class="fuel-pill water" id="hud-water">💧 100%</span>
            <span class="stat-climb" id="hud-climb" hidden>⛰️ COG</span>
          </div>
        </div>

        <div class="hud-card warp-bar hud-interactive" aria-label="Frontier Fast Travel">
          <button class="hud-btn" data-warp="prairie">🌾 Prairie</button>
          <button class="hud-btn" data-warp="river">🌊 River</button>
          <button class="hud-btn" data-warp="cliffs">⛰️ Cliffs</button>
          <button class="hud-btn" data-warp="giants">🦖 Giants</button>
          <button class="hud-btn" data-warp="fair">🎡 Fair</button>
          <button class="hud-btn" data-warp="ranch">🐴 Ranch</button>
        </div>

        <div class="hud-card net-row hud-interactive">
          <button class="hud-btn" data-open-modal="multiplayer" title="Multiplayer Room & Invite Link">
            <span class="net-dot offline" id="hud-net-dot"></span>
            <span id="hud-net-text">SOLO + POSSE</span>
          </button>
          <button class="hud-btn primary" data-open-modal="stable" id="hud-stable-btn">Stable (1)</button>
          <button class="hud-btn" data-open-modal="breed">🧬 Breed</button>
          <button class="hud-btn" data-open-modal="upgrades">⚙️ Gear</button>
          <button class="hud-btn" data-action="camera" id="hud-cam-btn">🎥 AUTO</button>
          <button class="hud-btn" data-action="mute" id="hud-mute-btn">🔊</button>
        </div>
      </div>

      <div class="reel-banner" id="hud-banner" hidden>
        <div class="reel-banner-title" id="hud-banner-title"></div>
        <div class="reel-banner-sub" id="hud-banner-sub"></div>
      </div>

      <div class="toast-pill" id="hud-toast" hidden></div>

      <div class="race-card hud-interactive" id="hud-race-card" hidden>
        <div style="font-size:11px;color:var(--muted);font-weight:700;">🎡 COUNTY FAIR DERBY</div>
        <div class="race-big" id="hud-race-big">#1 / 6</div>
        <div style="font-size:13px;font-weight:700;margin-top:4px;" id="hud-race-meta">LAP 1 / 3 · 0.0s</div>
        <div style="margin-top:10px;display:flex;gap:6px;">
          <button class="hud-btn primary" data-action="start-race" id="hud-race-again" hidden>Race Again</button>
          <button class="hud-btn" data-action="exit-race">Exit Race</button>
        </div>
      </div>

      <div class="rodeo-panel hud-interactive" id="hud-rodeo-panel" hidden>
        <div class="rodeo-title" id="hud-rodeo-title"></div>
        <div class="rodeo-phase cooling" id="hud-rodeo-phase" hidden>🟢 BOILER COOLING — REEL NOW!</div>
        <div class="rodeo-sub" id="hud-rodeo-sub"></div>
        <div class="progress-track" id="hud-rodeo-track">
          <div class="progress-fill" id="hud-rodeo-fill" style="width:0%"></div>
        </div>
        <div class="tension-row" id="hud-tension-row" hidden>
          <span>ROPE TENSION</span>
          <div class="tension-track"><div class="tension-fill" id="hud-tension-fill" style="width:25%"></div></div>
        </div>
        <div class="rodeo-actions">
          <button class="hud-btn primary" data-action="rally-posse" id="hud-rally-btn" hidden>
            🤠 Rally 12-Wrangler Posse [P]
          </button>
          <button class="hud-btn danger" data-action="release-lasso" id="hud-cut-rope-btn" hidden>Cut Rope</button>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="hud-card action-strip hud-interactive">
          <button class="hud-btn primary" data-action="toggle-mount" id="hud-mount-btn">🚂 Mount BLUEY [E]</button>
          <button class="hud-btn" data-action="whistle" id="hud-whistle-btn" hidden>💨 Whistle Boost [SPACE]</button>
          <button class="hud-btn" data-action="bell" id="hud-bell-btn" hidden>🔔 Bell [H]</button>
          <button class="hud-btn" data-action="lasso-hint" id="hud-lasso-hint-btn">🪢 Hold/Tap [SPACE] to Lasso</button>
          <button class="hud-btn primary" data-action="start-race" id="hud-fair-race-btn" hidden>🏁 Start County Fair Race [R]</button>
          <button class="hud-btn primary" data-open-modal="breed" id="hud-corral-btn" hidden>🧬 Open Breeding Corral [B]</button>
          <button class="hud-btn" data-action="quality" id="hud-quality-btn" title="Cycle Graphics Quality [G]">✨ ULTRA</button>
          <button class="hud-btn" data-action="music" id="hud-music-btn" title="Toggle Frontier Soundtrack [M]">🎵 MUSIC</button>
        </div>

        <div class="hud-card controls-legend">
          <span><span class="kbd">WASD</span>Move / Drive</span>
          <span><span class="kbd">SPACE</span><span id="hud-space-legend">Lasso &amp; Cinch</span></span>
          <span><span class="kbd">E</span>Mount</span>
          <span><span class="kbd">P</span>12-Posse</span>
          <span><span class="kbd">B</span>Ranch</span>
          <span><span class="kbd">C</span>Cam</span>
          <span><span class="kbd">G</span>GFX</span>
        </div>
      </div>

      <div class="modal-backdrop hud-interactive" id="hud-modal-backdrop" data-close-backdrop="true" hidden>
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-tabs">
              <button class="hud-btn" data-open-modal="stable" id="hud-tab-stable">🚂 Stable</button>
              <button class="hud-btn" data-open-modal="breed" id="hud-tab-breed">🧬 Cross-Breed</button>
              <button class="hud-btn" data-open-modal="upgrades" id="hud-tab-upgrades">⚙️ Gear Shop</button>
              <button class="hud-btn" data-open-modal="multiplayer" id="hud-tab-mp">🤠 Posse Room</button>
            </div>
            <button class="hud-btn" data-action="close-modal">✕ Close [ESC]</button>
          </div>
          <div class="modal-body" id="hud-modal-body"></div>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(`#${id}`)!;
    this.elBiome = q('hud-biome');
    this.elGold = q('hud-gold');
    this.elTrophies = q('hud-trophies');
    this.elMountLabel = q('hud-mount');
    this.elSpeed = q('hud-speed');
    this.elCoalBadge = q('hud-coal');
    this.elWaterBadge = q('hud-water');
    this.elClimbBadge = q('hud-climb');

    this.elNetDot = q('hud-net-dot');
    this.elNetText = q('hud-net-text');
    this.elStableCount = q('hud-stable-btn');
    this.elCamBtn = q('hud-cam-btn');
    this.elMuteBtn = q('hud-mute-btn');

    this.elBanner = q('hud-banner');
    this.elBannerTitle = q('hud-banner-title');
    this.elBannerSub = q('hud-banner-sub');

    this.elRaceCard = q('hud-race-card');
    this.elRaceBig = q('hud-race-big');
    this.elRaceMeta = q('hud-race-meta');
    this.elRaceAgainBtn = q('hud-race-again');

    this.elRodeoPanel = q('hud-rodeo-panel');
    this.elRodeoTitle = q('hud-rodeo-title');
    this.elRodeoPhase = q('hud-rodeo-phase');
    this.elRodeoSub = q('hud-rodeo-sub');
    this.elRodeoTrack = q('hud-rodeo-track');
    this.elRodeoFill = q('hud-rodeo-fill');
    this.elTensionRow = q('hud-tension-row');
    this.elTensionFill = q('hud-tension-fill');
    this.elRallyBtn = q('hud-rally-btn');
    this.elCutRopeBtn = q('hud-cut-rope-btn');

    this.elToast = q('hud-toast');

    this.elMountBtn = q('hud-mount-btn');
    this.elWhistleBtn = q('hud-whistle-btn');
    this.elBellBtn = q('hud-bell-btn');
    this.elLassoHintBtn = q('hud-lasso-hint-btn');
    this.elFairRaceBtn = q('hud-fair-race-btn');
    this.elCorralBtn = q('hud-corral-btn');
    this.elQualityBtn = q('hud-quality-btn');
    this.elMusicBtn = q('hud-music-btn');
    this.elSpaceLegend = q('hud-space-legend');

    this.elModalBackdrop = q('hud-modal-backdrop');
    this.elModalTabStable = q('hud-tab-stable');
    this.elModalTabBreed = q('hud-tab-breed');
    this.elModalTabUpgrades = q('hud-tab-upgrades');
    this.elModalTabMp = q('hud-tab-mp');
    this.elModalBody = q('hud-modal-body');

    this.root.addEventListener('click', this.onRootClick);
    this.root.addEventListener('change', this.onRootChange);
    this.root.addEventListener('input', this.onRootInput);
  }

  private onRootClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.dataset.closeBackdrop === 'true') {
      this.closeModal();
      return;
    }

    const warpBtn = target.closest<HTMLElement>('[data-warp]');
    if (warpBtn) {
      const k = warpBtn.dataset.warp as 'prairie' | 'river' | 'cliffs' | 'giants' | 'fair' | 'ranch';
      this.engine.warpToLandmark(k);
      return;
    }

    const modalBtn = target.closest<HTMLElement>('[data-open-modal]');
    if (modalBtn) {
      const tab = modalBtn.dataset.openModal as Exclude<ModalTab, null>;
      this.openModal(tab);
      return;
    }

    const selectBtn = target.closest<HTMLElement>('[data-select-mount]');
    if (selectBtn) {
      const idx = Number.parseInt(selectBtn.dataset.selectMount || '0', 10);
      this.engine.selectMount(idx);
      this.closeModal();
      return;
    }

    const buyBtn = target.closest<HTMLElement>('[data-buy-upgrade]');
    if (buyBtn) {
      const kind = buyBtn.dataset.buyUpgrade as 'lasso' | 'boiler';
      this.engine.buyUpgrade(kind);
      this.lastModalKey = '';
      if (this.lastSnap) this.render(this.engine.getHudSnapshot());
      return;
    }

    const actionBtn = target.closest<HTMLElement>('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.dataset.action;
    if (action === 'close-modal') {
      this.closeModal();
    } else if (action === 'toggle-mount') {
      this.engine.toggleMount();
    } else if (action === 'whistle') {
      this.engine.triggerSteamBoost();
    } else if (action === 'bell') {
      this.engine.audio.playBell();
    } else if (action === 'camera') {
      this.engine.cycleCameraMode();
    } else if (action === 'quality') {
      this.engine.cycleQualityTier();
    } else if (action === 'music') {
      this.engine.audio.setMusicEnabled(!this.engine.audio.isMusicEnabled());
      this.engine.showToast(`Frontier Soundtrack: ${this.engine.audio.isMusicEnabled() ? 'ON' : 'OFF'}`);
    } else if (action === 'mute') {
      this.engine.audio.setMuted(!this.engine.audio.isMuted());
    } else if (action === 'rally-posse') {
      this.engine.rallyPosseOnNearbyGiant();
    } else if (action === 'release-lasso') {
      this.engine.releaseActiveLasso();
    } else if (action === 'start-race') {
      this.engine.startCountyFairRace();
    } else if (action === 'exit-race') {
      this.engine.cancelCountyFairRace();
    } else if (action === 'do-breed') {
      const child = this.engine.crossBreed(this.breedParentA, this.breedParentB, this.breedCustomName);
      if (child) {
        this.breedCustomName = '';
        this.closeModal();
      }
    } else if (action === 'join-room') {
      const code = this.roomInput.trim() || 'FRONTIER1';
      this.engine.switchRoom(code);
      this.closeModal();
    } else if (action === 'copy-invite') {
      const room = this.lastSnap?.roomId ?? 'FRONTIER1';
      const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room)}`;
      void navigator.clipboard?.writeText(url);
      this.engine.showToast('Copied multiplayer invite URL!');
    } else if (action === 'lasso-hint') {
      this.engine.showToast('Walk near a wild steam train, then hold & release [SPACE] or Left-Click!');
    }
  };

  private onRootChange = (e: Event): void => {
    const target = e.target as HTMLSelectElement | null;
    if (!target) return;
    if (target.id === 'breed-parent-a') {
      this.breedParentA = Number.parseInt(target.value, 10);
      this.lastModalKey = '';
      if (this.lastSnap) this.renderModalBody(this.lastSnap);
    } else if (target.id === 'breed-parent-b') {
      this.breedParentB = Number.parseInt(target.value, 10);
      this.lastModalKey = '';
      if (this.lastSnap) this.renderModalBody(this.lastSnap);
    }
  };

  private onRootInput = (e: Event): void => {
    const target = e.target as HTMLInputElement | null;
    if (!target) return;
    if (target.id === 'breed-custom-name') {
      this.breedCustomName = target.value;
    } else if (target.id === 'room-code-input') {
      this.roomInput = target.value;
    }
  };

  private onGlobalKey = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.code === 'Escape') this.closeModal();
      return;
    }
    if (e.code === 'KeyB' || e.code === 'Tab') {
      e.preventDefault();
      if (this.activeModal) {
        this.closeModal();
      } else {
        this.openModal(e.code === 'KeyB' ? 'breed' : 'stable');
      }
    } else if (e.code === 'Escape' && this.activeModal) {
      this.closeModal();
    }
  };

  openModal(tab: Exclude<ModalTab, null>): void {
    this.activeModal = tab;
    this.lastModalKey = '';
    if (this.lastSnap) {
      this.roomInput = this.lastSnap.roomId;
      if (this.lastSnap.stable.length >= 2) {
        this.breedParentA = Math.min(this.breedParentA, this.lastSnap.stable.length - 1);
        this.breedParentB = Math.min(this.breedParentB, this.lastSnap.stable.length - 1);
        if (this.breedParentA === this.breedParentB) {
          this.breedParentB = (this.breedParentA + 1) % this.lastSnap.stable.length;
        }
      }
    }
    this.engine.setUiBlocked(true);
    if (this.lastSnap) this.render(this.lastSnap);
  }

  closeModal(): void {
    this.activeModal = null;
    this.lastModalKey = '';
    this.engine.setUiBlocked(false);
    if (this.lastSnap) this.render(this.lastSnap);
  }

  render(snap: HudSnapshot): void {
    this.lastSnap = snap;

    this.elBiome.textContent = BIOME_LABELS[snap.biome] ?? snap.biome;
    this.elGold.textContent = `$${snap.gold}`;
    this.elTrophies.textContent = `🏆 ${snap.trophies}`;
    this.elMountLabel.textContent = `${snap.mode === 'mounted' ? '🚂' : '🤠'} ${snap.activeMount.name}`;
    this.elSpeed.textContent = `${snap.speedKmh} km/h`;

    this.elCoalBadge.textContent = `🪨 ${snap.boilerCoal}%`;
    this.elCoalBadge.className = `fuel-pill${snap.boilerCoal < 20 ? ' low' : ''}`;
    this.elWaterBadge.textContent = snap.refillingWater
      ? `💦 ${snap.boilerWater}%`
      : `💧 ${snap.boilerWater}%`;
    this.elWaterBadge.className = `fuel-pill water${snap.boilerWater < 20 ? ' low' : ''}${snap.refillingWater ? ' filling' : ''}`;
    this.elClimbBadge.hidden = !(snap.mode === 'mounted' && snap.canClimbCurrentSlope);

    this.elNetDot.className = `net-dot ${snap.netStatus}`;
    this.elNetText.textContent =
      snap.netStatus === 'connected' ? `${snap.roomId} (${snap.playerCount}/12)` : 'SOLO';
    this.elStableCount.textContent = `Stable (${snap.stable.length})`;
    this.elCamBtn.textContent = `🎥 ${snap.cameraMode.toUpperCase()}`;
    this.elMuteBtn.textContent = snap.muted ? '🔇' : '🔊';

    if (snap.bannerText) {
      this.elBanner.hidden = false;
      this.elBannerTitle.textContent = snap.bannerText;
      this.elBannerSub.hidden = !snap.bannerSubtext;
      this.elBannerSub.textContent = snap.bannerSubtext ?? '';
    } else {
      this.elBanner.hidden = true;
    }

    if (snap.toastText) {
      this.elToast.hidden = false;
      this.elToast.textContent = snap.toastText;
    } else {
      this.elToast.hidden = true;
    }

    if (snap.race.active) {
      this.elRaceCard.hidden = false;
      this.elRaceBig.textContent =
        snap.race.countdown > 0
          ? `READY: ${Math.ceil(snap.race.countdown)}`
          : `#${snap.race.place} / ${snap.race.totalRacers}`;
      this.elRaceMeta.textContent = `LAP ${snap.race.lap} / ${snap.race.totalLaps} · ${snap.race.elapsed.toFixed(1)}s`;
      this.elRaceAgainBtn.hidden = !snap.race.finished;
    } else {
      this.elRaceCard.hidden = true;
    }

    if (snap.lasso.active) {
      this.elRodeoPanel.hidden = false;
      this.elRodeoTitle.textContent = `${snap.lasso.targetIsGiant ? '🦖 GIANT RODEO: ' : '🤠 LASSOED: '}${snap.lasso.targetName ?? ''}`;
      this.elRodeoPhase.hidden = false;
      if (snap.lasso.phase === 'surging') {
        this.elRodeoPhase.className = 'rodeo-phase surging';
        this.elRodeoPhase.textContent = '🔥 STEAM SURGE — HOLD FIRE / GIVE SLACK!';
      } else {
        this.elRodeoPhase.className = 'rodeo-phase cooling';
        this.elRodeoPhase.textContent = '🟢 BOILER COOLING — TAP [SPACE] TO REEL!';
      }
      this.elRodeoSub.textContent = snap.lasso.targetIsGiant
        ? `${snap.lasso.targetSpecies ?? ''} · WRANGLERS ON ROPE: ${snap.lasso.activeWranglers} / ${snap.lasso.requiredWranglers}`
        : `${snap.lasso.targetSpecies ?? ''} · Tame: ${snap.lasso.tameProgress}%`;
      this.elRodeoTrack.hidden = false;
      this.elRodeoFill.className = `progress-fill${snap.lasso.targetIsGiant ? ' giant' : ''}`;
      this.elRodeoFill.style.width = `${snap.lasso.tameProgress}%`;
      this.elTensionRow.hidden = false;
      const tensionPct = Math.round(snap.lasso.tension * 100);
      this.elTensionFill.style.width = `${tensionPct}%`;
      this.elTensionFill.className = `tension-fill${tensionPct > 75 ? ' danger' : ''}`;
      this.elRallyBtn.hidden = !(snap.lasso.targetIsGiant && snap.lasso.activeWranglers < 12);
      this.elCutRopeBtn.hidden = false;
    } else if (snap.lasso.canRallyPosse) {
      this.elRodeoPanel.hidden = false;
      this.elRodeoTitle.textContent = '🦖 COLOSSAL GIANT LEVIATHAN SPOTTED!';
      this.elRodeoPhase.hidden = true;
      this.elRodeoSub.textContent =
        'It takes 12 wranglers to bring down a Giant — rally AI cowboys or invite friends!';
      this.elRodeoTrack.hidden = true;
      this.elTensionRow.hidden = true;
      this.elRallyBtn.hidden = false;
      this.elCutRopeBtn.hidden = true;
    } else {
      this.elRodeoPanel.hidden = true;
    }

    this.elMountBtn.textContent =
      snap.mode === 'mounted' ? '🤠 Dismount [E]' : `🚂 Mount ${snap.activeMount.name} [E]`;
    this.elWhistleBtn.hidden = snap.mode !== 'mounted';
    this.elBellBtn.hidden = snap.mode !== 'mounted';
    this.elLassoHintBtn.hidden = snap.mode === 'mounted';
    this.elFairRaceBtn.hidden = !(snap.nearFair && !snap.race.active);
    this.elCorralBtn.hidden = !snap.nearCorral;
    this.elQualityBtn.textContent = `✨ ${snap.qualityTier.toUpperCase()}`;
    this.elMusicBtn.textContent = snap.musicEnabled ? '🎵 MUSIC' : '🎵 OFF';
    this.elSpaceLegend.textContent = snap.mode === 'mounted' ? 'Whistle Boost' : 'Lasso & Cinch';

    if (this.activeModal) {
      this.elModalBackdrop.hidden = false;
      this.elModalTabStable.textContent = `🚂 Stable (${snap.stable.length})`;
      this.elModalTabStable.className = `hud-btn${this.activeModal === 'stable' ? ' primary' : ''}`;
      this.elModalTabBreed.className = `hud-btn${this.activeModal === 'breed' ? ' primary' : ''}`;
      this.elModalTabUpgrades.className = `hud-btn${this.activeModal === 'upgrades' ? ' primary' : ''}`;
      this.elModalTabMp.className = `hud-btn${this.activeModal === 'multiplayer' ? ' primary' : ''}`;

      const modalKey = `${this.activeModal}:${snap.stable.length}:${snap.activeMountIndex}:${this.breedParentA}:${this.breedParentB}:${snap.gold}:${snap.lassoTier}:${snap.boilerTier}:${snap.netStatus}:${snap.roomId}:${snap.playerCount}`;
      if (modalKey !== this.lastModalKey) {
        this.lastModalKey = modalKey;
        this.renderModalBody(snap);
      }
    } else {
      this.elModalBackdrop.hidden = true;
    }
  }

  private renderModalBody(snap: HudSnapshot): void {
    if (this.activeModal === 'stable') {
      this.elModalBody.innerHTML = this.renderStableTab(snap);
    } else if (this.activeModal === 'breed') {
      this.elModalBody.innerHTML = this.renderBreedTab(snap, snap.stable.length >= 2);
    } else if (this.activeModal === 'upgrades') {
      this.elModalBody.innerHTML = this.renderUpgradesTab(snap);
    } else if (this.activeModal === 'multiplayer') {
      this.elModalBody.innerHTML = this.renderMultiplayerTab(snap);
    }
  }

  private renderStableTab(snap: HudSnapshot): string {
    return `
      <div style="font-size:13px;color:var(--muted);">
        Your tamed &amp; cross-bred Iron Horses are saved automatically. Switch active mount anytime (or press <span class="kbd">1-9</span>).
      </div>
      <div class="stable-grid">
        ${snap.stable.map((g, idx) => this.renderTrainCard(g, idx, idx === snap.activeMountIndex)).join('')}
      </div>
    `;
  }

  private renderTrainCard(g: LocomotiveGenome, idx: number, isActive: boolean): string {
    const traits: string[] = [];
    if (g.hasCogGears || g.stats.cliffGrip >= 60) traits.push('⛰️ Cliff Climber');
    if (g.hasStreamlineCowl) traits.push('⚡ Streamlined');
    if (g.hasTender) traits.push('🪨 Coal Tender');
    if (g.scale >= 2.0) traits.push('🦖 Colossal Giant');
    if (g.breed === 'hybrid') traits.push(`🧬 Gen-${g.generation} Hybrid`);

    return `
      <div class="train-card ${isActive ? 'active' : ''}">
        <div class="swatch-row">
          <div class="swatch" style="background:${g.primaryColor}">
            <div class="swatch-stripe" style="background:${g.secondaryColor}"></div>
          </div>
          <div>
            <div style="font-weight:700;font-size:15px;color:${isActive ? 'var(--gold)' : '#fff'}">${escapeHtml(g.name)}</div>
            <div style="font-size:11.5px;color:var(--muted)">${escapeHtml(g.speciesTitle)}</div>
          </div>
        </div>
        ${
          g.parents
            ? `<div style="font-size:11px;color:#ffd89b">Parents: ${escapeHtml(g.parents[0])} × ${escapeHtml(g.parents[1])}</div>`
            : ''
        }
        <div class="trait-chips">
          ${traits.map((t) => `<span class="trait-chip ${t.includes('Hybrid') ? 'gold' : ''}">${t}</span>`).join('')}
        </div>
        ${statRow('Speed', g.stats.topSpeed, 44)}
        ${statRow('Power', g.stats.power, 100)}
        ${statRow('Cliff Grip', g.stats.cliffGrip, 100)}
        ${statRow('River Ford', Math.round(g.stats.waterFording * 100), 100)}
        <div style="display:flex;gap:6px;margin-top:4px;">
          <button class="hud-btn ${isActive ? 'active' : 'primary'}" style="flex:1" data-select-mount="${idx}">
            ${isActive ? '✓ Active Mount' : 'Ride This Train'}
          </button>
        </div>
      </div>
    `;
  }

  private renderBreedTab(snap: HudSnapshot, canBreedNow: boolean): string {
    if (!canBreedNow) {
      return `
        <div style="padding:18px;border:1px dashed var(--border-gold);border-radius:10px;text-align:center;">
          <div style="font-family:'Bungee',sans-serif;font-size:18px;color:var(--gold);margin-bottom:6px;">
            CATCH ONE MORE IRON HORSE TO BREED!
          </div>
          <div style="font-size:14px;color:var(--muted);margin-bottom:14px;">
            You currently have <strong>${snap.stable.length}</strong> locomotive in your stable (${escapeHtml(snap.stable[0]?.name ?? 'BLUEY')}).
            Lasso any wild Classic, Cliff-Climber, Streamliner, or Giant out on the frontier, then come back here to mix two breeds into a new hybrid!
          </div>
          <button class="hud-btn primary" data-action="close-modal">Back to the Frontier</button>
        </div>
      `;
    }

    const pA = snap.stable[this.breedParentA] ?? snap.stable[0]!;
    const pB = snap.stable[this.breedParentB] ?? snap.stable[1]!;
    const optionsHtml = (selected: number) =>
      snap.stable
        .map(
          (g, idx) =>
            `<option value="${idx}" ${idx === selected ? 'selected' : ''}>${escapeHtml(g.name)} — ${escapeHtml(g.speciesTitle)} (Spd ${g.stats.topSpeed} / Cliff ${g.stats.cliffGrip})</option>`,
        )
        .join('');

    const inheritsCliff = pA.hasCogGears || pB.hasCogGears;
    const inheritsStreamline =
      pA.hasStreamlineCowl ||
      pB.hasStreamlineCowl ||
      pA.bodyStyle === 'streamliner' ||
      pB.bodyStyle === 'streamliner';
    const estSpeed = Math.round(
      Math.max(pA.stats.topSpeed, pB.stats.topSpeed) * 0.7 +
        Math.min(pA.stats.topSpeed, pB.stats.topSpeed) * 0.3,
    );
    const estPower = Math.round(
      Math.max(pA.stats.power, pB.stats.power) * 0.7 + Math.min(pA.stats.power, pB.stats.power) * 0.3,
    );

    return `
      <div style="font-size:13px;color:var(--muted);">
        Mix any two breeds in your Ranch Corral to create a new <strong>Hybrid Iron Horse</strong> with inherited anatomy, blended livery, and hybrid vigor!
      </div>
      <div class="breed-layout">
        <div class="train-card">
          <div style="font-weight:700;color:var(--gold)">PARENT A</div>
          <select class="field-select" id="breed-parent-a">${optionsHtml(this.breedParentA)}</select>
          ${statRow('Speed', pA.stats.topSpeed, 44)}
          ${statRow('Power', pA.stats.power, 100)}
          ${statRow('Cliff Grip', pA.stats.cliffGrip, 100)}
        </div>
        <div class="train-card">
          <div style="font-weight:700;color:var(--gold)">PARENT B</div>
          <select class="field-select" id="breed-parent-b">${optionsHtml(this.breedParentB)}</select>
          ${statRow('Speed', pB.stats.topSpeed, 44)}
          ${statRow('Power', pB.stats.power, 100)}
          ${statRow('Cliff Grip', pB.stats.cliffGrip, 100)}
        </div>
      </div>

      <div class="train-card" style="border-color:var(--border-gold);background:rgba(255,210,74,0.06)">
        <div style="font-weight:700;color:var(--gold)">🧬 PREDICTED HYBRID OFFSPRING</div>
        <div class="trait-chips">
          <span class="trait-chip gold">Est. Speed ~${estSpeed}</span>
          <span class="trait-chip gold">Est. Power ~${estPower}</span>
          ${inheritsCliff ? '<span class="trait-chip">⛰️ Inherits Cliff-Climbing Cogs!</span>' : ''}
          ${inheritsStreamline ? '<span class="trait-chip">⚡ Inherits Streamlined Cowl!</span>' : ''}
          <span class="trait-chip">Gen-${Math.max(pA.generation, pB.generation) + 1}</span>
        </div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:6px;flex-wrap:wrap;">
          <input
            type="text"
            id="breed-custom-name"
            class="field-input"
            style="flex:1;min-width:190px;"
            maxlength="14"
            placeholder="Optional hybrid nameplate (e.g. CANYON BULLET)"
            value="${escapeHtml(this.breedCustomName)}"
          />
          <button
            class="hud-btn primary"
            data-action="do-breed"
            ${this.breedParentA === this.breedParentB ? 'disabled' : ''}
          >
            ✨ Breed in Ranch Corral
          </button>
        </div>
      </div>
    `;
  }

  private renderUpgradesTab(snap: HudSnapshot): string {
    const curLasso = LASSO_TIERS.find((t) => t.tier === snap.lassoTier) ?? LASSO_TIERS[0]!;
    const nextLasso = LASSO_TIERS.find((t) => t.tier === snap.lassoTier + 1);
    const curBoiler = BOILER_TIERS.find((t) => t.tier === snap.boilerTier) ?? BOILER_TIERS[0]!;
    const nextBoiler = BOILER_TIERS.find((t) => t.tier === snap.boilerTier + 1);

    return `
      <div style="font-size:13px;color:var(--muted);">
        Spend County Fair winnings, Mesa Summit coal bounties, and Giant rewards to upgrade your wrangling rig! Available Gold: <strong style="color:var(--gold)">$${snap.gold}</strong>
      </div>
      <div class="breed-layout">
        <div class="train-card">
          <div style="font-weight:700;color:var(--gold)">🪢 LASSO RIG (TIER ${snap.lassoTier}/3)</div>
          <div style="font-size:15px;font-weight:700;">${escapeHtml(curLasso.name)}</div>
          <div style="font-size:12px;color:var(--muted);">${escapeHtml(curLasso.description)}</div>
          ${
            nextLasso
              ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-soft);">
              <div style="font-size:12px;color:#ffe388;font-weight:700;">NEXT: ${escapeHtml(nextLasso.name)} ($${nextLasso.cost})</div>
              <div style="font-size:12px;color:var(--muted);margin:4px 0 8px;">${escapeHtml(nextLasso.description)}</div>
              <button
                class="hud-btn primary"
                data-buy-upgrade="lasso"
                ${snap.gold < nextLasso.cost ? 'disabled' : ''}
              >
                Buy ${escapeHtml(nextLasso.name)} — $${nextLasso.cost}
              </button>
            </div>
          `
              : `<div class="trait-chip gold" style="margin-top:8px;">✓ MAX TIER EQUIPPED</div>`
          }
        </div>

        <div class="train-card">
          <div style="font-weight:700;color:var(--gold)">🔥 BOILER TUNING (TIER ${snap.boilerTier}/3)</div>
          <div style="font-size:15px;font-weight:700;">${escapeHtml(curBoiler.name)}</div>
          <div style="font-size:12px;color:var(--muted);">${escapeHtml(curBoiler.description)}</div>
          ${
            nextBoiler
              ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-soft);">
              <div style="font-size:12px;color:#ffe388;font-weight:700;">NEXT: ${escapeHtml(nextBoiler.name)} ($${nextBoiler.cost})</div>
              <div style="font-size:12px;color:var(--muted);margin:4px 0 8px;">${escapeHtml(nextBoiler.description)}</div>
              <button
                class="hud-btn primary"
                data-buy-upgrade="boiler"
                ${snap.gold < nextBoiler.cost ? 'disabled' : ''}
              >
                Install ${escapeHtml(nextBoiler.name)} — $${nextBoiler.cost}
              </button>
            </div>
          `
              : `<div class="trait-chip gold" style="margin-top:8px;">✓ MAX TIER EQUIPPED</div>`
          }
        </div>
      </div>
    `;
  }

  private renderMultiplayerTab(snap: HudSnapshot): string {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(snap.roomId)}`;
    return `
      <div style="font-size:13.5px;color:var(--muted);">
        Invite up to <strong>12 real players</strong> to rope Giant Leviathans together! When playing solo or on GitHub Pages, press <span class="kbd">P</span> near a Giant to rally AI Cowboy Wranglers to backfill all remaining slots.
      </div>
      <div class="train-card">
        <div style="font-weight:700;color:var(--gold)">
          STATUS: ${snap.netStatus.toUpperCase()} · ROOM ${escapeHtml(snap.roomId)} · ${snap.playerCount} ONLINE
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
          <input
            type="text"
            id="room-code-input"
            class="field-input"
            style="flex:1;min-width:160px;"
            maxlength="16"
            value="${escapeHtml(this.roomInput || snap.roomId)}"
            placeholder="Room Code (e.g. FRONTIER1)"
          />
          <button class="hud-btn primary" data-action="join-room">Switch Room</button>
          <button class="hud-btn" data-action="copy-invite">📋 Copy Invite URL</button>
        </div>
        <div style="font-size:12px;color:var(--sky);word-break:break-all;margin-top:4px;">${escapeHtml(inviteUrl)}</div>
      </div>
    `;
  }
}

function statRow(label: string, val: number, max: number): string {
  const pct = Math.max(4, Math.min(100, Math.round((val / max) * 100)));
  return `
    <div class="stat-mini">
      <span>${label}</span>
      <div class="stat-bar-bg"><div class="stat-bar-fg" style="width:${pct}%"></div></div>
      <span style="text-align:right;color:#fff;font-weight:700">${val}</span>
    </div>
  `;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
