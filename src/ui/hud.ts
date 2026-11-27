import type { LocomotiveGenome } from '../../shared/types';
import { BOILER_TIERS, LASSO_TIERS } from '../../shared/upgrades';
import type { CompassPip, HudSnapshot, IronHorsesEngine } from '../game/engine';

type ModalTab = 'stable' | 'breed' | 'upgrades' | 'map' | 'multiplayer' | null;

const BIOME_LABELS: Record<string, string> = {
  prairie: 'Redrock Meadow',
  river: 'Sunlit River Ford',
  mesa: 'Echo Mesa Cliffs',
  savanna: 'Painted Gorge',
  fairgrounds: 'Redrock Fairgrounds',
  ranch: 'Iron Horse Ranch',
};

const CARDINALS: { label: string; deg: number; major: boolean }[] = [
  { label: 'N', deg: 0, major: true },
  { label: 'NE', deg: 45, major: false },
  { label: 'E', deg: 90, major: true },
  { label: 'SE', deg: 135, major: false },
  { label: 'S', deg: 180, major: true },
  { label: 'SW', deg: 225, major: false },
  { label: 'W', deg: 270, major: true },
  { label: 'NW', deg: 315, major: false },
];

// Clean inline SVG frontier icons (zero emojis!)
const ICON_BOOK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
const ICON_MAP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>';
const ICON_CAM =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
const ICON_SOUND_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const ICON_SOUND_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
const ICON_SPARK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9 12 2"/></svg>';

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

  private elGold!: HTMLElement;
  private elTrophies!: HTMLElement;
  private elMountLabel!: HTMLElement;
  private elCompassTrack!: HTMLElement;
  private elCompassRegion!: HTMLElement;

  private elNetDot!: HTMLElement;
  private elNetText!: HTMLElement;
  private elStableCount!: HTMLElement;
  private elCamLabel!: HTMLElement;
  private elQualityLabel!: HTMLElement;
  private elMuteBtn!: HTMLElement;

  private elBanner!: HTMLElement;
  private elBannerTitle!: HTMLElement;
  private elBannerSub!: HTMLElement;
  private elToast!: HTMLElement;

  private elRaceCard!: HTMLElement;
  private elRaceBig!: HTMLElement;
  private elRaceMeta!: HTMLElement;
  private elRaceAgainBtn!: HTMLElement;

  private elHuntPanel!: HTMLElement;
  private elHuntTitle!: HTMLElement;
  private elHuntPhase!: HTMLElement;
  private elHuntSub!: HTMLElement;
  private elSkillBar!: HTMLElement;
  private elSkillNeedle!: HTMLElement;
  private elHuntTrack!: HTMLElement;
  private elHuntFill!: HTMLElement;
  private elTensionRow!: HTMLElement;
  private elTensionFill!: HTMLElement;
  private elRallyBtn!: HTMLElement;
  private elCutRopeBtn!: HTMLElement;

  private elMountBtn!: HTMLElement;
  private elFairRaceBtn!: HTMLElement;
  private elCorralBtn!: HTMLElement;
  private elSpaceHint!: HTMLElement;

  // Diegetic Brass Boiler Instrument Cluster
  private elBrassCluster!: HTMLElement;
  private elGaugeNeedle!: SVGLineElement;
  private elGaugeSpeed!: HTMLElement;
  private elGaugeState!: HTMLElement;
  private elCoalFill!: HTMLElement;
  private elCoalVal!: HTMLElement;
  private elWaterFill!: HTMLElement;
  private elWaterVal!: HTMLElement;

  private elModalBackdrop!: HTMLElement;
  private elModalTabStable!: HTMLElement;
  private elModalTabBreed!: HTMLElement;
  private elModalTabUpgrades!: HTMLElement;
  private elModalTabMap!: HTMLElement;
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
        <div class="ledger-strip hud-interactive">
          <span class="ledger-brand">IRON HORSES</span>
          <span class="ledger-stat gold" id="hud-gold">$150</span>
          <span class="ledger-stat" id="hud-trophies">CUPS 0</span>
          <span class="ledger-stat mount" id="hud-mount">BLUEY</span>
        </div>

        <div class="compass-wrap">
          <div class="compass-ribbon">
            <div class="compass-caret"></div>
            <div class="compass-track" id="hud-compass-track"></div>
          </div>
          <div class="compass-region" id="hud-compass-region">REDROCK MEADOW</div>
        </div>

        <div class="utility-strip hud-interactive">
          <button class="brass-btn" data-open-modal="map" title="Redrock Valley Map & Trail Guide">
            ${ICON_MAP}<span>Valley Map</span>
          </button>
          <button class="brass-btn primary" data-open-modal="stable" id="hud-stable-btn">
            ${ICON_BOOK}<span>Ranch (1)</span>
          </button>
          <button class="brass-btn" data-open-modal="upgrades">Gear</button>
          <button class="brass-btn" data-open-modal="multiplayer" title="Posse Room">
            <span class="net-dot offline" id="hud-net-dot"></span>
            <span id="hud-net-text">SOLO</span>
          </button>
          <button class="brass-btn" data-action="camera" title="Cycle Camera [C]">
            ${ICON_CAM}<span id="hud-cam-label">AUTO</span>
          </button>
          <button class="brass-btn" data-action="quality" title="Cycle Graphics [G]">
            ${ICON_SPARK}<span id="hud-quality-label">ULTRA</span>
          </button>
          <button class="brass-btn" data-action="mute" id="hud-mute-btn" title="Toggle Audio">
            ${ICON_SOUND_ON}
          </button>
        </div>
      </div>

      <div class="frontier-banner" id="hud-banner" hidden>
        <div class="frontier-banner-title" id="hud-banner-title"></div>
        <div class="frontier-banner-sub" id="hud-banner-sub"></div>
      </div>

      <div class="toast-bar" id="hud-toast" hidden></div>

      <div class="race-card hud-interactive" id="hud-race-card" hidden>
        <div class="race-kicker">COUNTY FAIR DERBY</div>
        <div class="race-big" id="hud-race-big">#1 / 6</div>
        <div style="font-size:12px;font-weight:700;margin-top:4px;color:var(--parchment-dim);" id="hud-race-meta">LAP 1 / 3 · 0.0s</div>
        <div style="margin-top:10px;display:flex;gap:6px;">
          <button class="brass-btn primary" data-action="start-race" id="hud-race-again" hidden>Race Again</button>
          <button class="brass-btn" data-action="exit-race">Exit Race</button>
        </div>
      </div>

      <div class="hunt-panel hud-interactive" id="hud-hunt-panel" hidden>
        <div class="hunt-title" id="hud-hunt-title"></div>
        <div class="hunt-phase cooling" id="hud-hunt-phase" hidden>BOILER COOLING — BRAKE [S] &amp; REEL!</div>
        <div class="hunt-sub" id="hud-hunt-sub"></div>
        <div class="skill-bar" id="hud-skill-bar" hidden>
          <div class="skill-sweet"></div>
          <div class="skill-needle" id="hud-skill-needle" style="left:10%"></div>
        </div>
        <div class="progress-track" id="hud-hunt-track" hidden>
          <div class="progress-fill" id="hud-hunt-fill" style="width:0%"></div>
        </div>
        <div class="tension-row" id="hud-tension-row" hidden>
          <span>ROPE TENSION</span>
          <div class="tension-track"><div class="tension-fill" id="hud-tension-fill" style="width:25%"></div></div>
        </div>
        <div class="hunt-actions">
          <button class="brass-btn primary" data-action="rally-posse" id="hud-rally-btn" hidden>
            Rally 12-Wrangler Posse [P]
          </button>
          <button class="brass-btn danger" data-action="release-lasso" id="hud-cut-rope-btn" hidden>Cut Rope</button>
        </div>
      </div>

      <div class="hud-bottom-left">
        <div class="context-actions hud-interactive">
          <button class="brass-btn primary" data-action="toggle-mount" id="hud-mount-btn">Dismount [E]</button>
          <button class="brass-btn primary" data-action="start-race" id="hud-fair-race-btn" hidden>Start Fair Derby [R]</button>
          <button class="brass-btn primary" data-open-modal="breed" id="hud-corral-btn" hidden>Open Breeding Corral [B]</button>
        </div>
        <div class="quiet-hints">
          <span><span class="kbd">WASD</span>Ride</span>
          <span><span class="kbd">SHIFT</span>Powerslide</span>
          <span><span class="kbd">SPACE</span><span id="hud-space-hint">Rope / Boost</span></span>
          <span><span class="kbd">H</span>Bell Lure</span>
          <span><span class="kbd">E</span>Mount</span>
          <span><span class="kbd">B</span>Ledger</span>
        </div>
      </div>

      <div class="brass-cluster" id="hud-brass-cluster">
        <div class="gauge-dial-wrap">
          <svg class="gauge-svg" viewBox="0 0 120 76">
            <!-- Outer Brass Bezel Arc -->
            <path d="M 12 64 A 48 48 0 0 1 108 64" fill="none" stroke="rgba(214,168,86,0.28)" stroke-width="8" stroke-linecap="round"/>
            <!-- Golden Boiler Pressure Sweet-Spot Arc (68% - 95%) -->
            <path d="M 86 24 A 48 48 0 0 1 107 57" fill="none" stroke="#f2c45a" stroke-width="8" stroke-linecap="round"/>
            <!-- Redline Overpressure Tip -->
            <path d="M 107 57 A 48 48 0 0 1 108 64" fill="none" stroke="#d94b3b" stroke-width="8" stroke-linecap="round"/>
            <!-- Engraved Inner Ring -->
            <path d="M 22 64 A 38 38 0 0 1 98 64" fill="none" stroke="rgba(244,234,212,0.16)" stroke-width="1"/>
            <!-- Swinging Brass/Crimson Pressure Needle -->
            <line id="hud-gauge-needle" x1="60" y1="64" x2="22" y2="52" stroke="#f5d27a" stroke-width="3" stroke-linecap="round"/>
            <circle cx="60" cy="64" r="5.5" fill="#cfa050" stroke="#201610" stroke-width="2"/>
          </svg>
          <div class="gauge-speed" id="hud-gauge-speed">0</div>
          <div class="gauge-unit">KM/H · PSI</div>
          <div class="gauge-state-tag" id="hud-gauge-state" hidden>SWEET SPOT</div>
        </div>
        <div class="sight-tubes">
          <div class="sight-tube">
            <div class="tube-val" id="hud-coal-val">100</div>
            <div class="tube-glass"><div class="tube-fill coal" id="hud-coal-fill" style="height:100%"></div></div>
            <div class="tube-label">COAL</div>
          </div>
          <div class="sight-tube">
            <div class="tube-val" id="hud-water-val">100</div>
            <div class="tube-glass"><div class="tube-fill water" id="hud-water-fill" style="height:100%"></div></div>
            <div class="tube-label">H2O</div>
          </div>
        </div>
      </div>

      <div class="modal-backdrop hud-interactive" id="hud-modal-backdrop" data-close-backdrop="true" hidden>
        <div class="modal-box">
          <div class="modal-header">
            <div class="modal-tabs">
              <button class="brass-btn" data-open-modal="stable" id="hud-tab-stable">Stable</button>
              <button class="brass-btn" data-open-modal="breed" id="hud-tab-breed">Cross-Breed</button>
              <button class="brass-btn" data-open-modal="upgrades" id="hud-tab-upgrades">Gear Shop</button>
              <button class="brass-btn" data-open-modal="map" id="hud-tab-map">Valley Map</button>
              <button class="brass-btn" data-open-modal="multiplayer" id="hud-tab-mp">Posse Room</button>
            </div>
            <button class="brass-btn" data-action="close-modal">Close [ESC]</button>
          </div>
          <div class="modal-body" id="hud-modal-body"></div>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(`#${id}`)!;
    this.elGold = q('hud-gold');
    this.elTrophies = q('hud-trophies');
    this.elMountLabel = q('hud-mount');
    this.elCompassTrack = q('hud-compass-track');
    this.elCompassRegion = q('hud-compass-region');

    this.elNetDot = q('hud-net-dot');
    this.elNetText = q('hud-net-text');
    this.elStableCount = q('hud-stable-btn');
    this.elCamLabel = q('hud-cam-label');
    this.elQualityLabel = q('hud-quality-label');
    this.elMuteBtn = q('hud-mute-btn');

    this.elBanner = q('hud-banner');
    this.elBannerTitle = q('hud-banner-title');
    this.elBannerSub = q('hud-banner-sub');
    this.elToast = q('hud-toast');

    this.elRaceCard = q('hud-race-card');
    this.elRaceBig = q('hud-race-big');
    this.elRaceMeta = q('hud-race-meta');
    this.elRaceAgainBtn = q('hud-race-again');

    this.elHuntPanel = q('hud-hunt-panel');
    this.elHuntTitle = q('hud-hunt-title');
    this.elHuntPhase = q('hud-hunt-phase');
    this.elHuntSub = q('hud-hunt-sub');
    this.elSkillBar = q('hud-skill-bar');
    this.elSkillNeedle = q('hud-skill-needle');
    this.elHuntTrack = q('hud-hunt-track');
    this.elHuntFill = q('hud-hunt-fill');
    this.elTensionRow = q('hud-tension-row');
    this.elTensionFill = q('hud-tension-fill');
    this.elRallyBtn = q('hud-rally-btn');
    this.elCutRopeBtn = q('hud-cut-rope-btn');

    this.elMountBtn = q('hud-mount-btn');
    this.elFairRaceBtn = q('hud-fair-race-btn');
    this.elCorralBtn = q('hud-corral-btn');
    this.elSpaceHint = q('hud-space-hint');

    this.elBrassCluster = q('hud-brass-cluster');
    this.elGaugeNeedle = this.root.querySelector<SVGLineElement>('#hud-gauge-needle')!;
    this.elGaugeSpeed = q('hud-gauge-speed');
    this.elGaugeState = q('hud-gauge-state');
    this.elCoalFill = q('hud-coal-fill');
    this.elCoalVal = q('hud-coal-val');
    this.elWaterFill = q('hud-water-fill');
    this.elWaterVal = q('hud-water-val');

    this.elModalBackdrop = q('hud-modal-backdrop');
    this.elModalTabStable = q('hud-tab-stable');
    this.elModalTabBreed = q('hud-tab-breed');
    this.elModalTabUpgrades = q('hud-tab-upgrades');
    this.elModalTabMap = q('hud-tab-map');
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
      this.closeModal();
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
    } else if (action === 'camera') {
      this.engine.cycleCameraMode();
    } else if (action === 'quality') {
      this.engine.cycleQualityTier();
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
      this.engine.showToast('Copied posse invite link!');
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

  private renderCompass(headingDeg: number, pips: CompassPip[]): void {
    const fovDeg = 128; // Horizontal span shown across the compass ribbon
    const parts: string[] = [];

    for (const c of CARDINALS) {
      let rel = (c.deg - headingDeg) % 360;
      if (rel > 180) rel -= 360;
      if (rel < -180) rel += 360;
      if (Math.abs(rel) > fovDeg * 0.52) continue;
      const pct = 50 + (rel / fovDeg) * 100;
      parts.push(
        `<span class="compass-tick${c.major ? ' major' : ''}" style="left:${pct.toFixed(1)}%">${c.label}</span>`,
      );
    }

    // Prioritize active hunt target first, then landmarks, suppressing colliding labels within 19°!
    const orderedPips = [...pips].sort((a, b) =>
      a.kind === 'hunt' ? -1 : b.kind === 'hunt' ? 1 : a.dist - b.dist,
    );
    const placedBearings: number[] = [];
    for (const p of orderedPips) {
      if (Math.abs(p.bearingDeg) > fovDeg * 0.45) continue;
      if (placedBearings.some((b) => Math.abs(b - p.bearingDeg) < 19)) continue;
      placedBearings.push(p.bearingDeg);
      const pct = 50 + (p.bearingDeg / fovDeg) * 100;
      const cls = p.kind === 'river' ? ' river' : p.kind === 'hunt' ? ' hunt' : '';
      parts.push(
        `<span class="compass-pip${cls}" style="left:${pct.toFixed(1)}%">${escapeHtml(p.label)} ${p.dist}m</span>`,
      );
    }

    this.elCompassTrack.innerHTML = parts.join('');
  }

  render(snap: HudSnapshot): void {
    this.lastSnap = snap;

    this.elGold.textContent = `$${snap.gold}`;
    this.elTrophies.textContent = `CUPS ${snap.trophies}`;
    this.elMountLabel.textContent = snap.activeMount.name;
    this.elCompassRegion.textContent = BIOME_LABELS[snap.biome] ?? snap.biome;
    this.renderCompass(snap.headingDeg, snap.compassPips);

    this.elNetDot.className = `net-dot ${snap.netStatus}`;
    this.elNetText.textContent =
      snap.netStatus === 'connected' ? `${snap.roomId} (${snap.playerCount})` : 'SOLO';
    this.elStableCount.innerHTML = `${ICON_BOOK}<span>Ranch (${snap.stable.length})</span>`;
    this.elCamLabel.textContent = snap.cameraMode.toUpperCase();
    this.elQualityLabel.textContent = snap.qualityTier.toUpperCase();
    this.elMuteBtn.innerHTML = snap.muted ? ICON_SOUND_OFF : ICON_SOUND_ON;

    // Diegetic Brass Pressure Dial & Coal/Water Glass Sight-Tubes
    this.elBrassCluster.hidden = false;
    const psiRatio = Math.max(0, Math.min(1, snap.boilerPressure / 100));
    const needleAng = Math.PI * (1 - psiRatio); // PI (left = 0 PSI) -> 0 (right = 100 PSI)
    const nx = 60 + Math.cos(needleAng) * 40;
    const ny = 64 - Math.sin(needleAng) * 40;
    this.elGaugeNeedle.setAttribute('x2', nx.toFixed(1));
    this.elGaugeNeedle.setAttribute('y2', ny.toFixed(1));
    this.elGaugeNeedle.setAttribute(
      'stroke',
      snap.boilerPressure >= 95 ? '#e85a47' : snap.inSweetSpot ? '#f5d27a' : '#e6d8be',
    );
    this.elGaugeSpeed.textContent = String(snap.speedKmh);

    if (snap.airborne) {
      this.elGaugeState.hidden = false;
      this.elGaugeState.className = 'gauge-state-tag drift';
      this.elGaugeState.textContent = 'AIRBORNE';
    } else if (snap.drifting) {
      this.elGaugeState.hidden = false;
      this.elGaugeState.className = 'gauge-state-tag drift';
      this.elGaugeState.textContent = snap.driftCharge >= 0.34 ? 'DRIFT SURGE READY' : 'POWERSLIDE';
    } else if (snap.inSweetSpot && snap.mode === 'mounted') {
      this.elGaugeState.hidden = false;
      this.elGaugeState.className = 'gauge-state-tag';
      this.elGaugeState.textContent = 'SWEET SPOT +18%';
    } else if (snap.refillingWater) {
      this.elGaugeState.hidden = false;
      this.elGaugeState.className = 'gauge-state-tag';
      this.elGaugeState.textContent = 'SCOOPING WATER';
    } else {
      this.elGaugeState.hidden = true;
    }

    this.elCoalFill.style.height = `${Math.max(2, snap.boilerCoal)}%`;
    this.elCoalFill.className = `tube-fill coal${snap.boilerCoal < 20 ? ' low' : ''}`;
    this.elCoalVal.textContent = `${snap.boilerCoal}`;
    this.elWaterFill.style.height = `${Math.max(2, snap.boilerWater)}%`;
    this.elWaterFill.className = `tube-fill water${snap.boilerWater < 20 ? ' low' : ''}`;
    this.elWaterVal.textContent = `${snap.boilerWater}`;

    // Never stack toast text on top of the cinematic title banner!
    if (snap.bannerText && !snap.toastText) {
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
          ? `READY ${Math.ceil(snap.race.countdown)}`
          : `#${snap.race.place} / ${snap.race.totalRacers}`;
      this.elRaceMeta.textContent = `LAP ${snap.race.lap} / ${snap.race.totalLaps} · ${snap.race.elapsed.toFixed(1)}s`;
      this.elRaceAgainBtn.hidden = !snap.race.finished;
    } else {
      this.elRaceCard.hidden = true;
    }

    // Context-Aware Hunt, Skill-Shot Wind-Up, & Rodeo Panel
    if (snap.lasso.active) {
      this.elHuntPanel.hidden = false;
      this.elHuntTitle.textContent = `${snap.lasso.targetIsGiant ? 'LEVIATHAN RODEO: ' : 'ROPED: '}${snap.lasso.targetName ?? ''}`;
      this.elHuntPhase.hidden = false;
      if (snap.lasso.targetStunned) {
        this.elHuntPhase.className = 'hunt-phase stunned';
        this.elHuntPhase.textContent = 'STUNNED — BRAKE [S] & TAP [SPACE] NOW!';
      } else if (snap.lasso.phase === 'surging') {
        this.elHuntPhase.className = 'hunt-phase surging';
        this.elHuntPhase.textContent = 'STEAM SURGE — EASE BRAKES / GIVE SLACK!';
      } else {
        this.elHuntPhase.className = 'hunt-phase cooling';
        this.elHuntPhase.textContent =
          snap.mode === 'mounted'
            ? 'BOILER COOLING — BRAKE [S] & TAP [SPACE] TO DRAG!'
            : 'BOILER COOLING — TAP [SPACE] TO REEL!';
      }
      this.elHuntSub.textContent = snap.lasso.targetIsGiant
        ? `${snap.lasso.targetSpecies ?? ''} · WRANGLERS: ${snap.lasso.activeWranglers} / ${snap.lasso.requiredWranglers}`
        : `${snap.lasso.targetSpecies ?? ''} · Wild Spirit Broken: ${snap.lasso.tameProgress}%`;
      this.elSkillBar.hidden = true;
      this.elHuntTrack.hidden = false;
      this.elHuntFill.className = `progress-fill${snap.lasso.targetIsGiant ? ' giant' : ''}`;
      this.elHuntFill.style.width = `${snap.lasso.tameProgress}%`;
      this.elTensionRow.hidden = false;
      const tensionPct = Math.round(snap.lasso.tension * 100);
      this.elTensionFill.style.width = `${tensionPct}%`;
      this.elTensionFill.className = `tension-fill${tensionPct > 75 ? ' danger' : ''}`;
      this.elRallyBtn.hidden = !(snap.lasso.targetIsGiant && snap.lasso.activeWranglers < 12);
      this.elCutRopeBtn.hidden = false;
    } else if (snap.lasso.windingUp) {
      this.elHuntPanel.hidden = false;
      this.elHuntTitle.textContent = `SKILL-SHOT LASSO · ${snap.nearWildTrain?.name ?? 'WILD ENGINE'}`;
      this.elHuntPhase.hidden = false;
      this.elHuntPhase.className = `hunt-phase ${snap.lasso.inSweetSpot ? 'cooling' : 'stunned'}`;
      this.elHuntPhase.textContent = snap.lasso.inSweetSpot
        ? 'RELEASE NOW — PERFECT CATCH!'
        : 'TIMING... RELEASE IN THE GREEN ZONE';
      this.elHuntSub.textContent = snap.lasso.targetHint ?? '';
      this.elSkillBar.hidden = false;
      this.elSkillNeedle.style.left = `${Math.round(snap.lasso.windCharge * 100)}%`;
      this.elHuntTrack.hidden = true;
      this.elTensionRow.hidden = true;
      this.elRallyBtn.hidden = true;
      this.elCutRopeBtn.hidden = true;
    } else if (snap.lasso.canRallyPosse) {
      this.elHuntPanel.hidden = false;
      this.elHuntTitle.textContent = 'IRON LEVIATHAN SPOTTED';
      this.elHuntPhase.hidden = true;
      this.elHuntSub.textContent = 'Takes 12 wranglers to bring down a Giant — rally AI cowboys or friends!';
      this.elSkillBar.hidden = true;
      this.elHuntTrack.hidden = true;
      this.elTensionRow.hidden = true;
      this.elRallyBtn.hidden = false;
      this.elCutRopeBtn.hidden = true;
    } else if (snap.nearWildTrain && !snap.race.active) {
      this.elHuntPanel.hidden = false;
      this.elHuntTitle.textContent = `${snap.nearWildTrain.name} · ${snap.nearWildTrain.species} (${snap.nearWildTrain.dist}m)`;
      this.elHuntPhase.hidden = !snap.nearWildTrain.stunned;
      if (snap.nearWildTrain.stunned) {
        this.elHuntPhase.className = 'hunt-phase stunned';
        this.elHuntPhase.textContent = 'STUNNED — HOLD & RELEASE [SPACE] TO ROPE!';
      }
      this.elHuntSub.textContent = snap.lasso.targetHint ?? '';
      this.elSkillBar.hidden = true;
      this.elHuntTrack.hidden = true;
      this.elTensionRow.hidden = true;
      this.elRallyBtn.hidden = true;
      this.elCutRopeBtn.hidden = true;
    } else {
      this.elHuntPanel.hidden = true;
    }

    this.elMountBtn.textContent =
      snap.mode === 'mounted' ? 'Dismount [E]' : `Mount ${snap.activeMount.name} [E]`;
    this.elFairRaceBtn.hidden = !(snap.nearFair && !snap.race.active);
    this.elCorralBtn.hidden = !snap.nearCorral;
    this.elSpaceHint.textContent = snap.lasso.active
      ? 'Cinch Rope'
      : snap.lasso.canLassoMounted || snap.mode === 'onfoot'
        ? 'Hold & Release Lasso'
        : 'Whistle Boost';

    if (this.activeModal) {
      this.elModalBackdrop.hidden = false;
      this.elModalTabStable.textContent = `Stable (${snap.stable.length})`;
      this.elModalTabStable.className = `brass-btn${this.activeModal === 'stable' ? ' primary' : ''}`;
      this.elModalTabBreed.className = `brass-btn${this.activeModal === 'breed' ? ' primary' : ''}`;
      this.elModalTabUpgrades.className = `brass-btn${this.activeModal === 'upgrades' ? ' primary' : ''}`;
      this.elModalTabMap.className = `brass-btn${this.activeModal === 'map' ? ' primary' : ''}`;
      this.elModalTabMp.className = `brass-btn${this.activeModal === 'multiplayer' ? ' primary' : ''}`;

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
    } else if (this.activeModal === 'map') {
      this.elModalBody.innerHTML = this.renderValleyMapTab(snap);
    } else if (this.activeModal === 'multiplayer') {
      this.elModalBody.innerHTML = this.renderMultiplayerTab(snap);
    }
  }

  private renderValleyMapTab(snap: HudSnapshot): string {
    const spots: { key: string; name: string; desc: string }[] = [
      {
        key: 'prairie',
        name: 'Redrock Meadow',
        desc: 'Wild 4-4-0 Mustang herds grazing along the sunlit homestead road.',
      },
      {
        key: 'river',
        name: 'Sunlit River Ford',
        desc: 'Shallow turquoise river crossing — splash through to refill Boiler Water.',
      },
      {
        key: 'cliffs',
        name: 'Echo Mesa Switchback',
        desc: 'Ring Brass Bell [H] to lure Cog Climbers down, or scale to Apex Summit Coal.',
      },
      {
        key: 'giants',
        name: 'Giant Lagoon Basin',
        desc: 'Home of Iron Leviathan — press [P] to rally a 12-Wrangler Posse.',
      },
      {
        key: 'fair',
        name: 'Redrock County Fair',
        desc: '3-Lap dirt oval derby against 5 rival locomotives for gold & trophies.',
      },
      {
        key: 'ranch',
        name: 'Iron Horse Ranch',
        desc: 'Free Coal & Water top-off at the Water Tower, Cross-Breeding Corral & Gear.',
      },
    ];
    return `
      <div style="font-size:13px;color:var(--parchment-dim);">
        Follow the red-dirt valley roads &amp; top horizon compass — or dispatch directly to any Redrock Valley landmark below.
        Current location: <strong style="color:var(--brass-bright)">${escapeHtml(BIOME_LABELS[snap.biome] ?? snap.biome)}</strong> (${snap.coords.x}, ${snap.coords.z})
      </div>
      <div class="valley-map-grid">
        ${spots
          .map(
            (s) => `
          <div class="train-card">
            <div class="serif" style="font-weight:900;font-size:15px;color:var(--brass-bright)">${s.name}</div>
            <div style="font-size:12px;color:var(--parchment-dim);flex:1">${s.desc}</div>
            <button class="brass-btn primary" data-warp="${s.key}">Ride To ${s.name}</button>
          </div>
        `,
          )
          .join('')}
      </div>
    `;
  }

  private renderStableTab(snap: HudSnapshot): string {
    return `
      <div style="font-size:13px;color:var(--parchment-dim);">
        Your tamed &amp; cross-bred locomotives save automatically. Switch active mount anytime (or press <span class="kbd">1-9</span>).
      </div>
      <div class="stable-grid">
        ${snap.stable.map((g, idx) => this.renderTrainCard(g, idx, idx === snap.activeMountIndex)).join('')}
      </div>
    `;
  }

  private renderTrainCard(g: LocomotiveGenome, idx: number, isActive: boolean): string {
    const traits: string[] = [];
    if (g.hasCogGears || g.stats.cliffGrip >= 60) traits.push('Cliff Climber');
    if (g.hasStreamlineCowl) traits.push('Streamlined');
    if (g.hasTender) traits.push('Coal Tender');
    if (g.scale >= 2.0) traits.push('Colossal Giant');
    if (g.breed === 'hybrid') traits.push(`Gen-${g.generation} Hybrid`);

    return `
      <div class="train-card ${isActive ? 'active' : ''}">
        <div class="swatch-row">
          <div class="swatch" style="background:${g.primaryColor}">
            <div class="swatch-stripe" style="background:${g.secondaryColor}"></div>
          </div>
          <div>
            <div class="serif" style="font-weight:900;font-size:15px;color:${isActive ? 'var(--brass-bright)' : 'var(--parchment)'}">${escapeHtml(g.name)}</div>
            <div style="font-size:11.5px;color:var(--parchment-dim)">${escapeHtml(g.speciesTitle)}</div>
          </div>
        </div>
        ${
          g.parents
            ? `<div style="font-size:11px;color:#f0cfa0">Lineage: ${escapeHtml(g.parents[0])} × ${escapeHtml(g.parents[1])}</div>`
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
          <button class="brass-btn ${isActive ? '' : 'primary'}" style="flex:1;justify-content:center;" data-select-mount="${idx}">
            ${isActive ? 'Active Mount' : 'Ride This Engine'}
          </button>
        </div>
      </div>
    `;
  }

  private renderBreedTab(snap: HudSnapshot, canBreedNow: boolean): string {
    if (!canBreedNow) {
      return `
        <div style="padding:20px;border:1px dashed var(--brass-border);border-radius:5px;text-align:center;">
          <div class="serif" style="font-size:18px;font-weight:900;color:var(--brass-bright);margin-bottom:6px;">
            WRANGLE ONE MORE ENGINE TO BREED
          </div>
          <div style="font-size:13.5px;color:var(--parchment-dim);margin-bottom:14px;">
            You currently have <strong>${snap.stable.length}</strong> locomotive in your stable (${escapeHtml(snap.stable[0]?.name ?? 'BLUEY')}).
            Chase down any wild 4-4-0, Echo Mesa Climber, Painted Gorge Streamliner, or Giant Leviathan, then return to cross-breed a hybrid!
          </div>
          <button class="brass-btn primary" data-action="close-modal">Return to Redrock Valley</button>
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
      <div style="font-size:13px;color:var(--parchment-dim);">
        Cross any two breeds in Iron Horse Ranch Corral to forge a <strong>Hybrid Locomotive</strong> with combined traits and hybrid vigor.
      </div>
      <div class="breed-layout">
        <div class="train-card">
          <div class="serif" style="font-weight:900;color:var(--brass-bright)">PARENT A</div>
          <select class="field-select" id="breed-parent-a">${optionsHtml(this.breedParentA)}</select>
          ${statRow('Speed', pA.stats.topSpeed, 44)}
          ${statRow('Power', pA.stats.power, 100)}
          ${statRow('Cliff Grip', pA.stats.cliffGrip, 100)}
        </div>
        <div class="train-card">
          <div class="serif" style="font-weight:900;color:var(--brass-bright)">PARENT B</div>
          <select class="field-select" id="breed-parent-b">${optionsHtml(this.breedParentB)}</select>
          ${statRow('Speed', pB.stats.topSpeed, 44)}
          ${statRow('Power', pB.stats.power, 100)}
          ${statRow('Cliff Grip', pB.stats.cliffGrip, 100)}
        </div>
      </div>

      <div class="train-card active">
        <div class="serif" style="font-weight:900;color:var(--brass-bright)">PREDICTED HYBRID OFFSPRING</div>
        <div class="trait-chips">
          <span class="trait-chip gold">Est. Speed ~${estSpeed}</span>
          <span class="trait-chip gold">Est. Power ~${estPower}</span>
          ${inheritsCliff ? '<span class="trait-chip">Inherits Cliff-Climbing Cogs</span>' : ''}
          ${inheritsStreamline ? '<span class="trait-chip">Inherits Streamlined Cowl</span>' : ''}
          <span class="trait-chip">Gen-${Math.max(pA.generation, pB.generation) + 1}</span>
        </div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:6px;flex-wrap:wrap;">
          <input
            type="text"
            id="breed-custom-name"
            class="field-input"
            style="flex:1;min-width:190px;"
            maxlength="14"
            placeholder="Optional nameplate (e.g. CANYON BULLET)"
            value="${escapeHtml(this.breedCustomName)}"
          />
          <button
            class="brass-btn primary"
            data-action="do-breed"
            ${this.breedParentA === this.breedParentB ? 'disabled' : ''}
          >
            Breed in Ranch Corral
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
      <div style="font-size:13px;color:var(--parchment-dim);">
        Spend bounty gold, freight crate loot, and derby winnings on wrangling gear. Available Gold: <strong style="color:var(--brass-bright)">$${snap.gold}</strong>
      </div>
      <div class="breed-layout">
        <div class="train-card">
          <div class="serif" style="font-weight:900;color:var(--brass-bright)">LASSO RIG · TIER ${snap.lassoTier}/3</div>
          <div style="font-size:15px;font-weight:700;">${escapeHtml(curLasso.name)}</div>
          <div style="font-size:12px;color:var(--parchment-dim);">${escapeHtml(curLasso.description)}</div>
          ${
            nextLasso
              ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--brass-soft);">
              <div style="font-size:12px;color:var(--brass-bright);font-weight:700;">NEXT: ${escapeHtml(nextLasso.name)} ($${nextLasso.cost})</div>
              <div style="font-size:12px;color:var(--parchment-dim);margin:4px 0 8px;">${escapeHtml(nextLasso.description)}</div>
              <button
                class="brass-btn primary"
                data-buy-upgrade="lasso"
                ${snap.gold < nextLasso.cost ? 'disabled' : ''}
              >
                Buy ${escapeHtml(nextLasso.name)} — $${nextLasso.cost}
              </button>
            </div>
          `
              : `<div class="trait-chip gold" style="margin-top:8px;">MAX TIER EQUIPPED</div>`
          }
        </div>

        <div class="train-card">
          <div class="serif" style="font-weight:900;color:var(--brass-bright)">BOILER TUNING · TIER ${snap.boilerTier}/3</div>
          <div style="font-size:15px;font-weight:700;">${escapeHtml(curBoiler.name)}</div>
          <div style="font-size:12px;color:var(--parchment-dim);">${escapeHtml(curBoiler.description)}</div>
          ${
            nextBoiler
              ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--brass-soft);">
              <div style="font-size:12px;color:var(--brass-bright);font-weight:700;">NEXT: ${escapeHtml(nextBoiler.name)} ($${nextBoiler.cost})</div>
              <div style="font-size:12px;color:var(--parchment-dim);margin:4px 0 8px;">${escapeHtml(nextBoiler.description)}</div>
              <button
                class="brass-btn primary"
                data-buy-upgrade="boiler"
                ${snap.gold < nextBoiler.cost ? 'disabled' : ''}
              >
                Install ${escapeHtml(nextBoiler.name)} — $${nextBoiler.cost}
              </button>
            </div>
          `
              : `<div class="trait-chip gold" style="margin-top:8px;">MAX TIER EQUIPPED</div>`
          }
        </div>
      </div>
    `;
  }

  private renderMultiplayerTab(snap: HudSnapshot): string {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(snap.roomId)}`;
    return `
      <div style="font-size:13.5px;color:var(--parchment-dim);">
        Ride Redrock Valley with up to <strong>12 wranglers</strong> to bring down Iron Leviathan together, or press <span class="kbd">P</span> solo to rally AI cowboys.
      </div>
      <div class="train-card">
        <div class="serif" style="font-weight:900;color:var(--brass-bright)">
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
          <button class="brass-btn primary" data-action="join-room">Switch Room</button>
          <button class="brass-btn" data-action="copy-invite">Copy Invite Link</button>
        </div>
        <div style="font-size:12px;color:var(--turquoise);word-break:break-all;margin-top:4px;">${escapeHtml(inviteUrl)}</div>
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
      <span style="text-align:right;color:var(--parchment);font-weight:700">${val}</span>
    </div>
  `;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
