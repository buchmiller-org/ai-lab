/* ============================================
   Asteroid Miner — Game Logic
   ============================================ */

(function () {
  'use strict';

  // ─── Config ───────────────────────────────────────────
  const SAVE_KEY = 'arcade.asteroid-miner.save';
  const LEGACY_SAVE_KEY = 'asteroid_miner_save';
  const TICK_MS = 100;
  const AUTOSAVE_MS = 5000;
  const MAX_OFFLINE_SEC = 28800; // 8 hours cap
  const PRESTIGE_BASE_CREDITS = 10000;
  const PRESTIGE_CRYSTAL_BONUS = 0.25; // +25% global yield per Exo-Crystal
  const FRENZY_DURATION = 15; // seconds
  const FRENZY_MULT = 5;

  const DEPTH_TIERS = [
    { threshold: 0,       name: 'Rocky',       colors: ['#a855f7', '#c084fc', '#d8b4fe'] },
    { threshold: 100,     name: 'Crystalline', colors: ['#38bdf8', '#67e8f9', '#06d6a0'] },
    { threshold: 1000,    name: 'Molten Core', colors: ['#facc15', '#fbbf24', '#f59e0b'] },
    { threshold: 10000,   name: 'Rose Anomaly',colors: ['#f472b6', '#fb7185', '#f43f5e'] },
    { threshold: 100000,  name: 'Singularity', colors: ['#06d6a0', '#34d399', '#a3e635'] },
    { threshold: 1000000, name: 'Abyssal Core',colors: ['#c084fc', '#818cf8', '#f0abfc'] }
  ];

  const RESONANCE_TIERS = [
    { min: 0,  label: 'RESONANCE', mult: 1.0, cls: '' },
    { min: 35, label: 'SURGE',     mult: 1.5, cls: 'resonance--surge' },
    { min: 65, label: 'HYPER',     mult: 2.0, cls: 'resonance--hyper' },
    { min: 90, label: 'OVERDRIVE', mult: 3.0, cls: 'resonance--overdrive' }
  ];

  const RIG_MILESTONES = [10, 25, 50, 75, 100, 150, 200];
  const BUY_MODES = ['1', '10', 'max'];

  // Rebalanced upgrade definitions with complementary synergies
  const UPGRADES = [
    {
      id: 'drill',
      name: 'Mining Drill',
      icon: '⛏️',
      desc: 'Automated drill · +0.5% all CPS each',
      baseCost: 15,
      costMult: 1.12,
      cps: 0.4
    },
    {
      id: 'scanner',
      name: 'Ore Scanner',
      icon: '📡',
      desc: '+1 base tap & +1% of CPS per tap',
      baseCost: 75,
      costMult: 1.15,
      clickBonus: 1
    },
    {
      id: 'excavator',
      name: 'Excavator Bot',
      icon: '🤖',
      desc: 'Mines passively · +4% Refinery output each',
      baseCost: 400,
      costMult: 1.14,
      cps: 3.5
    },
    {
      id: 'refinery',
      name: 'Ore Refinery',
      icon: '🏭',
      desc: 'Refines ore · +3% Probe & Quantum each',
      baseCost: 2500,
      costMult: 1.15,
      cps: 18
    },
    {
      id: 'deepcore',
      name: 'Deep Core Probe',
      icon: '🔬',
      desc: 'Core extractor · +6% to Drill, Bot & Refinery',
      baseCost: 14000,
      costMult: 1.16,
      cps: 85
    },
    {
      id: 'quantum',
      name: 'Quantum Extractor',
      icon: '⚛️',
      desc: 'Dimensional rig · +4% all CPS & tap each',
      baseCost: 85000,
      costMult: 1.17,
      cps: 420
    }
  ];

  // Achievements
  const ACHIEVEMENTS = [
    { id: 'first_click',   name: 'First Strike',     desc: 'Mine your first mineral.',            check: s => s.totalClicks >= 1 },
    { id: 'clicks_100',    name: 'Persistent Miner', desc: 'Strike 100 times.',                   check: s => s.totalClicks >= 100 },
    { id: 'clicks_1000',   name: 'Click Maniac',     desc: 'Strike 1,000 times.',                 check: s => s.totalClicks >= 1000 },
    { id: 'credits_1k',    name: 'Thousandaire',     desc: 'Earn 1,000 total credits.',           check: s => s.totalCredits >= 1000 },
    { id: 'credits_100k',  name: 'Space Baron',      desc: 'Earn 100,000 total credits.',         check: s => s.totalCredits >= 100000 },
    { id: 'credits_1m',    name: 'Galactic Mogul',   desc: 'Earn 1,000,000 total credits.',       check: s => s.totalCredits >= 1000000 },
    { id: 'depth_3',       name: 'Deep Driller',     desc: 'Reach Depth 3.',                      check: s => s.depth >= 3 },
    { id: 'depth_5',       name: 'Core Breaker',     desc: 'Reach Depth 5.',                      check: s => s.depth >= 5 },
    { id: 'first_upgrade', name: 'Automation',       desc: 'Purchase your first upgrade.',        check: s => Object.values(s.upgrades).some(v => v > 0) },
    { id: 'all_upgrades',  name: 'Full Arsenal',     desc: 'Own at least one of every upgrade.',  check: s => UPGRADES.every(u => (s.upgrades[u.id] || 0) > 0) },
    { id: 'comet_hunter',  name: 'Comet Hunter',     desc: 'Intercept a drifting space comet.',   check: s => s.cometsCaught >= 1 },
    { id: 'first_warp',    name: 'Belt Hopper',      desc: 'Complete your first Sector Jump.',    check: s => s.prestigeCount >= 1 }
  ];

  // ─── State ────────────────────────────────────────────
  let state = createFreshState();
  let resonance = 0; // 0..100
  let resonanceGrace = 0;
  let lastResonanceTier = 0;
  let frenzyTimeLeft = 0;
  let pendingModalAction = null;

  function createFreshState() {
    const upgrades = {};
    UPGRADES.forEach(u => { upgrades[u.id] = 0; });
    return {
      credits: 0,
      runCredits: 0,
      totalCredits: 0,
      totalClicks: 0,
      depth: 1,
      upgrades: upgrades,
      achievements: [],
      prestigeCrystals: 0,
      prestigeCount: 0,
      cometsCaught: 0,
      buyMode: '1',
      lastSavedAt: Date.now()
    };
  }

  function sanitizeNonNeg(val, fallback) {
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 ? num : fallback;
  }

  // ─── DOM refs ─────────────────────────────────────────
  const $container       = document.getElementById('game-container');
  const $creditsItem     = document.getElementById('hud-credits-item');
  const $credits         = document.getElementById('hud-credits');
  const $depth           = document.getElementById('hud-depth');
  const $depthName       = document.getElementById('hud-depth-name');
  const $cps             = document.getElementById('hud-cps');
  const $crystalsItem    = document.getElementById('hud-crystals-item');
  const $crystals        = document.getElementById('hud-crystals');
  const $crystalsBonus   = document.getElementById('hud-crystals-bonus');
  const $frenzyBanner    = document.getElementById('frenzy-banner');
  const $frenzyTimer     = document.getElementById('frenzy-timer');
  const $frenzyBar       = document.getElementById('frenzy-bar');
  const $asteroid        = document.getElementById('asteroid');
  const $body            = document.getElementById('asteroid-body');
  const $glow            = document.getElementById('asteroid-glow');
  const $zone            = document.getElementById('asteroid-zone');
  const $resonanceWrap   = document.getElementById('resonance-wrap');
  const $resonanceTier   = document.getElementById('resonance-tier');
  const $resonanceMult   = document.getElementById('resonance-mult');
  const $resonanceFill   = document.getElementById('resonance-fill');
  const $depthProgText   = document.getElementById('depth-progress-text');
  const $depthProgFill   = document.getElementById('depth-progress-fill');
  const $prestigePanel   = document.getElementById('prestige-panel');
  const $prestigeSector  = document.getElementById('prestige-sector');
  const $prestigeSummary = document.getElementById('prestige-summary');
  const $prestigeGain    = document.getElementById('prestige-gain');
  const $btnPrestige     = document.getElementById('btn-prestige');
  const $list            = document.getElementById('upgrades-list');
  const $toasts          = document.getElementById('toast-area');
  const $starCanvas      = document.getElementById('starfield-canvas');
  const $btnMute         = document.getElementById('btn-mute');
  const $btnReset        = document.getElementById('btn-reset');
  const $btnBuy1         = document.getElementById('btn-buy-1');
  const $btnBuy10        = document.getElementById('btn-buy-10');
  const $btnBuyMax       = document.getElementById('btn-buy-max');
  const $confirmModal    = document.getElementById('confirm-modal');
  const $confirmBackdrop = document.getElementById('confirm-backdrop');
  const $confirmTitle    = document.getElementById('confirm-title');
  const $confirmDesc     = document.getElementById('confirm-desc');
  const $btnCancel       = document.getElementById('btn-confirm-cancel');
  const $btnOk           = document.getElementById('btn-confirm-ok');

  // ─── Starfield & Comets (HiDPI) ───────────────────────
  const starCtx = $starCanvas.getContext('2d');
  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = 1;
  let stars = [];
  let comets = [];
  let canvasSparks = [];
  let nextCometTimer = randomRange(18, 26);
  let lastCometType = 'plasma';

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function resizeStarCanvas() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    $starCanvas.width = Math.floor(viewW * dpr);
    $starCanvas.height = Math.floor(viewH * dpr);
    starCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initStarfield() {
    resizeStarCanvas();
    stars = [];
    const count = Math.max(45, Math.min(240, Math.floor((viewW * viewH) / 3600)));
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        r: Math.random() * 1.5 + 0.35,
        speed: Math.random() * 16 + 4, // px/sec
        alpha: Math.random() * 0.6 + 0.2,
        twinkleSpeed: Math.random() * 2.2 + 0.8,
        twinklePhase: Math.random() * Math.PI * 2
      });
    }
  }

  function spawnComet() {
    const fromLeft = Math.random() < 0.5;
    const type = lastCometType === 'gold' ? 'plasma' : 'gold';
    lastCometType = type;

    const startY = randomRange(viewH * 0.12, viewH * 0.52);
    const endY = Math.max(48, Math.min(viewH * 0.62, startY + randomRange(-110, 110)));
    const startX = fromLeft ? -36 : viewW + 36;
    const endX = fromLeft ? viewW + 48 : -48;
    const travelTime = randomRange(8.5, 12.0);
    const dx = endX - startX;
    const dy = endY - startY;

    comets.push({
      x: startX,
      y: startY,
      vx: dx / travelTime,
      vy: dy / travelTime,
      radius: 13,
      type: type,
      age: 0,
      tail: []
    });

    if (window.AMAudio) window.AMAudio.playCometAlert();
  }

  function spawnCanvasBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = randomRange(50, 220);
      canvasSparks.push({
        x: x,
        y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: randomRange(1.8, 4.2),
        life: randomRange(0.45, 0.85),
        maxLife: 0.85,
        color: color
      });
    }
  }

  function stepAndDrawStarfield(dt, elapsedSec) {
    starCtx.clearRect(0, 0, viewW, viewH);

    // Stars
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(elapsedSec * s.twinkleSpeed + s.twinklePhase));
      starCtx.beginPath();
      starCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      starCtx.fillStyle = `rgba(200, 215, 255, ${(s.alpha * twinkle).toFixed(3)})`;
      starCtx.fill();

      s.y += s.speed * dt;
      if (s.y > viewH + 3) {
        s.y = -3;
        s.x = Math.random() * viewW;
      }
    }

    // Comet spawn countdown
    if (comets.length === 0) {
      nextCometTimer -= dt;
      if (nextCometTimer <= 0) {
        spawnComet();
        nextCometTimer = randomRange(35, 55);
      }
    }

    // Update & render drifting comets
    for (let i = comets.length - 1; i >= 0; i--) {
      const c = comets[i];
      c.age += dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;

      c.tail.push({ x: c.x, y: c.y });
      if (c.tail.length > 26) c.tail.shift();

      const isPlasma = c.type === 'plasma';
      const coreColor = isPlasma ? '#f472b6' : '#facc15';
      const trailColor = isPlasma ? 'rgba(244, 114, 182,' : 'rgba(250, 204, 21,';

      // Multi-layer tapered luminous tail
      for (let j = 0; j < c.tail.length - 1; j++) {
        const ptA = c.tail[j];
        const ptB = c.tail[j + 1];
        const frac = (j + 1) / c.tail.length;
        starCtx.beginPath();
        starCtx.moveTo(ptA.x, ptA.y);
        starCtx.lineTo(ptB.x, ptB.y);
        starCtx.strokeStyle = `${trailColor}${(frac * 0.48).toFixed(3)})`;
        starCtx.lineWidth = frac * 11;
        starCtx.lineCap = 'round';
        starCtx.stroke();
      }

      // Soft outer halo
      const haloGrad = starCtx.createRadialGradient(c.x, c.y, 1, c.x, c.y, 32);
      haloGrad.addColorStop(0, isPlasma ? 'rgba(244, 114, 182, 0.7)' : 'rgba(250, 204, 21, 0.7)');
      haloGrad.addColorStop(0.45, isPlasma ? 'rgba(168, 85, 247, 0.25)' : 'rgba(245, 158, 11, 0.25)');
      haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      starCtx.fillStyle = haloGrad;
      starCtx.beginPath();
      starCtx.arc(c.x, c.y, 32, 0, Math.PI * 2);
      starCtx.fill();

      // Target reticle ring
      const pulseR = 20 + Math.sin(c.age * 5) * 3;
      starCtx.save();
      starCtx.beginPath();
      starCtx.arc(c.x, c.y, pulseR, 0, Math.PI * 2);
      starCtx.strokeStyle = isPlasma ? 'rgba(244, 114, 182, 0.6)' : 'rgba(250, 204, 21, 0.6)';
      starCtx.lineWidth = 1.4;
      starCtx.setLineDash([4, 4]);
      starCtx.stroke();
      starCtx.restore();

      // Comet nucleus
      starCtx.beginPath();
      starCtx.arc(c.x, c.y, 7.5, 0, Math.PI * 2);
      starCtx.fillStyle = coreColor;
      starCtx.fill();

      starCtx.beginPath();
      starCtx.arc(c.x - 1.5, c.y - 1.5, 3.2, 0, Math.PI * 2);
      starCtx.fillStyle = '#ffffff';
      starCtx.fill();

      // Remove if off-screen
      if (c.x < -70 || c.x > viewW + 70 || c.y < -70 || c.y > viewH + 70) {
        comets.splice(i, 1);
      }
    }

    // Canvas sparks from caught comets
    for (let i = canvasSparks.length - 1; i >= 0; i--) {
      const sp = canvasSparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        canvasSparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.96;
      sp.vy *= 0.96;
      const alpha = Math.max(0, sp.life / sp.maxLife);
      starCtx.beginPath();
      starCtx.arc(sp.x, sp.y, sp.r * alpha, 0, Math.PI * 2);
      starCtx.fillStyle = sp.color;
      starCtx.globalAlpha = alpha;
      starCtx.fill();
      starCtx.globalAlpha = 1;
    }
  }

  window.addEventListener('resize', () => {
    resizeStarCanvas();
  });

  // ─── Formatting ───────────────────────────────────────
  function formatNum(n) {
    if (!Number.isFinite(n) || n < 0) return '0';
    if (n >= 1e12) return (n / 1e12).toFixed(2).replace(/\.00$/, '') + 'T';
    if (n >= 1e9)  return (n / 1e9).toFixed(2).replace(/\.00$/, '') + 'B';
    if (n >= 1e6)  return (n / 1e6).toFixed(2).replace(/\.00$/, '') + 'M';
    if (n >= 1e3)  return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    if (n > 0 && n < 10 && Math.abs(n - Math.round(n)) > 0.05) {
      return n.toFixed(1);
    }
    return Math.floor(n).toString();
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const remS = s % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${remS}s`;
    return `${remS}s`;
  }

  // ─── Game Calculations ────────────────────────────────
  function getPrestigeMultiplier() {
    return 1 + state.prestigeCrystals * PRESTIGE_CRYSTAL_BONUS;
  }

  function getResonanceTierIndex() {
    for (let i = RESONANCE_TIERS.length - 1; i >= 0; i--) {
      if (resonance >= RESONANCE_TIERS[i].min) return i;
    }
    return 0;
  }

  function getResonanceMultiplier() {
    return RESONANCE_TIERS[getResonanceTierIndex()].mult;
  }

  function getFrenzyMultiplier() {
    return frenzyTimeLeft > 0 ? FRENZY_MULT : 1;
  }

  function getMilestoneMultiplier(owned) {
    let mult = 1;
    for (let i = 0; i < RIG_MILESTONES.length; i++) {
      if (owned >= RIG_MILESTONES[i]) mult *= 2;
      else break;
    }
    return mult;
  }

  function getNextMilestone(owned) {
    let prev = 0;
    for (let i = 0; i < RIG_MILESTONES.length; i++) {
      const m = RIG_MILESTONES[i];
      if (owned < m) return { prev: prev, next: m };
      prev = m;
    }
    return { prev: prev, next: null };
  }

  function computePassiveCPS(upgradesMap) {
    const u = upgradesMap || state.upgrades;
    const drills = u.drill || 0;
    const excavators = u.excavator || 0;
    const refineries = u.refinery || 0;
    const probes = u.deepcore || 0;
    const quantums = u.quantum || 0;

    const drillGlobalMult = 1 + drills * 0.005;
    const quantumGlobalMult = 1 + quantums * 0.04;
    const probeBoost = 1 + probes * 0.06;
    const excavatorBoost = 1 + excavators * 0.04;
    const refineryBoost = 1 + refineries * 0.03;

    let rawCPS = 0;
    UPGRADES.forEach(def => {
      if (!def.cps) return;
      const owned = u[def.id] || 0;
      if (owned <= 0) return;

      let rigSynergy = 1;
      if (def.id === 'drill' || def.id === 'excavator') {
        rigSynergy = probeBoost;
      } else if (def.id === 'refinery') {
        rigSynergy = excavatorBoost * probeBoost;
      } else if (def.id === 'deepcore' || def.id === 'quantum') {
        rigSynergy = refineryBoost;
      }

      rawCPS += owned * def.cps * getMilestoneMultiplier(owned) * rigSynergy;
    });

    return rawCPS * drillGlobalMult * quantumGlobalMult * getPrestigeMultiplier();
  }

  function computeBaseTap(upgradesMap) {
    const u = upgradesMap || state.upgrades;
    const scanners = u.scanner || 0;
    const quantums = u.quantum || 0;
    const quantumGlobalMult = 1 + quantums * 0.04;

    const directTap = (1 + scanners * getMilestoneMultiplier(scanners)) * quantumGlobalMult * getPrestigeMultiplier();
    const cpsTap = computePassiveCPS(u) * (scanners * 0.01);
    return directTap + cpsTap;
  }

  function getClickValue() {
    return computeBaseTap(state.upgrades) * getResonanceMultiplier() * getFrenzyMultiplier();
  }

  function getCPS() {
    return computePassiveCPS(state.upgrades) * getFrenzyMultiplier();
  }

  function getUnitCost(upDef, index) {
    return Math.floor(upDef.baseCost * Math.pow(upDef.costMult, index));
  }

  function getBulkCost(upDef, count, startOwned) {
    const start = startOwned !== undefined ? startOwned : (state.upgrades[upDef.id] || 0);
    let total = 0;
    for (let i = 0; i < count; i++) {
      total += getUnitCost(upDef, start + i);
    }
    return total;
  }

  function getMaxAffordable(upDef) {
    const owned = state.upgrades[upDef.id] || 0;
    let total = 0;
    let count = 0;
    while (count < 1000) {
      const next = getUnitCost(upDef, owned + count);
      if (total + next > state.credits) break;
      total += next;
      count++;
    }
    return { count: count, cost: total };
  }

  function getPurchasePlan(upDef) {
    const mode = state.buyMode || '1';
    if (mode === 'max') {
      const maxInfo = getMaxAffordable(upDef);
      if (maxInfo.count >= 1) {
        return { qty: maxInfo.count, cost: maxInfo.cost, canBuy: true, showQtyBadge: true };
      }
      return { qty: 1, cost: getBulkCost(upDef, 1), canBuy: false, showQtyBadge: false };
    }
    const qty = mode === '10' ? 10 : 1;
    const cost = getBulkCost(upDef, qty);
    return { qty: qty, cost: cost, canBuy: state.credits >= cost, showQtyBadge: qty > 1 };
  }

  function getPendingCrystals() {
    if (state.runCredits < PRESTIGE_BASE_CREDITS) return 0;
    return Math.floor(Math.sqrt(state.runCredits / PRESTIGE_BASE_CREDITS));
  }

  function getNextCrystalThreshold(currentPending) {
    const next = currentPending + 1;
    return PRESTIGE_BASE_CREDITS * next * next;
  }

  function updateDepth(silent) {
    let d = 1;
    for (let i = DEPTH_TIERS.length - 1; i >= 0; i--) {
      if (state.runCredits >= DEPTH_TIERS[i].threshold) {
        d = i + 1;
        break;
      }
    }
    if (d !== state.depth) {
      const increased = d > state.depth;
      state.depth = d;
      updateAsteroidVisual();
      if (increased && !silent) {
        const tierInfo = DEPTH_TIERS[Math.min(d, DEPTH_TIERS.length) - 1];
        showToast(`⛏️ Depth ${d} Reached — ${tierInfo.name}!`);
        if (window.AMAudio) window.AMAudio.playDepthUp(d);
      }
    }
  }

  // ─── Visuals ──────────────────────────────────────────
  function updateAsteroidVisual() {
    const tierNum = Math.min(state.depth, 6);
    for (let i = 1; i <= 6; i++) {
      $asteroid.classList.toggle(`asteroid--tier-${i}`, i === tierNum);
    }

    const tierInfo = DEPTH_TIERS[Math.min(state.depth, DEPTH_TIERS.length) - 1];
    $glow.style.background = `radial-gradient(circle, ${tierInfo.colors[0]}3a, transparent 70%)`;
  }

  function renderResonance() {
    const tierIdx = getResonanceTierIndex();
    const tier = RESONANCE_TIERS[tierIdx];

    $resonanceFill.style.width = `${resonance.toFixed(1)}%`;
    $resonanceTier.textContent = tier.label;
    $resonanceMult.textContent = `×${tier.mult.toFixed(1)}`;

    $resonanceWrap.classList.remove('resonance--surge', 'resonance--hyper', 'resonance--overdrive');
    if (tier.cls) $resonanceWrap.classList.add(tier.cls);

    $asteroid.classList.toggle('asteroid--overdrive', tierIdx === 3);
    $body.style.setProperty('--heat', (resonance / 100).toFixed(3));
  }

  function renderDepthProgress() {
    const curIdx = Math.min(state.depth - 1, DEPTH_TIERS.length - 1);
    const curTier = DEPTH_TIERS[curIdx];
    const nextTier = DEPTH_TIERS[curIdx + 1];

    if (!nextTier) {
      $depthProgText.textContent = `Depth ${state.depth} · ${curTier.name} — Max Core Depth Reached`;
      $depthProgFill.style.width = '100%';
      return;
    }

    const span = nextTier.threshold - curTier.threshold;
    const progress = Math.max(0, Math.min(1, (state.runCredits - curTier.threshold) / span));
    const remaining = Math.max(0, nextTier.threshold - state.runCredits);
    $depthProgText.textContent = `Depth ${state.depth} · ${curTier.name} — ${formatNum(remaining)} to ${nextTier.name}`;
    $depthProgFill.style.width = `${(progress * 100).toFixed(1)}%`;
  }

  function renderFrenzyBanner() {
    if (frenzyTimeLeft <= 0) {
      $frenzyBanner.hidden = true;
      return;
    }
    $frenzyBanner.hidden = false;
    $frenzyTimer.textContent = `${frenzyTimeLeft.toFixed(1)}s`;
    $frenzyBar.style.width = `${Math.max(0, Math.min(100, (frenzyTimeLeft / FRENZY_DURATION) * 100)).toFixed(1)}%`;
  }

  function renderPrestigePanel() {
    const visible = state.runCredits >= 1000 || state.prestigeCount > 0;
    $prestigePanel.hidden = !visible;
    if (!visible) return;

    const sectorNum = state.prestigeCount + 1;
    const bonusPct = Math.round(state.prestigeCrystals * PRESTIGE_CRYSTAL_BONUS * 100);
    const pending = getPendingCrystals();

    $prestigeSector.textContent = `Sector ${sectorNum} · Deep Belt`;
    $prestigeSummary.textContent = `Owned: ${formatNum(state.prestigeCrystals)} Exo-Crystal${state.prestigeCrystals === 1 ? '' : 's'} (+${bonusPct}% global yield)`;

    if (pending > 0) {
      const nextAt = getNextCrystalThreshold(pending);
      $prestigeGain.textContent = `Ready to claim +${pending} Exo-Crystal${pending === 1 ? '' : 's'} (next at ${formatNum(nextAt)} credits)`;
      $btnPrestige.disabled = false;
      $btnPrestige.textContent = `Warp to Sector ${sectorNum + 1} (+${pending})`;
    } else {
      const need = Math.max(0, PRESTIGE_BASE_CREDITS - state.runCredits);
      $prestigeGain.textContent = `Mine ${formatNum(need)} more sector credits to claim +1 Exo-Crystal`;
      $btnPrestige.disabled = true;
      $btnPrestige.textContent = `Warp to Sector ${sectorNum + 1}`;
    }
  }

  // ─── Mining Strike & Particles ────────────────────────
  function getTapClientPoint(e) {
    if (e && typeof e.clientX === 'number' && (e.clientX !== 0 || e.clientY !== 0)) {
      return { clientX: e.clientX, clientY: e.clientY };
    }
    const r = $asteroid.getBoundingClientRect();
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  }

  function performMineStrike(clientX, clientY) {
    // Build Laser Resonance heat
    resonance = Math.min(100, resonance + 9.5);
    resonanceGrace = 0.45;
    const newTier = getResonanceTierIndex();
    if (newTier > lastResonanceTier && window.AMAudio) {
      window.AMAudio.playResonanceUp(newTier);
    }
    lastResonanceTier = newTier;

    const val = getClickValue();
    state.credits += val;
    state.runCredits += val;
    state.totalCredits += val;
    state.totalClicks++;

    // Audio
    if (window.AMAudio) {
      window.AMAudio.playMineHit(resonance / 100, state.depth);
    }

    // Shake + press bounce
    $asteroid.classList.remove('asteroid--shake');
    void $asteroid.offsetWidth;
    $asteroid.classList.add('asteroid--shake');

    spawnParticles(clientX, clientY);
    spawnDirectionalOrbs(clientX, clientY);
    spawnFloatText(clientX, clientY, val);

    $credits.classList.add('hud__value--flash');
    setTimeout(() => $credits.classList.remove('hud__value--flash'), 140);

    updateDepth(false);
    checkAchievements();
    renderResonance();
    renderHUD();
    renderUpgrades();
  }

  function onAsteroidPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const pt = getTapClientPoint(e);
    performMineStrike(pt.clientX, pt.clientY);
  }

  function spawnParticles(clientX, clientY) {
    const tierInfo = DEPTH_TIERS[Math.min(state.depth, DEPTH_TIERS.length) - 1];
    const colors = tierInfo.colors;
    const rect = $zone.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;

    const count = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'mineral-particle';
      const angle = Math.random() * Math.PI * 2;
      const dist = 42 + Math.random() * 64;
      p.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(1) + 'px');
      p.style.setProperty('--dy', (Math.sin(angle) * dist).toFixed(1) + 'px');
      p.style.left = cx + 'px';
      p.style.top = cy + 'px';
      const col = colors[Math.floor(Math.random() * colors.length)];
      p.style.background = col;
      p.style.boxShadow = `0 0 6px ${col}`;
      const size = (3 + Math.random() * 4.5).toFixed(1) + 'px';
      p.style.width = size;
      p.style.height = size;
      $zone.appendChild(p);
      setTimeout(() => p.remove(), 700);
    }
  }

  function spawnDirectionalOrbs(clientX, clientY) {
    const tierInfo = DEPTH_TIERS[Math.min(state.depth, DEPTH_TIERS.length) - 1];
    const zoneRect = $zone.getBoundingClientRect();
    const hudRect = $creditsItem.getBoundingClientRect();

    const cx = clientX - zoneRect.left;
    const cy = clientY - zoneRect.top;
    const targetX = (hudRect.left + hudRect.width / 2) - clientX;
    const targetY = (hudRect.top + hudRect.height / 2) - clientY;

    const orbCount = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < orbCount; i++) {
      const orb = document.createElement('div');
      orb.className = 'mineral-orb';
      const spreadX = (Math.random() - 0.5) * 90;
      const spreadY = -20 - Math.random() * 40;
      orb.style.setProperty('--mx', spreadX.toFixed(1) + 'px');
      orb.style.setProperty('--my', spreadY.toFixed(1) + 'px');
      orb.style.setProperty('--tx', (targetX + (Math.random() - 0.5) * 18).toFixed(1) + 'px');
      orb.style.setProperty('--ty', (targetY + (Math.random() - 0.5) * 10).toFixed(1) + 'px');
      orb.style.left = cx + 'px';
      orb.style.top = cy + 'px';
      const col = tierInfo.colors[i % tierInfo.colors.length];
      orb.style.background = col;
      orb.style.boxShadow = `0 0 8px ${col}`;
      $zone.appendChild(orb);
      setTimeout(() => orb.remove(), 600);
    }
  }

  function spawnFloatText(clientX, clientY, val) {
    const rect = $zone.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const tierInfo = DEPTH_TIERS[Math.min(state.depth, DEPTH_TIERS.length) - 1];
    const color = frenzyTimeLeft > 0 ? '#facc15' : tierInfo.colors[0];

    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = '+' + formatNum(val);
    el.style.left = cx + 'px';
    el.style.top = (cy - 12) + 'px';
    el.style.color = color;
    $zone.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  // ─── Comet Interception ───────────────────────────────
  function findCometAt(x, y) {
    for (let i = comets.length - 1; i >= 0; i--) {
      const c = comets[i];
      const dx = x - c.x;
      const dy = y - c.y;
      const hitR = c.radius + 26;
      if (dx * dx + dy * dy <= hitR * hitR) {
        return i;
      }
    }
    return -1;
  }

  function catchComet(index) {
    const c = comets[index];
    comets.splice(index, 1);
    document.body.classList.remove('comet-hover');

    state.cometsCaught++;
    if (window.AMAudio) window.AMAudio.playCometCatch(c.type);

    if (c.type === 'gold') {
      const burst = Math.max(
        25,
        Math.floor(computePassiveCPS(state.upgrades) * 25 + computeBaseTap(state.upgrades) * 20)
      );
      state.credits += burst;
      state.runCredits += burst;
      state.totalCredits += burst;
      spawnCanvasBurst(c.x, c.y, '#facc15', 26);
      showToast(`☄️ Mineral Comet! +${formatNum(burst)} Credits`, 'comet');
      updateDepth(false);
    } else {
      frenzyTimeLeft = FRENZY_DURATION;
      spawnCanvasBurst(c.x, c.y, '#f472b6', 28);
      showToast('☄️ Plasma Comet! ×5 Mining Frenzy for 15s!', 'comet');
      renderFrenzyBanner();
    }

    checkAchievements();
    renderHUD();
    renderUpgrades();
  }

  window.addEventListener('pointerdown', e => {
    if (!$confirmModal.hidden) return;
    if (e.target && e.target.closest && e.target.closest('button, a, .modal')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const idx = findCometAt(e.clientX, e.clientY);
    if (idx !== -1) {
      e.preventDefault();
      e.stopPropagation();
      catchComet(idx);
    }
  }, { capture: true });

  window.addEventListener('pointermove', e => {
    if (comets.length === 0 || !$confirmModal.hidden) {
      document.body.classList.remove('comet-hover');
      return;
    }
    const over = findCometAt(e.clientX, e.clientY) !== -1;
    document.body.classList.toggle('comet-hover', over);
  }, { passive: true });

  // ─── Upgrade Handling ─────────────────────────────────
  function buyUpgrade(upDef) {
    const plan = getPurchasePlan(upDef);
    if (!plan.canBuy || plan.qty <= 0) return false;

    const prevOwned = state.upgrades[upDef.id] || 0;
    const prevMult = getMilestoneMultiplier(prevOwned);
    const nextOwned = prevOwned + plan.qty;
    const nextMult = getMilestoneMultiplier(nextOwned);

    state.credits -= plan.cost;
    state.upgrades[upDef.id] = nextOwned;

    if (nextMult > prevMult) {
      showToast(`⚡ ${upDef.name} Overclock! ×${nextMult} output at ${nextOwned} owned`, 'prestige');
      if (window.AMAudio) window.AMAudio.playResonanceUp(2);
    } else if (window.AMAudio) {
      window.AMAudio.playUpgradeBuy();
    }

    checkAchievements();
    renderHUD();
    renderUpgrades();
    return true;
  }

  function setBuyMode(mode) {
    if (!BUY_MODES.includes(mode)) return;
    if (state.buyMode === mode) return;
    state.buyMode = mode;
    if (window.AMAudio) window.AMAudio.playUiClick();
    syncBuyModeUI();
    renderUpgrades();
  }

  function cycleBuyMode() {
    const idx = BUY_MODES.indexOf(state.buyMode || '1');
    const next = BUY_MODES[(idx + 1) % BUY_MODES.length];
    setBuyMode(next);
  }

  function syncBuyModeUI() {
    const mode = state.buyMode || '1';
    const map = { '1': $btnBuy1, '10': $btnBuy10, 'max': $btnBuyMax };
    BUY_MODES.forEach(m => {
      const btn = map[m];
      if (!btn) return;
      const active = mode === m;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  $btnBuy1.addEventListener('click', () => setBuyMode('1'));
  $btnBuy10.addEventListener('click', () => setBuyMode('10'));
  $btnBuyMax.addEventListener('click', () => setBuyMode('max'));

  // ─── Rendering ────────────────────────────────────────
  function renderHUD() {
    const tierInfo = DEPTH_TIERS[Math.min(state.depth, DEPTH_TIERS.length) - 1];
    $credits.textContent = formatNum(state.credits);
    $depth.textContent = state.depth;
    $depthName.textContent = tierInfo.name;
    $depthName.style.color = tierInfo.colors[0];
    $cps.textContent = formatNum(getCPS());

    const showCrystals = state.prestigeCrystals > 0 || state.prestigeCount > 0;
    $crystalsItem.hidden = !showCrystals;
    if (showCrystals) {
      $crystals.textContent = formatNum(state.prestigeCrystals);
      $crystalsBonus.textContent = `+${Math.round(state.prestigeCrystals * PRESTIGE_CRYSTAL_BONUS * 100)}%`;
    }

    renderDepthProgress();
    renderPrestigePanel();
  }

  function renderUpgrades() {
    if ($list.children.length !== UPGRADES.length) {
      $list.innerHTML = '';
      UPGRADES.forEach(upDef => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'upgrade-card';
        card.id = 'upgrade-' + upDef.id;
        card.innerHTML = `
          <div class="upgrade-card__icon">${upDef.icon}</div>
          <div class="upgrade-card__info">
            <div class="upgrade-card__name-row">
              <span class="upgrade-card__name">${upDef.name}</span>
              <span class="upgrade-card__mult" hidden></span>
              <span class="upgrade-card__qty" hidden></span>
            </div>
            <div class="upgrade-card__desc">${upDef.desc}</div>
            <div class="upgrade-card__meta">
              <span class="upgrade-card__yield"></span>
              <span class="upgrade-card__milestone"></span>
            </div>
          </div>
          <div class="upgrade-card__right">
            <div class="upgrade-card__cost"></div>
            <div class="upgrade-card__count"></div>
          </div>
          <div class="upgrade-card__bar" aria-hidden="true">
            <div class="upgrade-card__bar-fill"></div>
          </div>
        `;
        card.addEventListener('click', () => {
          if (buyUpgrade(upDef)) {
            card.classList.remove('upgrade-card--flash');
            void card.offsetWidth;
            card.classList.add('upgrade-card--flash');
          }
        });
        $list.appendChild(card);
      });
    }

    const baseCPSNow = computePassiveCPS(state.upgrades);
    const baseTapNow = computeBaseTap(state.upgrades);

    UPGRADES.forEach(upDef => {
      const card = document.getElementById('upgrade-' + upDef.id);
      if (!card) return;
      const owned = state.upgrades[upDef.id] || 0;
      const plan = getPurchasePlan(upDef);
      const mult = getMilestoneMultiplier(owned);
      const milestone = getNextMilestone(owned);

      // Compute exact marginal gain including synergies & milestone jumps
      const nextUpgrades = { ...state.upgrades, [upDef.id]: owned + plan.qty };
      const yieldEl = card.querySelector('.upgrade-card__yield');
      if (upDef.cps) {
        const deltaCps = Math.max(0, computePassiveCPS(nextUpgrades) - baseCPSNow);
        yieldEl.textContent = `+${formatNum(deltaCps)}/s`;
      } else if (upDef.clickBonus) {
        const deltaTap = Math.max(0, computeBaseTap(nextUpgrades) - baseTapNow);
        yieldEl.textContent = `+${formatNum(deltaTap)}/tap`;
      }

      const multBadge = card.querySelector('.upgrade-card__mult');
      if (mult > 1) {
        multBadge.hidden = false;
        multBadge.textContent = `×${mult}`;
      } else {
        multBadge.hidden = true;
      }

      const qtyBadge = card.querySelector('.upgrade-card__qty');
      if (plan.showQtyBadge) {
        qtyBadge.hidden = false;
        qtyBadge.textContent = `+${plan.qty}`;
      } else {
        qtyBadge.hidden = true;
      }

      const milestoneEl = card.querySelector('.upgrade-card__milestone');
      const barFill = card.querySelector('.upgrade-card__bar-fill');
      if (milestone.next !== null) {
        const span = milestone.next - milestone.prev;
        const pct = span > 0 ? Math.max(0, Math.min(100, ((owned - milestone.prev) / span) * 100)) : 0;
        milestoneEl.textContent = `Next ×2: ${owned}/${milestone.next}`;
        barFill.style.width = `${pct.toFixed(1)}%`;
      } else {
        milestoneEl.textContent = 'Max Overclock';
        barFill.style.width = '100%';
      }

      card.querySelector('.upgrade-card__cost').textContent = '💎 ' + formatNum(plan.cost);
      card.querySelector('.upgrade-card__count').textContent = 'Owned: ' + owned;
      card.classList.toggle('upgrade-card--locked', !plan.canBuy);
      card.disabled = !plan.canBuy;
    });
  }

  // ─── Achievements & Toasts ────────────────────────────
  function checkAchievements() {
    ACHIEVEMENTS.forEach(a => {
      if (state.achievements.includes(a.id)) return;
      if (a.check(state)) {
        state.achievements.push(a.id);
        showToast('🏆 ' + a.name + ' — ' + a.desc);
        if (window.AMAudio) window.AMAudio.playAchievement();
      }
    });
  }

  function showToast(msg, variant) {
    const el = document.createElement('div');
    el.className = 'toast' + (variant ? ' toast--' + variant : '');
    el.textContent = msg;
    $toasts.appendChild(el);
    const lifetime = variant === 'welcome' ? 5600 : 3800;
    setTimeout(() => el.remove(), lifetime);
  }

  // ─── Confirmation Modal (Sector Jump & Reset Save) ───
  function openConfirmModal(opts) {
    pendingModalAction = opts.onConfirm;
    $confirmTitle.textContent = opts.title;
    $confirmDesc.textContent = opts.desc;
    $btnOk.textContent = opts.okLabel || 'Confirm';
    $btnOk.classList.toggle('modal__btn--danger', !!opts.danger);
    $confirmModal.hidden = false;
    $btnOk.focus();
  }

  function closeConfirmModal() {
    pendingModalAction = null;
    $confirmModal.hidden = true;
  }

  $btnCancel.addEventListener('click', () => {
    if (window.AMAudio) window.AMAudio.playUiClick();
    closeConfirmModal();
  });

  $confirmBackdrop.addEventListener('click', () => {
    closeConfirmModal();
  });

  $btnOk.addEventListener('click', () => {
    const action = pendingModalAction;
    closeConfirmModal();
    if (typeof action === 'function') action();
  });

  function executePrestige() {
    const gain = getPendingCrystals();
    if (gain <= 0) return;

    state.prestigeCrystals += gain;
    state.prestigeCount += 1;
    state.credits = 0;
    state.runCredits = 0;
    state.depth = 1;
    UPGRADES.forEach(u => { state.upgrades[u.id] = 0; });

    resonance = 0;
    resonanceGrace = 0;
    lastResonanceTier = 0;
    frenzyTimeLeft = 0;

    $container.classList.remove('warp-flash');
    void $container.offsetWidth;
    $container.classList.add('warp-flash');
    setTimeout(() => $container.classList.remove('warp-flash'), 700);

    if (window.AMAudio) window.AMAudio.playWarpJump();

    updateAsteroidVisual();
    checkAchievements();
    renderResonance();
    renderFrenzyBanner();
    renderHUD();
    renderUpgrades();
    save();

    const bonusPct = Math.round(state.prestigeCrystals * PRESTIGE_CRYSTAL_BONUS * 100);
    showToast(`🌌 Warped to Sector ${state.prestigeCount + 1}! +${gain} Exo-Crystal${gain === 1 ? '' : 's'} (+${bonusPct}% total yield)`, 'prestige');
  }

  function executeResetSave() {
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(LEGACY_SAVE_KEY);
    } catch (_) { /* ignore */ }

    state = createFreshState();
    resonance = 0;
    resonanceGrace = 0;
    lastResonanceTier = 0;
    frenzyTimeLeft = 0;

    if (window.AMAudio) window.AMAudio.playUiClick();

    updateAsteroidVisual();
    syncBuyModeUI();
    renderResonance();
    renderFrenzyBanner();
    renderHUD();
    renderUpgrades();
    save();
    showToast('↺ Save data wiped. Fresh mining rig deployed!');
  }

  $btnPrestige.addEventListener('click', () => {
    const gain = getPendingCrystals();
    if (gain <= 0) return;
    if (window.AMAudio) window.AMAudio.playUiClick();
    const newTotal = state.prestigeCrystals + gain;
    const newBonusPct = Math.round(newTotal * PRESTIGE_CRYSTAL_BONUS * 100);
    openConfirmModal({
      title: `Warp to Sector ${state.prestigeCount + 2}?`,
      desc: `Reset your current sector credits, depth, and mining rigs to claim +${gain} Exo-Crystal${gain === 1 ? '' : 's'} (increasing your permanent global yield to +${newBonusPct}%).`,
      okLabel: `Warp (+${gain})`,
      danger: false,
      onConfirm: executePrestige
    });
  });

  $btnReset.addEventListener('click', () => {
    if (window.AMAudio) window.AMAudio.playUiClick();
    openConfirmModal({
      title: 'Reset All Progress?',
      desc: 'This will permanently erase your credits, rigs, achievements, and Exo-Crystals. This cannot be undone.',
      okLabel: 'Reset Save',
      danger: true,
      onConfirm: executeResetSave
    });
  });

  // ─── Audio Toggle ─────────────────────────────────────
  function syncMuteUI() {
    if (!window.AMAudio || !$btnMute) return;
    const isMuted = window.AMAudio.isMuted();
    $btnMute.textContent = isMuted ? '🔇 Muted' : '🔊 SFX';
    $btnMute.classList.toggle('is-muted', isMuted);
    $btnMute.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
  }

  $btnMute.addEventListener('click', () => {
    if (!window.AMAudio) return;
    window.AMAudio.toggleMute();
    syncMuteUI();
  });

  // ─── Keyboard Shortcuts ───────────────────────────────
  window.addEventListener('keydown', e => {
    const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'Escape' && !$confirmModal.hidden) {
      closeConfirmModal();
      return;
    }

    if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (window.AMAudio) {
        window.AMAudio.toggleMute();
        syncMuteUI();
      }
      return;
    }

    if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey && $confirmModal.hidden) {
      cycleBuyMode();
      return;
    }

    if (!$confirmModal.hidden) return;
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      if (tag === 'BUTTON' || tag === 'A') {
        if (e.target !== $asteroid) return;
      }
      e.preventDefault();
      const r = $asteroid.getBoundingClientRect();
      performMineStrike(r.left + r.width / 2, r.top + r.height / 2);
    }
  });

  // ─── Save / Load & Offline Progress ───────────────────
  function save() {
    try {
      state.lastSavedAt = Date.now();
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (_) { /* storage full or unavailable */ }
  }

  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem(LEGACY_SAVE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;

      const fresh = createFreshState();
      const mergedUpgrades = { ...fresh.upgrades };
      if (saved.upgrades && typeof saved.upgrades === 'object') {
        UPGRADES.forEach(u => {
          mergedUpgrades[u.id] = Math.floor(sanitizeNonNeg(saved.upgrades[u.id], 0));
        });
      }

      state = {
        credits: sanitizeNonNeg(saved.credits, 0),
        runCredits: sanitizeNonNeg(saved.runCredits !== undefined ? saved.runCredits : saved.totalCredits, 0),
        totalCredits: sanitizeNonNeg(saved.totalCredits, 0),
        totalClicks: Math.floor(sanitizeNonNeg(saved.totalClicks, 0)),
        depth: Math.max(1, Math.floor(sanitizeNonNeg(saved.depth, 1))),
        upgrades: mergedUpgrades,
        achievements: Array.isArray(saved.achievements) ? saved.achievements.filter(id => typeof id === 'string') : [],
        prestigeCrystals: Math.floor(sanitizeNonNeg(saved.prestigeCrystals, 0)),
        prestigeCount: Math.floor(sanitizeNonNeg(saved.prestigeCount, 0)),
        cometsCaught: Math.floor(sanitizeNonNeg(saved.cometsCaught, 0)),
        buyMode: BUY_MODES.includes(saved.buyMode) ? saved.buyMode : '1',
        lastSavedAt: sanitizeNonNeg(saved.lastSavedAt, 0)
      };

      updateDepth(true);

      // Award offline progress
      if (state.lastSavedAt > 0) {
        const elapsedSec = Math.floor((Date.now() - state.lastSavedAt) / 1000);
        const passiveCPS = computePassiveCPS(state.upgrades);
        if (elapsedSec >= 10 && passiveCPS > 0) {
          const cappedSec = Math.min(elapsedSec, MAX_OFFLINE_SEC);
          const earned = passiveCPS * cappedSec;
          state.credits += earned;
          state.runCredits += earned;
          state.totalCredits += earned;
          updateDepth(true);
          checkAchievements();
          showToast(`🛰️ Welcome back! Rigs mined +${formatNum(earned)} credits (${formatDuration(cappedSec)} away).`, 'welcome');
        }
      }
    } catch (_) { /* corrupted save */ }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
  });

  window.addEventListener('pagehide', () => {
    save();
  });

  // ─── Game Loop ────────────────────────────────────────
  let lastFrame = performance.now();
  let lastIdleTick = performance.now();
  let lastVisualTick = performance.now();

  function gameLoop(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;

    // 1. HiDPI Starfield & Drifting Comets
    stepAndDrawStarfield(dt, now / 1000);

    // 2. Resonance Heat Decay
    if (resonance > 0) {
      if (resonanceGrace > 0) {
        resonanceGrace = Math.max(0, resonanceGrace - dt);
      } else {
        resonance = Math.max(0, resonance - 17 * dt);
        lastResonanceTier = getResonanceTierIndex();
      }
    }

    // 3. Comet Frenzy Timer
    if (frenzyTimeLeft > 0) {
      frenzyTimeLeft = Math.max(0, frenzyTimeLeft - dt);
    }

    // 4. Smooth UI updates for continuous bars
    if (now - lastVisualTick >= 50) {
      renderResonance();
      renderFrenzyBanner();
      lastVisualTick = now;
    }

    // 5. Idle CPS Income
    if (now - lastIdleTick >= TICK_MS) {
      const idleDt = (now - lastIdleTick) / 1000;
      const income = getCPS() * idleDt;
      if (income > 0) {
        state.credits += income;
        state.runCredits += income;
        state.totalCredits += income;
        updateDepth(false);
        checkAchievements();
        renderHUD();
        renderUpgrades();
      }
      lastIdleTick = now;
    }

    requestAnimationFrame(gameLoop);
  }

  // ─── Init ─────────────────────────────────────────────
  function init() {
    load();
    initStarfield();
    updateAsteroidVisual();
    syncMuteUI();
    syncBuyModeUI();
    renderResonance();
    renderFrenzyBanner();
    renderHUD();
    renderUpgrades();

    // Unified pointerdown input
    $asteroid.addEventListener('pointerdown', onAsteroidPointerDown);

    // Periodic autosave
    setInterval(save, AUTOSAVE_MS);

    // Start animation & simulation loop
    lastFrame = performance.now();
    lastIdleTick = lastFrame;
    lastVisualTick = lastFrame;
    requestAnimationFrame(gameLoop);
  }

  init();
})();
