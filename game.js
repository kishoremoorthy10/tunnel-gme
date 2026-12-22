(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const lightCanvas = document.createElement("canvas");
  const lightCtx = lightCanvas.getContext("2d");

  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    screen: "TITLE", // "TITLE" | "PLAYING" | "GAMEOVER"
    level: "ARCADE", // "TUTORIAL" | "ARCADE"
    lastTime: 0,
    elapsed: 0,
    scrollOffset: 0,
    scrollSpeed: 260,
    cruiseSpeed: 260,
    minSpeed: 110,
    maxSpeed: 580,
    accelRate: 360,
    brakeRate: 480,
    coastRate: 140,
    isBraking: false,
    slipTimer: 0,
    timeLimit: 60,
    timeRemaining: 60,
    tutorialTargetDistance: 300,
    arcadeTargetDistance: 1000,
    gameOverReason: "CRASHED!",
    distance: 0,
    avoidedCount: 0,
    score: 0,
    highScore: 0,
    particles: [],
    obstacles: [],
    nextObstacleWorldX: 600,
    keys: {},
    car: {
      x: 180,
      y: 360,
      width: 54,
      height: 26,
      steerAccel: 1400,
      maxSteerSpeed: 340,
      steerDamping: 8,
      vx: 0,
      vy: 0,
      angle: 0,
    },
  };

  /**
   * Resize the canvas to match the viewport while accounting for devicePixelRatio.
   */
  function resizeCanvas() {
    state.dpr = window.devicePixelRatio || 1;
    state.width = window.innerWidth;
    state.height = window.innerHeight;

    canvas.width = Math.floor(state.width * state.dpr);
    canvas.height = Math.floor(state.height * state.dpr);
    canvas.style.width = `${state.width}px`;
    canvas.style.height = `${state.height}px`;

    lightCanvas.width = canvas.width;
    lightCanvas.height = canvas.height;

    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    lightCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  /**
   * Initialize ambient background particles.
   */
  function initParticles() {
    state.particles = Array.from({ length: 40 }, () => ({
      x: Math.random() * (state.width || 1280),
      y: Math.random() * (state.height || 720),
      radius: 1 + Math.random() * 2,
      speedFactor: 0.25 + Math.random() * 0.55,
      alpha: 0.15 + Math.random() * 0.45,
    }));
  }

  /**
   * Compute the tunnel's top and bottom wall Y positions at a given screen X.
   * @param {number} x
   * @returns {{ top: number, bottom: number, center: number, halfHeight: number }}
   */
  function getTunnelBounds(x) {
    const worldX = x + state.scrollOffset;
    const isTutorial = state.level === "TUTORIAL";
    const baseHalf = isTutorial ? Math.min(state.height * 0.38, 270) : Math.min(state.height * 0.34, 240);
    const curveScale = isTutorial ? 0.25 : 1;
    const wave1 = Math.sin(worldX * 0.0022) * (state.height * 0.11) * curveScale;
    const wave2 = Math.sin(worldX * 0.0053 + 1.4) * (state.height * 0.045) * curveScale;
    const widthWave = Math.sin(worldX * 0.0031 + 0.7) * 28 * curveScale;

    const center = state.height * 0.5 + wave1 + wave2;
    const halfHeight = Math.max(120, baseHalf + widthWave);

    return {
      top: center - halfHeight,
      bottom: center + halfHeight,
      center,
      halfHeight,
    };
  }

  /**
   * Update game state for the current frame.
   * @param {number} dt - Delta time in seconds.
   */
  function update(dt) {
    state.elapsed += dt;
    const speed = state.screen === "PLAYING" ? state.scrollSpeed : state.scrollSpeed * 0.45;
    state.scrollOffset += speed * dt;

    for (const p of state.particles) {
      p.x -= speed * p.speedFactor * dt;
      if (p.x < -10) {
        p.x = state.width + 10;
        p.y = Math.random() * state.height;
      }
    }

    if (state.screen === "PLAYING") {
      state.timeRemaining = Math.max(0, state.timeRemaining - dt);
      state.distance += state.scrollSpeed * dt * 0.05;
      updateCar(dt);
      updateObstacles(dt);
      checkObstacleCollisions();
      state.score = Math.floor(state.distance) + state.avoidedCount * 25;

      if (state.screen === "PLAYING") {
        const targetDist = state.level === "TUTORIAL"
          ? state.tutorialTargetDistance
          : state.arcadeTargetDistance;

        if (state.distance >= targetDist) {
          state.highScore = Math.max(state.highScore, state.score);
          state.gameOverReason = state.level === "TUTORIAL"
            ? "TUTORIAL COMPLETE!"
            : "CHALLENGE COMPLETE!";
          state.screen = "GAMEOVER";
        } else if (state.timeRemaining <= 0) {
          state.highScore = Math.max(state.highScore, state.score);
          state.gameOverReason = "TIME'S UP!";
          state.screen = "GAMEOVER";
        }
      }
    }
  }

  /**
   * Check AABB collisions between the player's car and active obstacles.
   */
  function checkObstacleCollisions() {
    const { car } = state;
    const carHalfW = car.width * 0.42;
    const carHalfH = car.height * 0.42;

    for (const obs of state.obstacles) {
      const obsX = obs.worldX - state.scrollOffset;
      const obsHalfW = obs.width * 0.45;
      const obsHalfH = obs.height * 0.45;

      const overlapX = Math.abs(car.x - obsX) < carHalfW + obsHalfW;
      const overlapY = Math.abs(car.y - obs.y) < carHalfH + obsHalfH;

      if (overlapX && overlapY) {
        if (obs.type === "oil") {
          if (!obs.triggered) {
            obs.triggered = true;
            state.slipTimer = 1.1;
            state.car.vy += (Math.random() < 0.5 ? -1 : 1) * 180;
          }
          continue;
        }
        state.highScore = Math.max(state.highScore, state.score);
        state.gameOverReason = "CRASHED!";
        state.screen = "GAMEOVER";
        return;
      }
    }
  }

  /**
   * Spawn random obstacles ahead of the screen, update their movement, and remove passed ones.
   * @param {number} dt
   */
  function updateObstacles(dt) {
    const spawnHorizon = state.scrollOffset + state.width + 220;

    const isTutorial = state.level === "TUTORIAL";
    while (state.nextObstacleWorldX < spawnHorizon) {
      if (isTutorial) {
        const sx = state.nextObstacleWorldX - state.scrollOffset;
        const bounds = getTunnelBounds(sx);
        const margin = 42;
        const usableSpan = Math.max(40, (bounds.bottom - bounds.top) - margin * 2);
        const y = bounds.top + margin + Math.random() * usableSpan;
        const isBlock = Math.random() < 0.45;

        state.obstacles.push({
          worldX: state.nextObstacleWorldX,
          y,
          width: isBlock ? 30 : 20,
          height: isBlock ? 30 : 22,
          type: isBlock ? "block" : "cone",
          vx: 0,
          vy: 0,
          passed: false,
        });

        state.nextObstacleWorldX += 380 + Math.random() * 140;
      } else if (obs.type === "oil") {
        // Glossy oil slick hazard
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(168, 85, 247, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (obs.type === "spark") {
        // Pulsing electric hazard
        const pulse = 0.6 + 0.4 * Math.sin(state.elapsed * 16);
        ctx.fillStyle = `rgba(56, 189, 248, ${pulse})`;
        ctx.fillRect(-hw + 4, -hh, obs.width - 8, obs.height);
        ctx.strokeStyle = "#e0f2fe";
        ctx.lineWidth = 2;
        ctx.strokeRect(-hw + 2, -hh, obs.width - 4, obs.height);
      } else {
        spawnArcadePattern();
      }
    }

    for (const obs of state.obstacles) {
      obs.worldX += obs.vx * dt;
      obs.y += obs.vy * dt;

      const sx = obs.worldX - state.scrollOffset;
      if (!obs.passed && sx < state.car.x - state.car.width / 2) {
        obs.passed = true;
        state.avoidedCount += 1;
      }

      if (obs.vy !== 0) {
        const bounds = getTunnelBounds(sx);
        const margin = obs.height / 2 + 12;
        if (obs.y < bounds.top + margin) {
          obs.y = bounds.top + margin;
          obs.vy = Math.abs(obs.vy);
        } else if (obs.y > bounds.bottom - margin) {
          obs.y = bounds.bottom - margin;
          obs.vy = -Math.abs(obs.vy);
        }
      }
    }

    state.obstacles = state.obstacles.filter(
      (obs) => obs.worldX - state.scrollOffset > -100
    );
  }

  /**
   * Spawn a challenging obstacle pattern in ARCADE mode.
   */
  function spawnArcadePattern() {
    const baseWX = state.nextObstacleWorldX;
    const progress = Math.min(1, state.distance / state.arcadeTargetDistance);
    const freqScale = 1 - 0.35 * progress;
    const pattern = Math.floor(Math.random() * 6);

    if (pattern === 0) {
      // Pattern 1: Slalom / Zig-zag cones
      const count = 3;
      const spacing = 130;
      const dir = Math.random() < 0.5 ? 1 : -1;
      for (let i = 0; i < count; i++) {
        const wx = baseWX + i * spacing;
        const bounds = getTunnelBounds(wx - state.scrollOffset);
        const offset = (i % 2 === 0 ? 1 : -1) * dir * bounds.halfHeight * 0.38;
        state.obstacles.push({
          worldX: wx,
          y: bounds.center + offset,
          width: 20,
          height: 22,
          type: "cone",
          vx: 0,
          vy: 0,
          passed: false,
        });
      }
      state.nextObstacleWorldX += (count * spacing + 220) * freqScale;
    } else if (pattern === 1) {
      // Pattern 2: Narrow Gate (two barriers with a shifted gap)
      const bounds = getTunnelBounds(baseWX - state.scrollOffset);
      const gapOffset = (Math.random() - 0.5) * bounds.halfHeight * 0.55;
      const gapCenter = bounds.center + gapOffset;
      const halfGap = 52;

      state.obstacles.push({
        worldX: baseWX,
        y: Math.max(bounds.top + 32, gapCenter - halfGap - 26),
        width: 26,
        height: 52,
        type: "barrier",
        vx: 0,
        vy: 0,
        passed: false,
      });
      state.obstacles.push({
        worldX: baseWX,
        y: Math.min(bounds.bottom - 32, gapCenter + halfGap + 26),
        width: 26,
        height: 52,
        type: "barrier",
        vx: 0,
        vy: 0,
        passed: false,
      });
      state.nextObstacleWorldX += (320 + Math.random() * 140) * freqScale;
    } else if (pattern === 2) {
      // Pattern 3: Moving Sweeper + stationary block
      const bounds = getTunnelBounds(baseWX - state.scrollOffset);
      const vy = (Math.random() < 0.5 ? 1 : -1) * (65 + Math.random() * 45);
      state.obstacles.push({
        worldX: baseWX,
        y: bounds.center,
        width: 26,
        height: 52,
        type: "barrier",
        vx: 0,
        vy,
        passed: false,
      });
      state.obstacles.push({
        worldX: baseWX + 160,
        y: bounds.center + (Math.random() < 0.5 ? -55 : 55),
        width: 30,
        height: 30,
        type: "block",
        vx: -25,
        vy: 0,
        passed: false,
      });
      state.nextObstacleWorldX += (420 + Math.random() * 120) * freqScale;
    } else if (pattern === 3) {
      // Pattern 4: Staggered diagonal blocks
      const dir = Math.random() < 0.5 ? 1 : -1;
      for (let i = 0; i < 3; i++) {
        const wx = baseWX + i * 110;
        const bounds = getTunnelBounds(wx - state.scrollOffset);
        const y = bounds.center + (i - 1) * dir * 48;
        state.obstacles.push({
          worldX: wx,
          y,
          width: 30,
          height: 30,
          type: "block",
          vx: 0,
          vy: 0,
          passed: false,
        });
      }
      state.nextObstacleWorldX += (440 + Math.random() * 140) * freqScale;
    } else if (pattern === 4) {
      // Pattern 5: Oil slick followed by a moving barrier
      const bounds = getTunnelBounds(baseWX - state.scrollOffset);
      state.obstacles.push({
        worldX: baseWX,
        y: bounds.center + (Math.random() - 0.5) * bounds.halfHeight * 0.6,
        width: 44,
        height: 24,
        type: "oil",
        vx: 0,
        vy: 0,
        passed: false,
        triggered: false,
      });
      state.obstacles.push({
        worldX: baseWX + 180,
        y: bounds.center,
        width: 26,
        height: 52,
        type: "barrier",
        vx: 0,
        vy: (Math.random() < 0.5 ? 1 : -1) * 75,
        passed: false,
      });
      state.nextObstacleWorldX += (430 + Math.random() * 130) * freqScale;
    } else {
      // Pattern 6: Unpredictable mixed gauntlet (cones, blocks, oil, sparks)
      const count = 3 + Math.floor(Math.random() * 2);
      let cursorWX = baseWX;
      const types = ["cone", "block", "oil", "spark"];
      for (let i = 0; i < count; i++) {
        const t = types[Math.floor(Math.random() * types.length)];
        const bounds = getTunnelBounds(cursorWX - state.scrollOffset);
        const y = bounds.center + (Math.random() - 0.5) * bounds.halfHeight * 0.9;
        const dims = t === "oil"
          ? { w: 44, h: 24 }
          : t === "spark"
            ? { w: 18, h: 54 }
            : t === "block"
              ? { w: 30, h: 30 }
              : { w: 20, h: 22 };

        state.obstacles.push({
          worldX: cursorWX,
          y,
          width: dims.w,
          height: dims.h,
          type: t,
          vx: t === "block" && Math.random() < 0.4 ? -30 : 0,
          vy: t === "spark" ? (Math.random() < 0.5 ? 1 : -1) * 55 : 0,
          passed: false,
          triggered: false,
        });
        cursorWX += 110 + Math.random() * 70;
      }
      state.nextObstacleWorldX = cursorWX + (220 + Math.random() * 120) * freqScale;
    }
  }

  /**
   * Update racing car acceleration, braking, and steering controls.
   * @param {number} dt
   */
  function updateCar(dt) {
    const { car, keys } = state;

    // Acceleration & braking (controls forward tunnel speed)
    const accelerating = keys["ArrowRight"] || keys["KeyD"];
    const braking = keys["ArrowLeft"] || keys["KeyA"];
    state.isBraking = Boolean(braking);

    const progress = state.level === "TUTORIAL"
      ? 0
      : Math.min(1, state.distance / state.arcadeTargetDistance);
    const effectiveCruise = state.cruiseSpeed + progress * 140;
    const effectiveMax = state.maxSpeed + progress * 140;

    if (accelerating && !braking) {
      // Gradual acceleration curve: stronger pickup at lower speeds, tapering near maxSpeed
      const speedRatio = (state.scrollSpeed - state.minSpeed) / (effectiveMax - state.minSpeed);
      const effectiveAccel = state.accelRate * (1.2 - 0.55 * speedRatio);
      state.scrollSpeed = Math.min(effectiveMax, state.scrollSpeed + effectiveAccel * dt);
    } else if (braking && !accelerating) {
      state.scrollSpeed = Math.max(state.minSpeed, state.scrollSpeed - state.brakeRate * dt);
    } else {
      // Gradual coasting toward progressive cruising speed
      const diff = effectiveCruise - state.scrollSpeed;
      state.scrollSpeed += diff * Math.min(1, dt * 1.4);
    }

    // Subtle horizontal screen offset based on speed
    const speedRatio = (state.scrollSpeed - state.minSpeed) / (state.maxSpeed - state.minSpeed);
    const targetX = Math.min(260, state.width * 0.18) + speedRatio * 90;
    car.x += (targetX - car.x) * Math.min(1, dt * 5);

    // Left-right steering across the tunnel road (Up/Down or W/S)
    let steerInput = 0;
    if (keys["ArrowUp"] || keys["KeyW"]) steerInput -= 1;
    if (keys["ArrowDown"] || keys["KeyS"]) steerInput += 1;

    if (steerInput !== 0) {
      car.vy += steerInput * car.steerAccel * dt;
      car.vy = Math.max(-car.maxSteerSpeed, Math.min(car.maxSteerSpeed, car.vy));
    } else {
      car.vy -= car.vy * Math.min(1, car.steerDamping * dt);
      if (Math.abs(car.vy) < 1) car.vy = 0;
    }

    if (state.slipTimer > 0) {
      state.slipTimer = Math.max(0, state.slipTimer - dt);
      car.vy += Math.sin(state.elapsed * 22) * 380 * dt;
    }

    car.y += car.vy * dt;

    // Keep car within tunnel walls
    const bounds = getTunnelBounds(car.x);
    const marginY = car.height * 0.65;
    if (car.y < bounds.top + marginY) {
      car.y = bounds.top + marginY;
      car.vy = Math.max(0, car.vy);
    } else if (car.y > bounds.bottom - marginY) {
      car.y = bounds.bottom - marginY;
      car.vy = Math.min(0, car.vy);
    }

    // Smooth steering tilt
    const targetAngle = (car.vy / car.maxSteerSpeed) * 0.22;
    car.angle += (targetAngle - car.angle) * Math.min(1, dt * 12);
  }

  /**
   * Render the deep tunnel background, parallax ribs, and ambient particles.
   */
  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, state.height);
    grad.addColorStop(0, "#07090e");
    grad.addColorStop(0.5, "#0d131f");
    grad.addColorStop(1, "#07090e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, state.width, state.height);

    // Parallax vertical support ribs in the deep background
    const ribSpacing = 140;
    const parallaxOffset = (state.scrollOffset * 0.4) % ribSpacing;
    ctx.strokeStyle = "rgba(88, 166, 255, 0.06)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let x = -parallaxOffset; x <= state.width + ribSpacing; x += ribSpacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, state.height);
    }
    ctx.stroke();

    // Ambient drifting light particles
    for (const p of state.particles) {
      ctx.fillStyle = `rgba(121, 192, 255, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Render the road path inside the tunnel with curbs and dashed center markings.
   */
  function drawRoadPath() {
    const step = 16;
    const roadHalfRatio = 0.58;

    // Road surface
    ctx.beginPath();
    for (let x = 0; x <= state.width + step; x += step) {
      const b = getTunnelBounds(x);
      const y = b.center - b.halfHeight * roadHalfRatio;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let x = state.width + step; x >= 0; x -= step) {
      const b = getTunnelBounds(x);
      const y = b.center + b.halfHeight * roadHalfRatio;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "#161b24";
    ctx.fill();

    // Road outer shoulder lines
    ctx.strokeStyle = "rgba(88, 166, 255, 0.35)";
    ctx.lineWidth = 2;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      for (let x = 0; x <= state.width + step; x += step) {
        const b = getTunnelBounds(x);
        const y = b.center + dir * b.halfHeight * roadHalfRatio;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Dashed center lane markings
    const dashPeriod = 72;
    const dashLength = 36;
    ctx.strokeStyle = "rgba(240, 246, 252, 0.45)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= state.width; x += 8) {
      const worldX = x + state.scrollOffset;
      const inDash = (worldX % dashPeriod) < dashLength;
      if (!inDash) continue;
      const b1 = getTunnelBounds(x);
      const b2 = getTunnelBounds(x + 8);
      ctx.moveTo(x, b1.center);
      ctx.lineTo(x + 8, b2.center);
    }
    ctx.stroke();
  }

  /**
   * Render the top and bottom tunnel walls with structural edges.
   */
  function drawTunnelWalls() {
    const step = 16;

    // Top wall
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= state.width + step; x += step) {
      const { top } = getTunnelBounds(x);
      ctx.lineTo(x, top);
    }
    ctx.lineTo(state.width + step, 0);
    ctx.closePath();
    ctx.fillStyle = "#0b0f17";
    ctx.fill();

    // Bottom wall
    ctx.beginPath();
    ctx.moveTo(0, state.height);
    for (let x = 0; x <= state.width + step; x += step) {
      const { bottom } = getTunnelBounds(x);
      ctx.lineTo(x, bottom);
    }
    ctx.lineTo(state.width + step, state.height);
    ctx.closePath();
    ctx.fillStyle = "#0b0f17";
    ctx.fill();

    // Glowing inner wall borders
    ctx.strokeStyle = "#58a6ff";
    ctx.lineWidth = 3;
    for (const edge of ["top", "bottom"]) {
      ctx.beginPath();
      for (let x = 0; x <= state.width + step; x += step) {
        const b = getTunnelBounds(x);
        const y = b[edge];
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  /**
   * Render the initial title/start screen.
   */
  function drawTitleScreen() {
    const cx = state.width / 2;
    const cy = state.height / 2;

    // Subtle pulsing ring
    const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 2.5);
    ctx.strokeStyle = `rgba(88, 166, 255, ${0.25 + pulse * 0.35})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy - 20, 110 + pulse * 8, 0, Math.PI * 2);
    ctx.stroke();

    // Title
    ctx.fillStyle = "#f0f6fc";
    ctx.font = "700 48px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TUNNEL GAME", cx, cy - 28);

    // Subtitle / prompt
    ctx.fillStyle = `rgba(139, 148, 158, ${0.65 + pulse * 0.35})`;
    ctx.font = "500 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("Press SPACE or Click to Start  •  Press T for Tutorial", cx, cy + 32);
  }

  /**
   * Render the racing car sprite.
   */
  function drawCar() {
    const { car } = state;
    const hw = car.width / 2;
    const hh = car.height / 2;

    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    // Headlight beam
    const beamGrad = ctx.createLinearGradient(hw, 0, hw + 110, 0);
    beamGrad.addColorStop(0, "rgba(255, 243, 176, 0.28)");
    beamGrad.addColorStop(1, "rgba(255, 243, 176, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(hw - 2, -hh + 4);
    ctx.lineTo(hw + 110, -hh - 18);
    ctx.lineTo(hw + 110, hh + 18);
    ctx.lineTo(hw - 2, hh - 4);
    ctx.closePath();
    ctx.fill();

    // Wheels
    ctx.fillStyle = "#0b0d12";
    const wheelW = 12;
    const wheelH = 5;
    ctx.fillRect(-hw + 6, -hh - 2, wheelW, wheelH);
    ctx.fillRect(hw - 18, -hh - 2, wheelW, wheelH);
    ctx.fillRect(-hw + 6, hh - 3, wheelW, wheelH);
    ctx.fillRect(hw - 18, hh - 3, wheelW, wheelH);

    // Main chassis
    ctx.fillStyle = "#e63946";
    ctx.beginPath();
    ctx.roundRect(-hw, -hh + 2, car.width, car.height - 4, 7);
    ctx.fill();

    // Racing stripe
    ctx.fillStyle = "#ff8fa3";
    ctx.fillRect(-hw + 8, -2, car.width - 18, 4);

    // Cockpit / windshield
    ctx.fillStyle = "#1d2d44";
    ctx.beginPath();
    ctx.roundRect(-6, -hh + 5, 20, car.height - 10, 4);
    ctx.fill();

    // Rear spoiler
    ctx.fillStyle = "#a4161a";
    ctx.fillRect(-hw - 2, -hh + 1, 6, car.height - 2);

    // Headlights
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(hw - 3, -hh + 5, 3, 4);
    ctx.fillRect(hw - 3, hh - 9, 3, 4);

    // Brake lights
    ctx.fillStyle = state.isBraking ? "#ff2a2a" : "rgba(255, 42, 42, 0.35)";
    ctx.fillRect(-hw, -hh + 4, 3, 5);
    ctx.fillRect(-hw, hh - 9, 3, 5);

    ctx.restore();
  }

  /**
   * Render dynamic tunnel darkness and carve out headlight & tunnel light cones.
   */
  function drawDynamicLighting() {
    const darknessAlpha = state.screen === "PLAYING" ? 0.88 : 0.55;

    lightCtx.globalCompositeOperation = "source-over";
    lightCtx.clearRect(0, 0, state.width, state.height);
    lightCtx.fillStyle = `rgba(3, 5, 10, ${darknessAlpha})`;
    lightCtx.fillRect(0, 0, state.width, state.height);

    lightCtx.globalCompositeOperation = "destination-out";

    // Periodic dim tunnel lights along the ceiling/center
    const lightSpacing = 380;
    const firstLightWorldX = Math.floor(state.scrollOffset / lightSpacing) * lightSpacing;
    for (let wx = firstLightWorldX; wx < state.scrollOffset + state.width + lightSpacing; wx += lightSpacing) {
      const sx = wx - state.scrollOffset;
      const bounds = getTunnelBounds(sx);
      const flicker = 0.85 + 0.15 * Math.sin(state.elapsed * 7 + wx * 0.01);
      const radius = 120 * flicker;

      const tGrad = lightCtx.createRadialGradient(sx, bounds.center, 8, sx, bounds.center, radius);
      tGrad.addColorStop(0, "rgba(0, 0, 0, 0.55)");
      tGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      lightCtx.fillStyle = tGrad;
      lightCtx.beginPath();
      lightCtx.arc(sx, bounds.center, radius, 0, Math.PI * 2);
      lightCtx.fill();
    }

    if (state.screen === "PLAYING") {
      const { car } = state;
      const hw = car.width / 2;

      // Ambient halo around the car
      const haloGrad = lightCtx.createRadialGradient(car.x, car.y, 10, car.x, car.y, 95);
      haloGrad.addColorStop(0, "rgba(0, 0, 0, 0.92)");
      haloGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      lightCtx.fillStyle = haloGrad;
      lightCtx.beginPath();
      lightCtx.arc(car.x, car.y, 95, 0, Math.PI * 2);
      lightCtx.fill();

      // Forward headlight visibility cone
      const speedRatio = (state.scrollSpeed - state.minSpeed) / (state.maxSpeed - state.minSpeed);
      const beamLength = 340 + speedRatio * 140;
      const beamSpread = 135;

      lightCtx.save();
      lightCtx.translate(car.x, car.y);
      lightCtx.rotate(car.angle);

      const coneGrad = lightCtx.createRadialGradient(hw, 0, 12, hw + beamLength * 0.45, 0, beamLength);
      coneGrad.addColorStop(0, "rgba(0, 0, 0, 0.98)");
      coneGrad.addColorStop(0.65, "rgba(0, 0, 0, 0.72)");
      coneGrad.addColorStop(1, "rgba(0, 0, 0, 0)");

      lightCtx.fillStyle = coneGrad;
      lightCtx.beginPath();
      lightCtx.moveTo(hw - 4, -10);
      lightCtx.lineTo(hw + beamLength, -beamSpread);
      lightCtx.lineTo(hw + beamLength, beamSpread);
      lightCtx.lineTo(hw - 4, 10);
      lightCtx.closePath();
      lightCtx.fill();

      lightCtx.restore();
    }

    ctx.drawImage(lightCanvas, 0, 0, state.width, state.height);
  }

  /**
   * Render the active game screen and speed HUD.
   */
  function drawPlayingScreen() {
    const kmh = Math.round(state.scrollSpeed * 0.45);
    const speedRatio = Math.max(
      0,
      Math.min(1, (state.scrollSpeed - state.minSpeed) / (state.maxSpeed - state.minSpeed))
    );

    ctx.fillStyle = "rgba(13, 17, 23, 0.78)";
    ctx.fillRect(20, 20, 190, 54);
    ctx.strokeStyle = "rgba(88, 166, 255, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(20, 20, 190, 54);

    ctx.fillStyle = "#f0f6fc";
    ctx.font = "600 16px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`SPEED: ${kmh} km/h`, 32, 38);

    // Speed gauge bar
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(32, 54, 166, 8);
    ctx.fillStyle = speedRatio > 0.75 ? "#ff7b72" : "#58a6ff";
    ctx.fillRect(32, 54, 166 * speedRatio, 8);

    // Countdown timer & game status HUD (top-center)
    const timerW = 160;
    const timerX = state.width / 2 - timerW / 2;
    ctx.fillStyle = "rgba(13, 17, 23, 0.78)";
    ctx.fillRect(timerX, 20, timerW, 64);
    ctx.strokeStyle = state.timeRemaining <= 10 ? "rgba(255, 77, 79, 0.75)" : "rgba(88, 166, 255, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(timerX, 20, timerW, 64);

    ctx.fillStyle = state.timeRemaining <= 10 ? "#ff4d4f" : "#f0f6fc";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${state.timeRemaining.toFixed(1)}s`, state.width / 2, 41);

    const statusLabel = state.slipTimer > 0
      ? "STATUS: SLIPPING!"
      : state.level === "TUTORIAL"
        ? "STATUS: TUTORIAL"
        : state.isBraking
          ? "STATUS: BRAKING"
          : state.scrollSpeed > state.cruiseSpeed + 40
            ? "STATUS: BOOSTING"
            : "STATUS: RACING";
    ctx.fillStyle = state.isBraking ? "#ff7b72" : "#58a6ff";
    ctx.font = "600 12px system-ui, -apple-system, sans-serif";
    ctx.fillText(statusLabel, state.width / 2, 68);

    // Score & distance HUD (top-right)
    const panelW = 210;
    const panelX = state.width - panelW - 20;
    ctx.fillStyle = "rgba(13, 17, 23, 0.78)";
    ctx.fillRect(panelX, 20, panelW, 68);
    ctx.strokeStyle = "rgba(88, 166, 255, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(panelX, 20, panelW, 68);

    ctx.fillStyle = "#f0f6fc";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`SCORE: ${state.score}`, state.width - 32, 40);

    const targetDist = state.level === "TUTORIAL"
      ? state.tutorialTargetDistance
      : state.arcadeTargetDistance;

    ctx.fillStyle = "#8b949e";
    ctx.font = "500 13px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `${Math.floor(state.distance)}m / ${targetDist}m  •  Avoided: ${state.avoidedCount}`,
      state.width - 32,
      66
    );

    if (state.level === "TUTORIAL") {
      ctx.fillStyle = "rgba(13, 17, 23, 0.72)";
      ctx.fillRect(state.width / 2 - 250, state.height - 52, 500, 32);
      ctx.fillStyle = "#e6edf3";
      ctx.font = "500 13px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        "TUTORIAL: W/S or ↑/↓ to Steer  •  A/D or ←/→ to Brake / Accelerate",
        state.width / 2,
        state.height - 36
      );
    }
  }

  /**
   * Compute how strongly a point (x, y) is illuminated by the car's lights or tunnel lights.
   * Returns a value in [0, 1].
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  function getIlluminationAt(x, y) {
    let light = 0;

    // 1. Car ambient halo
    const { car } = state;
    const dxHalo = x - car.x;
    const dyHalo = y - car.y;
    const distHalo = Math.hypot(dxHalo, dyHalo);
    if (distHalo < 95) {
      light = Math.max(light, 1 - distHalo / 95);
    }

    // 2. Car forward headlight cone
    const speedRatio = (state.scrollSpeed - state.minSpeed) / (state.maxSpeed - state.minSpeed);
    const beamLength = 340 + speedRatio * 140;
    const cos = Math.cos(-car.angle);
    const sin = Math.sin(-car.angle);
    const localX = dxHalo * cos - dyHalo * sin - car.width / 2;
    const localY = dxHalo * sin + dyHalo * cos;

    if (localX >= -10 && localX <= beamLength) {
      const halfSpreadAtX = 12 + (Math.max(0, localX) / beamLength) * 125;
      if (Math.abs(localY) <= halfSpreadAtX) {
        const distFactor = 1 - Math.max(0, localX) / beamLength;
        const edgeFactor = 1 - Math.abs(localY) / halfSpreadAtX;
        light = Math.max(light, Math.min(1, distFactor * 1.15) * (0.4 + 0.6 * edgeFactor));
      }
    }

    // 3. Periodic tunnel lights
    const lightSpacing = 380;
    const worldX = x + state.scrollOffset;
    const nearestLightWX = Math.round(worldX / lightSpacing) * lightSpacing;
    const lx = nearestLightWX - state.scrollOffset;
    const ly = getTunnelBounds(lx).center;
    const distTunnel = Math.hypot(x - lx, y - ly);
    if (distTunnel < 120) {
      light = Math.max(light, (1 - distTunnel / 120) * 0.65);
    }

    return Math.min(1, light);
  }

  /**
   * Render obstacles only when they enter an illuminated area.
   */
  function drawObstacles() {
    for (const obs of state.obstacles) {
      const sx = obs.worldX - state.scrollOffset;
      const illumination = getIlluminationAt(sx, obs.y);
      if (illumination <= 0.03) continue;

      ctx.save();
      ctx.globalAlpha = Math.min(1, illumination * 1.25);
      ctx.translate(sx, obs.y);

      const hw = obs.width / 2;
      const hh = obs.height / 2;

      if (obs.type === "barrier") {
        ctx.fillStyle = "#d97706";
        ctx.fillRect(-hw, -hh, obs.width, obs.height);
        ctx.fillStyle = "#111827";
        for (let y = -hh + 4; y < hh - 4; y += 12) {
          ctx.fillRect(-hw + 2, y, obs.width - 4, 5);
        }
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-hw, -hh, obs.width, obs.height);
      } else if (obs.type === "block") {
        ctx.fillStyle = "#4b5563";
        ctx.beginPath();
        ctx.roundRect(-hw, -hh, obs.width, obs.height, 4);
        ctx.fill();
        ctx.strokeStyle = "#9ca3af";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-hw + 5, -3, obs.width - 10, 6);
      } else if (obs.type === "oil") {
        // Glossy oil slick hazard
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(168, 85, 247, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (obs.type === "spark") {
        // Pulsing electric hazard
        const pulse = 0.6 + 0.4 * Math.sin(state.elapsed * 16);
        ctx.fillStyle = `rgba(56, 189, 248, ${pulse})`;
        ctx.fillRect(-hw + 4, -hh, obs.width - 8, obs.height);
        ctx.strokeStyle = "#e0f2fe";
        ctx.lineWidth = 2;
        ctx.strokeRect(-hw + 2, -hh, obs.width - 4, obs.height);
      } else {
        // Traffic cone
        ctx.fillStyle = "#1f2937";
        ctx.fillRect(-hw, hh - 5, obs.width, 5);
        ctx.fillStyle = "#f97316";
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw - 2, hh - 5);
        ctx.lineTo(-hw + 2, hh - 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-hw * 0.45, -2, obs.width * 0.45, 5);
      }

      ctx.restore();
    }
  }

  /**
   * Render the current frame.
   */
  function render() {
    drawBackground();
    drawRoadPath();
    drawTunnelWalls();

    if (state.screen === "PLAYING") {
      drawObstacles();
      drawCar();
    }

    drawDynamicLighting();

    if (state.screen === "TITLE") {
      drawTitleScreen();
    } else if (state.screen === "GAMEOVER") {
      drawGameOverScreen();
    } else {
      drawPlayingScreen();
    }
  }

  /**
   * Render the game over overlay.
   */
  function drawGameOverScreen() {
    const cx = state.width / 2;
    const cy = state.height / 2;

    ctx.fillStyle = "rgba(13, 17, 23, 0.72)";
    ctx.fillRect(0, 0, state.width, state.height);

    const isWin = state.gameOverReason === "TUTORIAL COMPLETE!" || state.gameOverReason === "CHALLENGE COMPLETE!";
    ctx.fillStyle = isWin ? "#3fb950" : state.gameOverReason === "TIME'S UP!" ? "#58a6ff" : "#ff4d4f";
    ctx.font = "700 44px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(state.gameOverReason, cx, cy - 46);

    ctx.fillStyle = "#f0f6fc";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillText(`Score: ${state.score}   (Best: ${state.highScore})`, cx, cy + 4);

    ctx.fillStyle = "#8b949e";
    ctx.font = "500 15px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `Distance: ${Math.floor(state.distance)}m   •   Obstacles Avoided: ${state.avoidedCount}`,
      cx,
      cy + 34
    );

    const promptText = state.gameOverReason === "TUTORIAL COMPLETE!"
      ? "SPACE / Click: Start Racing Challenge  •  R: Replay Tutorial  •  ESC: Menu"
      : "SPACE / Click: Restart Level  •  ESC: Menu";
    ctx.fillStyle = "#58a6ff";
    ctx.font = "500 17px system-ui, -apple-system, sans-serif";
    ctx.fillText(promptText, cx, cy + 74);
  }

  /**
   * Main requestAnimationFrame loop.
   * @param {number} timestamp
   */
  function gameLoop(timestamp) {
    if (!state.lastTime) {
      state.lastTime = timestamp;
    }
    const dt = Math.min((timestamp - state.lastTime) / 1000, 0.1);
    state.lastTime = timestamp;

    update(dt);
    render();

    requestAnimationFrame(gameLoop);
  }

  function startGame(level = "ARCADE", forceRestart = false) {
    if (forceRestart || state.screen === "TITLE" || state.screen === "GAMEOVER") {
      state.level = level;
      state.scrollSpeed = state.cruiseSpeed;
      state.slipTimer = 0;
      state.timeRemaining = state.timeLimit;
      state.distance = 0;
      state.avoidedCount = 0;
      state.score = 0;
      state.obstacles = [];
      state.nextObstacleWorldX = state.scrollOffset + state.width * 0.8;
      state.car.x = Math.min(200, state.width * 0.25);
      state.car.y = getTunnelBounds(state.car.x).center;
      state.car.vy = 0;
      state.car.angle = 0;
      state.screen = "PLAYING";
    }
  }

  function getNextLevelOnContinue() {
    if (state.screen === "GAMEOVER" && state.gameOverReason === "TUTORIAL COMPLETE!") {
      return "ARCADE";
    }
    return state.screen === "GAMEOVER" ? state.level : "ARCADE";
  }

  // Event listeners
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("keydown", (e) => {
    state.keys[e.code] = true;
    if (e.code === "Space") {
      e.preventDefault();
      startGame(getNextLevelOnContinue());
    } else if (e.code === "KeyT" && state.screen === "TITLE") {
      e.preventDefault();
      startGame("TUTORIAL");
    } else if (e.code === "KeyR" && (state.screen === "PLAYING" || state.screen === "GAMEOVER")) {
      e.preventDefault();
      startGame(state.level, true);
    } else if (e.code === "Escape" && state.screen !== "TITLE") {
      e.preventDefault();
      state.screen = "TITLE";
    }
  });
  window.addEventListener("keyup", (e) => {
    state.keys[e.code] = false;
  });
  canvas.addEventListener("click", () => {
    startGame(getNextLevelOnContinue());
  });

  // Initialize
  resizeCanvas();
  initParticles();
  requestAnimationFrame(gameLoop);
})();
