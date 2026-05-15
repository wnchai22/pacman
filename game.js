(function () {
  "use strict";

  const TILE = 26;
  const PAC_SPEED = 7.2;
  const GHOST_SPEED = 6.4;
  const FRIGHT_SPEED = 4.2;
  const FRIGHT_MS = 6200;
  const DOT_SCORE = 10;
  const POWER_SCORE = 50;
  const GHOST_EAT_BASE = 200;

  const MAZE_LINES = [
    "############################",
    "#............##............#",
    "#.####.#####.##.#####.####.#",
    "#o####.#####.##.#####.####o#",
    "#.####.#####.##.#####.####.#",
    "#..........................#",
    "#.####.##.########.##.####.#",
    "#.####.##.########.##.####.#",
    "#......##....##....##......#",
    "######.##### ## #####.######",
    "     #.##### ## #####.#     ",
    "     #.##    P    ##.#     ",
    "     #.## ####### ##.#     ",
    "######.## #GGGGG# ##.######",
    "      .   #GGGGG#   .      ",
    "######.## ####### ##.######",
    "     #.##          ##.#     ",
    "     #.## ######## ##.#     ",
    "######.## ######## ##.######",
    "#............##............#",
    "#.####.#####.##.#####.####.#",
    "#.####.#####.##.#####.####.#",
    "#o..##.......  .......##..o#",
    "##.##.##.########.##.##.##.#",
    "#....##....##....##....#...#",
    "#.########## ## ##########.#",
    "#............##............#",
    "############################",
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const livesEl = document.getElementById("lives");
  const msgEl = document.getElementById("message");
  const restartBtn = document.getElementById("restart");

  const GRID_H = MAZE_LINES.length;
  const GRID_W = MAZE_LINES[0].length;

  canvas.width = GRID_W * TILE;
  canvas.height = GRID_H * TILE;

  /** @type {boolean[][]} */
  let walls;
  /** @type {Set<string>} */
  let dots;
  /** @type {Set<string>} */
  let powers;
  let playerStart = { x: 0, y: 0 };
  /** @type {{x:number,y:number}[]} */
  let ghostStarts = [];

  function key(x, y) {
    return x + "," + y;
  }

  function parseMaze() {
    walls = [];
    dots = new Set();
    powers = new Set();
    ghostStarts = [];
    for (let y = 0; y < GRID_H; y++) {
      const row = MAZE_LINES[y];
      walls[y] = [];
      for (let x = 0; x < GRID_W; x++) {
        const c = row[x];
        if (c === "#") {
          walls[y][x] = true;
        } else {
          walls[y][x] = false;
          if (c === ".") dots.add(key(x, y));
          if (c === "o" || c === "O") powers.add(key(x, y));
          if (c === "P") playerStart = { x, y };
          if (c === "G") ghostStarts.push({ x, y });
        }
      }
    }
    if (ghostStarts.length === 0) {
      ghostStarts.push({ x: Math.floor(GRID_W / 2), y: Math.floor(GRID_H / 2) });
    }
  }

  function isWall(x, y) {
    if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return true;
    return walls[y][x];
  }

  function validDirs(x, y, dirX, dirY) {
    const all = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ];
    const open = all.filter((d) => !isWall(x + d.dx, y + d.dy));
    const noReverse = open.filter(
      (d) => !(d.dx === -dirX && d.dy === -dirY)
    );
    return noReverse.length ? noReverse : open;
  }

  function firstStepToward(sx, sy, tx, ty) {
    if (sx === tx && sy === ty) return null;
    const q = [[sx, sy]];
    const parent = new Map([[key(sx, sy), null]]);
    const moves = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of moves) {
        const nx = x + dx;
        const ny = y + dy;
        const nk = key(nx, ny);
        if (isWall(nx, ny) || parent.has(nk)) continue;
        parent.set(nk, [x, y]);
        if (nx === tx && ny === ty) {
          let cur = [tx, ty];
          let p = parent.get(key(tx, ty));
          while (p) {
            if (p[0] === sx && p[1] === sy) {
              return { dx: cur[0] - sx, dy: cur[1] - sy };
            }
            cur = p;
            p = parent.get(key(p[0], p[1]));
          }
          return null;
        }
        q.push([nx, ny]);
      }
    }
    return null;
  }

  function createActor(startX, startY) {
    return {
      cellX: startX,
      cellY: startY,
      progress: 0,
      dirX: -1,
      dirY: 0,
      queuedX: -1,
      queuedY: 0,
      fromX: startX,
      fromY: startY,
      toX: startX,
      toY: startY,
    };
  }

  let pac;
  /** @type {ReturnType<typeof createGhost>[]} */
  let ghosts;
  let score = 0;
  let lives = 3;
  let frightenedUntil = 0;
  let ghostCombo = 0;
  let gameOver = false;
  let won = false;
  let respawnTimer = 0;
  let keys = {};

  const ghostPalette = ["#ff5555", "#ffb86c", "#8be9fd", "#bd93f9"];

  function createGhost(i) {
    const s = ghostStarts[i % ghostStarts.length];
    const offset = i % 4;
    const ox = (offset % 2) - 0;
    const oy = Math.floor(offset / 2) - 0;
    const gx = Math.min(GRID_W - 2, Math.max(1, s.x + ox));
    const gy = Math.min(GRID_H - 2, Math.max(1, s.y + oy));
    const g = {
      ...createActor(gx, gy),
      homeX: gx,
      homeY: gy,
      color: ghostPalette[i % ghostPalette.length],
      scatterCorner: [
        { x: 1, y: 1 },
        { x: GRID_W - 2, y: 1 },
        { x: 1, y: GRID_H - 2 },
        { x: GRID_W - 2, y: GRID_H - 2 },
      ][i % 4],
      mode: "chase",
      modeFlipAt: 0,
    };
    g.fromX = g.cellX;
    g.fromY = g.cellY;
    g.toX = g.cellX;
    g.toY = g.cellY;
    g.progress = 0;
    return g;
  }

  function resetLevel(keepScore) {
    parseMaze();
    if (!keepScore) score = 0;
    frightenedUntil = 0;
    ghostCombo = 0;
    gameOver = false;
    won = false;
    respawnTimer = 0;
    pac = createActor(playerStart.x, playerStart.y);
    pac.dirX = -1;
    pac.dirY = 0;
    pac.queuedX = -1;
    pac.queuedY = 0;
    ghosts = [0, 1, 2, 3].map((i) => createGhost(i));
    ghosts.forEach((g, idx) => {
      const opts = validDirs(g.cellX, g.cellY, g.dirX, g.dirY);
      if (opts.length) {
        const d = opts[idx % opts.length];
        g.dirX = d.dx;
        g.dirY = d.dy;
        g.queuedX = d.dx;
        g.queuedY = d.dy;
      }
    });
    msgEl.textContent = "";
    restartBtn.hidden = true;
    scoreEl.textContent = "Score: " + score;
    livesEl.textContent = "Lives: " + lives;
  }

  function eatAtCell(x, y, now) {
    const k = key(x, y);
    if (dots.has(k)) {
      dots.delete(k);
      score += DOT_SCORE;
      ghostCombo = 0;
    }
    if (powers.has(k)) {
      powers.delete(k);
      score += POWER_SCORE;
      frightenedUntil = now + FRIGHT_MS;
      ghostCombo = 0;
      for (const g of ghosts) {
        if (g.progress > 0.01) {
          g.dirX = -g.dirX;
          g.dirY = -g.dirY;
          const tmp = g.fromX;
          g.fromX = g.toX;
          g.toX = tmp;
          const tmp2 = g.fromY;
          g.fromY = g.toY;
          g.toY = tmp2;
          g.progress = 1 - g.progress;
        }
      }
    }
    scoreEl.textContent = "Score: " + score;
  }

  function tryStartMove(actor) {
    if (actor.progress > 0) return;
    let wantX = actor.queuedX;
    let wantY = actor.queuedY;
    if (wantX === 0 && wantY === 0) {
      wantX = actor.dirX;
      wantY = actor.dirY;
    }
    if (!isWall(actor.cellX + wantX, actor.cellY + wantY)) {
      actor.dirX = wantX;
      actor.dirY = wantY;
    }
    const dx = actor.dirX;
    const dy = actor.dirY;
    if (isWall(actor.cellX + dx, actor.cellY + dy)) return;
    actor.fromX = actor.cellX;
    actor.fromY = actor.cellY;
    actor.toX = actor.cellX + dx;
    actor.toY = actor.cellY + dy;
    actor.progress = 0.0001;
  }

  function advanceActor(actor, dt, speed) {
    if (actor.progress > 0) {
      actor.progress += speed * dt;
      if (actor.progress >= 1) {
        actor.progress = 0;
        actor.cellX = actor.toX;
        actor.cellY = actor.toY;
        actor.fromX = actor.cellX;
        actor.fromY = actor.cellY;
      }
    }
  }

  function actorPixelPos(actor) {
    const t =
      actor.progress > 0
        ? actor.progress
        : 0;
    const x = (actor.fromX + (actor.toX - actor.fromX) * t + 0.5) * TILE;
    const y = (actor.fromY + (actor.toY - actor.fromY) * t + 0.5) * TILE;
    return { x, y };
  }

  function pickGhostDir(g, now) {
    if (g.progress !== 0) return;

    const opts = validDirs(g.cellX, g.cellY, g.dirX, g.dirY);
    if (opts.length === 0) {
      g.queuedX = -g.dirX;
      g.queuedY = -g.dirY;
      return;
    }

    const frightened = now < frightenedUntil;

    if (frightened) {
      const pick = opts[Math.floor(Math.random() * opts.length)];
      g.queuedX = pick.dx;
      g.queuedY = pick.dy;
      return;
    }

    if (g.mode === "scatter") {
      const tx = g.scatterCorner.x;
      const ty = g.scatterCorner.y;
      let best = opts[0];
      let bestD = 1e9;
      for (const o of opts) {
        const nx = g.cellX + o.dx;
        const ny = g.cellY + o.dy;
        const d = Math.abs(nx - tx) + Math.abs(ny - ty);
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      g.queuedX = best.dx;
      g.queuedY = best.dy;
      return;
    }

    const step = firstStepToward(g.cellX, g.cellY, pac.cellX, pac.cellY);
    if (step) {
      const match = opts.find((o) => o.dx === step.dx && o.dy === step.dy);
      if (match) {
        g.queuedX = match.dx;
        g.queuedY = match.dy;
        return;
      }
    }
    const pick = opts[Math.floor(Math.random() * opts.length)];
    g.queuedX = pick.dx;
    g.queuedY = pick.dy;
  }

  function updateGhostModes(now) {
    const cycle = 7000;
    const phase = Math.floor(now / cycle) % 4;
    const scatter = phase === 1 || phase === 3;
    for (const g of ghosts) {
      g.mode = scatter ? "scatter" : "chase";
    }
  }

  function tick(now, dt) {
    if (gameOver || won) return;
    if (respawnTimer > 0) {
      respawnTimer -= dt;
      if (respawnTimer <= 0) {
        pac = createActor(playerStart.x, playerStart.y);
        pac.dirX = -1;
        pac.dirY = 0;
        for (let i = 0; i < ghosts.length; i++) {
          ghosts[i] = createGhost(i);
        }
      }
      return;
    }

    updateGhostModes(now);

    const frightened = now < frightenedUntil;
    const pacSpeed = PAC_SPEED * (keys["Shift"] ? 1.15 : 1);
    const gSpeed = frightened ? FRIGHT_SPEED : GHOST_SPEED;

    if (keys["ArrowUp"]) {
      pac.queuedX = 0;
      pac.queuedY = -1;
    } else if (keys["ArrowDown"]) {
      pac.queuedX = 0;
      pac.queuedY = 1;
    } else if (keys["ArrowLeft"]) {
      pac.queuedX = -1;
      pac.queuedY = 0;
    } else if (keys["ArrowRight"]) {
      pac.queuedX = 1;
      pac.queuedY = 0;
    }

    const pacCellBefore = key(pac.cellX, pac.cellY);
    advanceActor(pac, dt, pacSpeed);
    if (key(pac.cellX, pac.cellY) !== pacCellBefore) {
      eatAtCell(pac.cellX, pac.cellY, now);
    }
    tryStartMove(pac);

    for (const g of ghosts) {
      advanceActor(g, dt, gSpeed);
      pickGhostDir(g, now);
      tryStartMove(g);
    }

    if (dots.size + powers.size === 0) {
      won = true;
      msgEl.textContent = "You cleared the maze!";
      restartBtn.hidden = false;
      return;
    }

    const pp = actorPixelPos(pac);
    for (const g of ghosts) {
      const gp = actorPixelPos(g);
      const dist = Math.hypot(pp.x - gp.x, pp.y - gp.y);
      if (dist < TILE * 0.55) {
        if (frightened) {
          ghostCombo += 1;
          score += GHOST_EAT_BASE * ghostCombo;
          scoreEl.textContent = "Score: " + score;
          g.cellX = g.homeX;
          g.cellY = g.homeY;
          g.fromX = g.homeX;
          g.fromY = g.homeY;
          g.toX = g.homeX;
          g.toY = g.homeY;
          g.progress = 0;
          const opts = validDirs(g.cellX, g.cellY, 0, 0);
          if (opts.length) {
            const d = opts[Math.floor(Math.random() * opts.length)];
            g.dirX = d.dx;
            g.dirY = d.dy;
          }
        } else {
          lives -= 1;
          livesEl.textContent = "Lives: " + lives;
          if (lives <= 0) {
            gameOver = true;
            msgEl.textContent = "Game over";
            restartBtn.hidden = false;
          } else {
            respawnTimer = 1.2;
            msgEl.textContent = "Ouch!";
            setTimeout(() => {
              if (!gameOver && !won) msgEl.textContent = "";
            }, 900);
          }
          return;
        }
      }
    }
  }

  function drawMaze() {
    ctx.fillStyle = "#0a0a12";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        if (!walls[y][x]) continue;
        const px = x * TILE;
        const py = y * TILE;
        ctx.fillStyle = "#3b5bdb";
        ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        ctx.strokeStyle = "#5c7cfa";
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
      }
    }

    ctx.fillStyle = "#f1fa8c";
    for (const k of dots) {
      const [x, y] = k.split(",").map(Number);
      ctx.beginPath();
      ctx.arc(x * TILE + TILE / 2, y * TILE + TILE / 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#ffb86c";
    for (const k of powers) {
      const [x, y] = k.split(",").map(Number);
      ctx.beginPath();
      ctx.arc(x * TILE + TILE / 2, y * TILE + TILE / 2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPac() {
    const { x, y } = actorPixelPos(pac);
    const mouth = 0.22 + 0.12 * Math.sin(performance.now() / 80);
    const baseAngle =
      pac.dirX === 1
        ? 0
        : pac.dirX === -1
          ? Math.PI
          : pac.dirY === -1
            ? -Math.PI / 2
            : Math.PI / 2;

    ctx.fillStyle = "#ffe066";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, TILE * 0.42, baseAngle + mouth, baseAngle + Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();
  }

  function drawGhosts(now) {
    const frightened = now < frightenedUntil;
    for (const g of ghosts) {
      const { x, y } = actorPixelPos(g);
      const r = TILE * 0.38;
      ctx.fillStyle = frightened ? "#4444ff" : g.color;
      ctx.beginPath();
      ctx.arc(x, y - r * 0.15, r, Math.PI, 0);
      ctx.lineTo(x + r, y + r * 0.55);
      const w = (r * 2) / 4;
      for (let i = 0; i < 4; i++) {
        const bx = x + r - i * w * 2;
        ctx.quadraticCurveTo(bx - w, y + r * 0.85, bx - w * 2, y + r * 0.55);
      }
      ctx.closePath();
      ctx.fill();
      if (frightened) {
        ctx.fillStyle = "#e0e0ff";
        ctx.beginPath();
        ctx.arc(x - r * 0.35, y - r * 0.1, r * 0.18, 0, Math.PI * 2);
        ctx.arc(x + r * 0.35, y - r * 0.1, r * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0a0a12";
        ctx.beginPath();
        ctx.arc(x - r * 0.35 + 2, y - r * 0.08, r * 0.08, 0, Math.PI * 2);
        ctx.arc(x + r * 0.35 + 2, y - r * 0.08, r * 0.08, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(x - r * 0.32, y - r * 0.12, r * 0.22, 0, Math.PI * 2);
        ctx.arc(x + r * 0.32, y - r * 0.12, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#222";
        ctx.beginPath();
        ctx.arc(x - r * 0.28 + g.dirX * 2, y - r * 0.1 + g.dirY * 2, r * 0.1, 0, Math.PI * 2);
        ctx.arc(x + r * 0.28 + g.dirX * 2, y - r * 0.1 + g.dirY * 2, r * 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function render(now) {
    drawMaze();
    drawPac();
    drawGhosts(now);
    if (frightenedUntil > now) {
      const left = Math.ceil((frightenedUntil - now) / 1000);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.font = "14px system-ui,sans-serif";
      ctx.textAlign = "right";
      ctx.fillText("Power: " + left + "s", canvas.width - 8, 18);
      ctx.textAlign = "start";
    }
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    tick(now, dt);
    render(now);
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
      e.preventDefault();
    }
    if (e.key === "Shift") keys["Shift"] = true;
    if (e.key.startsWith("Arrow")) keys[e.key] = true;
    if ((gameOver || won) && e.key === " ") {
      lives = 3;
      resetLevel(false);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "Shift") keys["Shift"] = false;
    if (e.key.startsWith("Arrow")) keys[e.key] = false;
  });

  restartBtn.addEventListener("click", () => {
    lives = 3;
    resetLevel(false);
  });

  resetLevel(false);
  requestAnimationFrame(frame);
})();
