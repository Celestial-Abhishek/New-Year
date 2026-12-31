(() => {
  "use strict";

  // Detect mobile / low-power processors; dynamically upgrades to low-power if FPS drops
  let isLowPower =
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
    window.innerWidth <= 768 ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // =========================================================
  // 1. PROCEDURAL WEB AUDIO ENGINE (No external audio files)
  // =========================================================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = false;
      this.userMuted = false;
      this.masterGain = null;
      this.dryBus = null;
      this.reverbBus = null;
      this.noiseBuffer = null;
    }

    init() {
      if (this.ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Dynamics compressor prevents clipping during Grand Finale volleys
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.55;
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.85;
      this.dryBus.connect(this.masterGain);

      // Outdoor night-sky echo: cheap DelayNode on weak CPUs, Convolver on fast CPUs
      if (isLowPower) {
        const delay = this.ctx.createDelay(0.5);
        delay.delayTime.value = 0.21;
        const fb = this.ctx.createGain();
        fb.gain.value = 0.28;
        const lp = this.ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 720;

        this.reverbBus = this.ctx.createGain();
        this.reverbBus.gain.value = 0.35;
        this.reverbBus.connect(delay);
        delay.connect(lp);
        lp.connect(fb);
        fb.connect(delay);
        lp.connect(this.masterGain);
      } else {
        const irLen = Math.floor(this.ctx.sampleRate * 1.15);
        const irBuffer = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const chData = irBuffer.getChannelData(ch);
          for (let i = 0; i < irLen; i++) {
            const decay = Math.pow(1 - i / irLen, 3.0);
            chData[i] = (Math.random() * 2 - 1) * decay;
          }
        }
        const convolver = this.ctx.createConvolver();
        convolver.buffer = irBuffer;

        const reverbFilter = this.ctx.createBiquadFilter();
        reverbFilter.type = "lowpass";
        reverbFilter.frequency.value = 780;

        this.reverbBus = this.ctx.createGain();
        this.reverbBus.gain.value = 0.4;
        this.reverbBus.connect(convolver);
        convolver.connect(reverbFilter);
        reverbFilter.connect(this.masterGain);
      }

      // Reusable 1.5s white noise buffer
      const bufferSize = Math.floor(this.ctx.sampleRate * 1.5);
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    createPanner(pan = 0) {
      if (this.ctx.createStereoPanner) {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
        panner.connect(this.dryBus);
        panner.connect(this.reverbBus);
        return panner;
      }
      return this.dryBus;
    }

    enableAuto() {
      if (this.userMuted || this.enabled) return false;
      this.init();
      if (!this.ctx) return false;
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      this.enabled = true;
      return true;
    }

    toggle() {
      this.init();
      if (!this.ctx) return false;
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      this.enabled = !this.enabled;
      this.userMuted = !this.enabled;
      return this.enabled;
    }

    playLaunch(isAmbient = false, pan = 0) {
      if (!this.enabled || !this.ctx || !this.noiseBuffer || isAmbient) return;
      const now = this.ctx.currentTime;
      const out = this.createPanner(pan);

      // Soft mortar tube thump
      const thump = this.ctx.createOscillator();
      const thumpGain = this.ctx.createGain();
      thump.type = "sine";
      thump.frequency.setValueAtTime(95, now);
      thump.frequency.exponentialRampToValueAtTime(36, now + 0.09);
      thumpGain.gain.setValueAtTime(0.12, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      thump.connect(thumpGain);
      thumpGain.connect(out);
      thump.start(now);
      thump.stop(now + 0.11);

      // Gentle rising airy whoosh
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(480, now);
      filter.frequency.exponentialRampToValueAtTime(1450, now + 0.24);
      filter.Q.value = 1.6;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      noise.start(now, Math.random() * 0.4, 0.3);
    }

    playBurst(intensity = 1, isAmbient = false, pan = 0, style = "chrysanthemum") {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const vol = (isAmbient ? 0.35 : 1.0) * intensity;
      const out = this.createPanner(pan);

      // 1. Air-pressure gunpowder boom (lowpass noise punch + sub body)
      const punch = this.ctx.createBufferSource();
      punch.buffer = this.noiseBuffer;
      const punchFilter = this.ctx.createBiquadFilter();
      punchFilter.type = "lowpass";
      punchFilter.frequency.setValueAtTime(320, now);
      punchFilter.frequency.exponentialRampToValueAtTime(52, now + 0.28);
      const punchGain = this.ctx.createGain();
      punchGain.gain.setValueAtTime(0.001, now);
      punchGain.gain.linearRampToValueAtTime(0.55 * vol, now + 0.008);
      punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      punch.connect(punchFilter);
      punchFilter.connect(punchGain);
      punchGain.connect(out);
      punch.start(now, Math.random() * 0.3, 0.45);

      const sub = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(98, now);
      sub.frequency.exponentialRampToValueAtTime(26, now + 0.26);
      subGain.gain.setValueAtTime(0.32 * vol, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      sub.connect(subGain);
      subGain.connect(out);
      sub.start(now);
      sub.stop(now + 0.35);

      // 2. Sharp shell crack transient
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const crackFilter = this.ctx.createBiquadFilter();
      crackFilter.type = "bandpass";
      crackFilter.frequency.setValueAtTime(isAmbient ? 1050 : 2100, now);
      crackFilter.Q.value = 0.7;
      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(0.28 * vol, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      crack.connect(crackFilter);
      crackFilter.connect(crackGain);
      crackGain.connect(out);
      crack.start(now, Math.random() * 0.4, 0.08);

      // 3. Distant sky rumble tail
      const rumble = this.ctx.createBufferSource();
      rumble.buffer = this.noiseBuffer;
      const rumbleFilter = this.ctx.createBiquadFilter();
      rumbleFilter.type = "lowpass";
      rumbleFilter.frequency.setValueAtTime(isAmbient ? 480 : 880, now);
      rumbleFilter.frequency.exponentialRampToValueAtTime(95, now + 0.85);
      const rumbleGain = this.ctx.createGain();
      rumbleGain.gain.setValueAtTime(0.001, now);
      rumbleGain.gain.linearRampToValueAtTime(0.22 * vol, now + 0.025);
      rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      rumble.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(out);
      rumble.start(now, Math.random() * 0.3, 1.0);

      // 4. Staggered stereo pyrotechnic crackle stars
      const crackleCount = isAmbient ? 3 : style === "willow" || style === "starburst" ? 14 : 9;
      for (let i = 0; i < crackleCount; i++) {
        const delay = 0.14 + Math.random() * (style === "willow" ? 0.75 : 0.48);
        const popOut = this.createPanner(pan + (Math.random() - 0.5) * 0.55);
        const pop = this.ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const popFilter = this.ctx.createBiquadFilter();
        popFilter.type = "bandpass";
        popFilter.frequency.value = 2200 + Math.random() * 2800;
        popFilter.Q.value = 1.8;
        const popGain = this.ctx.createGain();
        const amp = (0.045 + Math.random() * 0.065) * vol;
        popGain.gain.setValueAtTime(amp, now + delay);
        popGain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.024);
        pop.connect(popFilter);
        popFilter.connect(popGain);
        popGain.connect(popOut);
        pop.start(now + delay, Math.random() * 0.6, 0.03);
      }
    }

    playTick() {}

    playFanfare() {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = [293.66, 440.0, 554.37, 659.25, 880.0];
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.001, now + i * 0.11);
        gain.gain.linearRampToValueAtTime(0.055, now + i * 0.11 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.11 + 1.6);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 1.65);
      });
    }

    playChime() {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = [587.33, 880.0, 1174.66];
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.07);
        gain.gain.setValueAtTime(0.001, now + i * 0.07);
        gain.gain.linearRampToValueAtTime(0.05, now + i * 0.07 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.07 + 1.0);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now + i * 0.07);
        osc.stop(now + i * 0.07 + 1.05);
      });
    }
  }

  const sound = new SoundEngine();

  // =========================================================
  // 2. CANVAS SKY ENGINE: STARS, FIREWORKS & SKY LANTERNS
  // =========================================================
  const canvas = document.getElementById("sky-canvas");
  const ctx = canvas.getContext("2d");

  let width = 0;
  let height = 0;
  let dpr = 1;
  const pointer = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 };

  const PALETTES = [
    ["#fde68a", "#f5c451", "#fff7d6"], // Champagne Gold
    ["#a78bfa", "#7c3aed", "#e0e7ff"], // Celestial Violet
    ["#38bdf8", "#0ea5e9", "#bae6fd"], // Electric Cyan
    ["#fb7185", "#f43f5e", "#fecdd3"], // Rose Spark
    ["#5eead4", "#14b8a6", "#ccfbf1"], // Aurora Teal
    ["#fbbf24", "#f97316", "#fef08a"], // Solar Amber
  ];

  const stars = [];
  const shootingStars = [];
  const rockets = [];
  const particles = [];
  const lanterns = [];
  const flashes = [];
  const motes = [];

  function resizeCanvas() {
    isLowPower = isLowPower || window.innerWidth <= 768;
    dpr = isLowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initStars();
    initMotes();
  }

  function initMotes() {
    motes.length = 0;
    const count = isLowPower ? 14 : 32;
    for (let i = 0; i < count; i++) {
      motes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.8 + 0.6,
        vy: 0.15 + Math.random() * 0.35,
        vx: (Math.random() - 0.5) * 0.25,
        phase: Math.random() * Math.PI * 2,
        color: i % 4 === 0 ? "#38bdf8" : "#fde68a",
      });
    }
  }

  function initStars() {
    stars.length = 0;
    const maxStars = isLowPower ? 75 : 160;
    const count = Math.min(maxStars, Math.floor((width * height) / 9000));
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.5 + 0.35,
        depth: Math.random() * 0.8 + 0.2,
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.02 + 0.008,
      });
    }
  }

  function spawnShootingStar() {
    shootingStars.push({
      x: Math.random() * width * 0.8,
      y: Math.random() * height * 0.35,
      vx: 10 + Math.random() * 6,
      vy: 4 + Math.random() * 3,
      len: 70 + Math.random() * 60,
      alpha: 1,
    });
  }

  class Rocket {
    constructor(targetX, targetY, palette = null, style = null, isAmbient = false) {
      this.x = targetX + (Math.random() - 0.5) * 140;
      this.y = height + 10;
      this.targetX = targetX;
      this.targetY = targetY;

      const dx = this.targetX - this.x;
      const dy = this.targetY - this.y;
      const dist = Math.hypot(dx, dy);
      const speed = 11.5 + Math.random() * 3.5;

      this.vx = (dx / dist) * speed;
      this.vy = (dy / dist) * speed;
      this.palette = palette || PALETTES[Math.floor(Math.random() * PALETTES.length)];
      const styles = ["chrysanthemum", "willow", "ring", "double", "starburst"];
      this.style = style || styles[Math.floor(Math.random() * styles.length)];
      this.isAmbient = isAmbient;
      this.pan = width > 0 ? (targetX / width) * 2 - 1 : 0;
      this.trail = [];
      this.exploded = false;
      sound.playLaunch(this.isAmbient, this.pan);
    }

    update() {
      this.trail.push({ x: this.x, y: this.y });
      if (this.trail.length > 10) this.trail.shift();

      this.x += this.vx;
      this.y += this.vy;
      this.vy += 0.075; // subtle gravity

      const distToTarget = Math.hypot(this.targetX - this.x, this.targetY - this.y);
      if (distToTarget < 18 || this.vy >= -1.2) {
        this.explode();
        this.exploded = true;
      }
    }

    draw() {
      if (this.trail.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (let i = 1; i < this.trail.length; i++) {
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
      }
      ctx.strokeStyle = this.palette[0];
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(this.x, this.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
    }

    explode() {
      sound.playBurst(this.style === "willow" ? 1.15 : 0.95, this.isAmbient, this.pan, this.style);
      if (!isLowPower) {
        flashes.push({
          x: this.x,
          y: this.y,
          r: this.style === "willow" ? 160 : 115,
          color: this.palette[0],
          alpha: 0.24,
        });
      }

      const maxParticles = isLowPower ? 240 : 620;
      if (particles.length > maxParticles) {
        particles.splice(0, particles.length - maxParticles);
      }

      const baseCount = this.style === "ring" ? 50 : this.style === "willow" ? 66 : 74;
      const count = isLowPower ? Math.floor(baseCount * 0.5) : baseCount;

      for (let i = 0; i < count; i++) {
        let angle = (Math.PI * 2 * i) / count;
        let speed;
        let color = this.palette[i % this.palette.length];
        let decay = 0.014 + Math.random() * 0.01;
        let gravity = 0.065;

        if (this.style === "ring") {
          speed = 4.8 + (Math.random() - 0.5) * 0.4;
        } else if (this.style === "double") {
          const inner = i % 2 === 0;
          speed = inner ? 2.8 + Math.random() * 0.4 : 5.4 + Math.random() * 0.6;
          color = inner ? this.palette[0] : this.palette[1];
        } else if (this.style === "willow") {
          angle = Math.random() * Math.PI * 2;
          speed = Math.random() * 4.6 + 1.4;
          decay = 0.0085 + Math.random() * 0.006;
          gravity = 0.095;
          color = "#fde68a";
        } else if (this.style === "starburst") {
          const points = 5;
          const rFactor = 0.55 + 0.45 * Math.cos(points * angle);
          speed = (3.5 + Math.random() * 2.2) * rFactor + 1.2;
        } else {
          angle = Math.random() * Math.PI * 2;
          speed = Math.random() * 5.6 + 1.2;
        }

        particles.push({
          x: this.x,
          y: this.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color,
          alpha: 1,
          decay,
          gravity,
          friction: this.style === "willow" ? 0.965 : 0.975,
          size: this.style === "willow" ? 2.1 : Math.random() * 2 + 1.2,
          prevX: this.x,
          prevY: this.y,
        });
      }
    }
  }

  function launchFirework(x, y, palette = null, style = null, isAmbient = false) {
    const safeX = Math.max(40, Math.min(width - 40, x));
    const safeY = Math.max(60, Math.min(height * 0.72, y));
    rockets.push(new Rocket(safeX, safeY, palette, style, isAmbient));
  }

  function triggerGrandFinale() {
    sound.playFanfare();
    let volley = 0;
    const totalVolleys = 14;
    const timer = setInterval(() => {
      const rx = width * (0.14 + Math.random() * 0.72);
      const ry = height * (0.14 + Math.random() * 0.42);
      launchFirework(rx, ry);
      if (volley % 3 === 0) {
        launchFirework(width * (0.2 + Math.random() * 0.6), height * (0.18 + Math.random() * 0.35), PALETTES[0], "willow");
      }
      volley++;
      if (volley >= totalVolleys) clearInterval(timer);
    }, 210);
  }

  // Sky Lanterns
  function spawnLantern(text, color = "#ffb347", fromBottom = true) {
    lanterns.push({
      text,
      color,
      x: width * (0.12 + Math.random() * 0.76),
      y: fromBottom ? height + 40 : height * (0.25 + Math.random() * 0.6),
      vy: 0.45 + Math.random() * 0.35,
      swayAmp: 0.35 + Math.random() * 0.45,
      swayFreq: 0.012 + Math.random() * 0.01,
      phase: Math.random() * Math.PI * 2,
      scale: 0.85 + Math.random() * 0.35,
      alpha: 0.92,
    });
  }

  function drawLantern(l) {
    const w = 20 * l.scale;
    const h = 28 * l.scale;

    ctx.save();
    ctx.translate(l.x, l.y);

    // Lightweight two-layer glow (avoids per-frame createRadialGradient GC)
    ctx.fillStyle = l.color;
    ctx.globalAlpha = 0.11;
    ctx.beginPath();
    ctx.arc(0, 0, 38 * l.scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(0, 0, 22 * l.scale, 0, Math.PI * 2);
    ctx.fill();

    // Lantern body
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.5);
    ctx.quadraticCurveTo(0, -h * 0.62, w * 0.5, -h * 0.5);
    ctx.lineTo(w * 0.36, h * 0.5);
    ctx.lineTo(-w * 0.36, h * 0.5);
    ctx.closePath();

    ctx.fillStyle = l.color;
    ctx.globalAlpha = l.alpha;
    ctx.fill();

    // Wish text label
    if (l.text) {
      ctx.font = "500 11px 'Plus Jakarta Sans', sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255, 248, 230, 0.85)";
      ctx.fillText(l.text, 0, h * 0.5 + 15);
    }

    ctx.restore();
  }

  // Main Animation Loop with Adaptive FPS & Tab Visibility Pause
  let autoFireworkTimer = 0;
  let midnightMode = false;
  let lastFrameTime = performance.now();
  let slowFrameStreak = 0;
  let rafId = null;

  function animate(now = performance.now()) {
    rafId = requestAnimationFrame(animate);

    const dt = now - lastFrameTime;
    lastFrameTime = now;
    if (!isLowPower && dt > 42 && dt < 200) {
      slowFrameStreak++;
      if (slowFrameStreak >= 12) {
        isLowPower = true;
        resizeCanvas();
      }
    } else {
      slowFrameStreak = 0;
    }

    // Smooth parallax interpolation
    pointer.x += (pointer.targetX - pointer.x) * 0.05;
    pointer.y += (pointer.targetY - pointer.y) * 0.05;

    // Trail fade effect
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgba(4, 5, 13, 0.24)";
    ctx.fillRect(0, 0, width, height);

    // Draw twinkling stars with subtle parallax
    const offsetX = (pointer.x - 0.5) * 26;
    const offsetY = (pointer.y - 0.5) * 26;

    for (const s of stars) {
      s.phase += s.speed;
      const alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.phase));
      ctx.fillStyle = `rgba(240, 244, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x - offsetX * s.depth, s.y - offsetY * s.depth, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Occasional shooting star
    if (Math.random() < 0.004) {
      spawnShootingStar();
    }
    for (let i = shootingStars.length - 1; i >= 0; i--) {
      const st = shootingStars[i];
      ctx.save();
      const grad = ctx.createLinearGradient(st.x, st.y, st.x - st.len, st.y - st.len * 0.4);
      grad.addColorStop(0, `rgba(255, 255, 255, ${st.alpha})`);
      grad.addColorStop(1, "transparent");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(st.x, st.y);
      ctx.lineTo(st.x - st.len, st.y - st.len * 0.4);
      ctx.stroke();
      ctx.restore();

      st.x += st.vx;
      st.y += st.vy;
      st.alpha -= 0.018;
      if (st.alpha <= 0) shootingStars.splice(i, 1);
    }

    // Draw drifting golden dust motes
    for (const m of motes) {
      m.phase += 0.025;
      m.y -= m.vy;
      m.x += m.vx + Math.sin(m.phase) * 0.15;
      if (m.y < -10) {
        m.y = height + 10;
        m.x = Math.random() * width;
      }
      const alpha = 0.18 + 0.32 * (0.5 + 0.5 * Math.sin(m.phase));
      ctx.fillStyle = m.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Sky flash blooms from firework explosions
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      grad.addColorStop(0, f.color);
      grad.addColorStop(1, "transparent");
      ctx.save();
      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      f.alpha -= 0.016;
      if (f.alpha <= 0) flashes.splice(i, 1);
    }

    // Update & draw floating lanterns
    for (let i = lanterns.length - 1; i >= 0; i--) {
      const l = lanterns[i];
      l.phase += l.swayFreq;
      l.x += Math.sin(l.phase) * l.swayAmp;
      l.y -= l.vy;
      drawLantern(l);
      if (l.y < -80) {
        // Recycle lantern gently at the bottom so the sky stays alive
        l.y = height + 50;
        l.x = width * (0.12 + Math.random() * 0.76);
      }
    }

    // Additive glow for fireworks
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (let i = rockets.length - 1; i >= 0; i--) {
      rockets[i].update();
      rockets[i].draw();
      if (rockets[i].exploded) rockets.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx *= p.friction;
      p.vy *= p.friction;
      p.vy += p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;

      if (p.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }

      ctx.globalAlpha = p.alpha;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.prevX, p.prevY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    ctx.restore();

    // Auto-launch ambient fireworks
    autoFireworkTimer++;
    const interval = midnightMode ? 38 : 95;
    if (autoFireworkTimer >= interval) {
      autoFireworkTimer = 0;
      launchFirework(
        width * (0.15 + Math.random() * 0.7),
        height * (0.16 + Math.random() * 0.38),
        null,
        null,
        true
      );
    }
  }

  // =========================================================
  // 3. COUNTDOWN TO 2027 & MIDNIGHT MODE
  // =========================================================
  const targetDate = new Date(2027, 0, 1, 0, 0, 0).getTime();
  const cdDays = document.getElementById("cd-days");
  const cdHours = document.getElementById("cd-hours");
  const cdMinutes = document.getElementById("cd-minutes");
  const cdSeconds = document.getElementById("cd-seconds");
  const countdownWrapper = document.getElementById("countdown-wrapper");
  const midnightBanner = document.getElementById("midnight-banner");
  const eraStatus = document.getElementById("era-status");
  const btnMidnight = document.getElementById("btn-preview-midnight");

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  let hasCelebratedMidnight = false;

  function setMidnightUI(active) {
    midnightMode = active;
    btnMidnight.classList.toggle("active", active);
    if (active) {
      countdownWrapper.classList.add("hidden");
      midnightBanner.classList.remove("hidden");
      eraStatus.textContent = "HAPPY NEW YEAR • 2027 IS HERE";
      if (!hasCelebratedMidnight) {
        hasCelebratedMidnight = true;
        triggerGrandFinale();
      }
    } else {
      countdownWrapper.classList.remove("hidden");
      midnightBanner.classList.add("hidden");
      eraStatus.textContent = "COUNTDOWN TO A NEW ERA";
    }
  }

  let manualMidnightPreview = false;

  let lastSecond = -1;

  function triggerDigitTick(el) {
    el.classList.remove("tick");
    void el.offsetWidth;
    el.classList.add("tick");
  }

  function updateCountdown() {
    if (manualMidnightPreview) return;
    const now = Date.now();
    const diff = targetDate - now;

    if (diff <= 0) {
      setMidnightUI(true);
      return;
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((diff / (1000 * 60)) % 60);
    const seconds = Math.floor((diff / 1000) % 60);

    cdDays.textContent = pad(days);
    cdHours.textContent = pad(hours);
    cdMinutes.textContent = pad(minutes);
    cdSeconds.textContent = pad(seconds);

    if (seconds !== lastSecond) {
      lastSecond = seconds;
      triggerDigitTick(cdSeconds);
      sound.playTick();
    }
  }

  btnMidnight.addEventListener("click", () => {
    manualMidnightPreview = !manualMidnightPreview;
    if (manualMidnightPreview) {
      hasCelebratedMidnight = false;
      setMidnightUI(true);
    } else {
      setMidnightUI(false);
      updateCountdown();
    }
  });

  // =========================================================
  // 4. WISH LANTERNS INTERACTION & STORAGE
  // =========================================================
  const DEFAULT_WISHES = [
    { text: "Peace & Clarity in 2027", color: "#ffb347" },
    { text: "Create something unforgettable", color: "#5eead4" },
    { text: "Health, joy & bold adventures", color: "#a78bfa" },
  ];

  const STORAGE_KEY = "ny2027_wishes";
  const wishForm = document.getElementById("wish-form");
  const wishInput = document.getElementById("wish-input");
  const wishChips = document.getElementById("wish-chips");
  const lanternCount = document.getElementById("lantern-count");
  const swatches = document.querySelectorAll(".color-swatch");
  let selectedColor = "#ffb347";

  swatches.forEach((swatch) => {
    swatch.addEventListener("click", () => {
      swatches.forEach((s) => {
        s.classList.remove("active");
        s.setAttribute("aria-checked", "false");
      });
      swatch.classList.add("active");
      swatch.setAttribute("aria-checked", "true");
      selectedColor = swatch.dataset.color;
    });
  });

  function loadWishes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return DEFAULT_WISHES;
  }

  function saveWishes(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-18)));
    } catch (_) {}
  }

  let wishesList = loadWishes();

  function renderWishChips() {
    wishChips.innerHTML = "";
    wishesList.slice(-8).reverse().forEach((w) => {
      const chip = document.createElement("span");
      chip.className = "wish-chip";
      chip.textContent = w.text;
      chip.style.borderColor = `${w.color}55`;
      wishChips.appendChild(chip);
    });
    lanternCount.textContent = `${wishesList.length} lantern${wishesList.length === 1 ? "" : "s"}`;
  }

  function seedInitialLanterns() {
    wishesList.slice(-6).forEach((w) => {
      spawnLantern(w.text, w.color, false);
    });
  }

  wishForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = wishInput.value.trim();
    if (!text) return;

    const entry = { text, color: selectedColor };
    wishesList.push(entry);
    saveWishes(wishesList);
    renderWishChips();
    spawnLantern(text, selectedColor, true);
    sound.playChime();
    launchFirework(width * (0.3 + Math.random() * 0.4), height * 0.3, PALETTES[0]);
    wishInput.value = "";
  });

  // =========================================================
  // 5. 2027 CELESTIAL ORACLE CARD
  // =========================================================
  const ORACLE_CARDS = [
    {
      word: "MOMENTUM",
      num: "ARCANA • I",
      message: "Small, consistent steps will compound into breakthroughs you never saw coming.",
    },
    {
      word: "AUDACITY",
      num: "ARCANA • II",
      message: "2027 rewards the bold version of you—start the project before you feel ready.",
    },
    {
      word: "SERENDIPITY",
      num: "ARCANA • III",
      message: "Stay curious; the right people and doors will appear when you least expect them.",
    },
    {
      word: "CLARITY",
      num: "ARCANA • IV",
      message: "Let go of noise. Focus on the few things that truly move your heart and craft.",
    },
    {
      word: "CREATION",
      num: "ARCANA • V",
      message: "This is your year to build, express, and leave something lasting in the world.",
    },
    {
      word: "RESONANCE",
      num: "ARCANA • VI",
      message: "Invest deeply in the friendships and moments that make you feel most alive.",
    },
    {
      word: "HORIZON",
      num: "ARCANA • VII",
      message: "New landscapes—both literal and creative—are waiting just beyond your comfort zone.",
    },
    {
      word: "WONDER",
      num: "ARCANA • VIII",
      message: "Never lose the spark of awe. Joy lives in noticing the magic of ordinary days.",
    },
  ];

  const oracleCard = document.getElementById("oracle-card");
  const oracleWord = document.getElementById("oracle-word");
  const oracleMsg = document.getElementById("oracle-message");
  const oracleNum = document.getElementById("oracle-num");
  const btnRedraw = document.getElementById("btn-redraw");
  let currentCardIdx = 0;

  function drawOracleCard(forceFlip = true) {
    let nextIdx;
    do {
      nextIdx = Math.floor(Math.random() * ORACLE_CARDS.length);
    } while (nextIdx === currentCardIdx && ORACLE_CARDS.length > 1);
    currentCardIdx = nextIdx;

    const card = ORACLE_CARDS[currentCardIdx];
    oracleWord.textContent = card.word;
    oracleMsg.textContent = card.message;
    oracleNum.textContent = card.num;

    if (forceFlip) {
      oracleCard.classList.add("flipped");
      sound.playChime();
      launchFirework(width * 0.5, height * 0.25, PALETTES[0], "starburst");
    }
  }

  oracleCard.addEventListener("click", () => {
    if (!oracleCard.classList.contains("flipped")) {
      drawOracleCard(true);
    } else {
      oracleCard.classList.remove("flipped");
    }
  });

  oracleCard.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      oracleCard.click();
    }
  });

  btnRedraw.addEventListener("click", () => {
    oracleCard.classList.remove("flipped");
    setTimeout(() => drawOracleCard(true), 220);
  });

  // =========================================================
  // 6. POINTER PARALLAX, TAP/SWIPE-TO-FIRE, HAPTICS & HUD
  // =========================================================
  const heroTilt = document.getElementById("hero-tilt");
  const supportsHover = window.matchMedia("(hover: hover)").matches;
  let isSwipingSky = false;
  let lastSwipeFireTime = 0;

  function haptic(pattern = 12) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  window.addEventListener("pointermove", (e) => {
    pointer.targetX = e.clientX / window.innerWidth;
    pointer.targetY = e.clientY / window.innerHeight;

    if (heroTilt && supportsHover && !isLowPower) {
      const rx = (pointer.targetY - 0.5) * -6;
      const ry = (pointer.targetX - 0.5) * 6;
      heroTilt.style.transform = `perspective(1000px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    }

    if (isSwipingSky) {
      const now = performance.now();
      if (now - lastSwipeFireTime > 150) {
        lastSwipeFireTime = now;
        launchFirework(e.clientX, e.clientY);
        haptic(8);
      }
    }
  }, { passive: true });

  // Tap or swipe anywhere on open sky to launch fireworks
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest("a, button, input, .glass-panel, .oracle-card, .hud")) return;
    isSwipingSky = true;
    lastSwipeFireTime = performance.now();
    launchFirework(e.clientX, e.clientY);
    haptic(14);
  });

  window.addEventListener("pointerup", () => { isSwipingSky = false; });
  window.addEventListener("pointercancel", () => { isSwipingSky = false; });

  document.getElementById("btn-finale").addEventListener("click", () => {
    haptic([20, 40, 25]);
    triggerGrandFinale();
  });

  const btnSound = document.getElementById("btn-sound");
  const soundLabel = document.getElementById("sound-label");

  function syncSoundButton(on) {
    btnSound.setAttribute("aria-pressed", String(on));
    btnSound.classList.toggle("active", on);
    soundLabel.textContent = on ? "Sound On" : "Sound Off";
  }

  btnSound.addEventListener("click", () => {
    const on = sound.toggle();
    syncSoundButton(on);
  });

  // Auto-enable celebration audio on first user interaction (unless muted)
  function unlockAudioOnFirstGesture(e) {
    if (e.target && e.target.closest("#btn-sound")) return;
    if (sound.enableAuto()) {
      syncSoundButton(true);
    }
    window.removeEventListener("pointerdown", unlockAudioOnFirstGesture);
    window.removeEventListener("keydown", unlockAudioOnFirstGesture);
  }
  window.addEventListener("pointerdown", unlockAudioOnFirstGesture);
  window.addEventListener("keydown", unlockAudioOnFirstGesture);

  // Scroll-triggered reveal animations
  const revealEls = document.querySelectorAll(".reveal-on-scroll");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.16 }
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  // Pause animation loop when tab is hidden to save battery and CPU
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (!rafId) {
      lastFrameTime = performance.now();
      animate();
    }
  });

  // =========================================================
  // 7. INITIALIZE
  // =========================================================
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
  renderWishChips();
  seedInitialLanterns();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  animate();

  // Opening welcome burst
  setTimeout(() => {
    launchFirework(width * 0.32, height * 0.28, PALETTES[0], "chrysanthemum");
    setTimeout(() => launchFirework(width * 0.68, height * 0.24, PALETTES[1], "willow"), 280);
  }, 450);
})();
