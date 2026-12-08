/**
 * public/sketch.js - 淡水河岸群島 p5.js (WEBGL) 高細節寫實風格重製版
 * 說明：瀏覽器 WEBGL 無法承載數億個幾何圖形，因此本版改以
 * 1. 高密度程式化地形網格（Noise 起伏河岸、沙灘、草坡與石砌護岸）
 * 2. 動態波浪河面與岸邊水花帶（頂點波浪 + 多層水紋）
 * 3. 多層次建築結構（紅磚砌面、窗框玻璃、屋簷挑樑、階梯、欄杆、碼頭繫船柱與靠岸船隻）
 * 4. 完整保留 Socket.IO 多人同步（join / move / progress / reset / rank / chat）與寵物開船救援
 */

const SHIRT_COLORS = [
  "#dc2626", "#ea580c", "#d97706", "#16a34a",
  "#0284c7", "#2563eb", "#7c3aed", "#db2777"
];

const BEACH_RADIUS = 290;
const GRAVITY = 0.65;
const JUMP_FORCE = 11.5;
const TOTAL_QUESTIONS = 6;

// 五座河岸群島地標座標與範圍
const ISLANDS = [
  { id: "ferry",   x: 0,    z: 0,    grass: 240, beach: 290, name: "渡輪碼頭樞紐", theme: "ferry" },
  { id: "park",    x: -500, z: 80,   grass: 190, beach: 235, name: "河濱綠意公園", theme: "pavilion" },
  { id: "academy", x: 0,    z: -525, grass: 185, beach: 230, name: "紅毛城山坡學堂", theme: "academy" },
  { id: "wharf",   x: 500,  z: -80,  grass: 195, beach: 240, name: "漁人觀景水岸", theme: "wharf" },
  { id: "market",  x: 80,   z: 505,  grass: 200, beach: 245, name: "老街美食市集", theme: "market" }
];

// 金色弧形步橋連接五座河岸島嶼
const ISLAND_BRIDGES = [
  { ax: 0, az: -220, bx: 0, bz: -355, width: 62 },
  { ax: 220, az: -35, bx: 320, bz: -65, width: 62 },
  { ax: 35, az: 220, bx: 55, bz: 320, width: 62 },
  { ax: -220, az: 35, bx: -320, bz: 55, width: 62 }
];

let gameStarted = false;
let timeOfDay = "morning";
let isChatOpen = false;

// 相機參數
let camYaw = 0.62;
let camPitch = 0.42;
let camDist = 440;
let isDraggingCam = false;
let prevMouseX = 0;
let prevMouseY = 0;

// 本地玩家狀態
const localPlayer = {
  id: "local_temp",
  name: "淡水旅人",
  characterId: 0,
  shirtColor: SHIRT_COLORS[0],
  petType: "dog",
  x: 0,
  y: 0,
  z: 60,
  vy: 0,
  rotY: 0,
  isGrounded: true,
  isSwimming: false,
  isDrowning: false,
  isRescued: false,
  walkCycle: 0,
  chatText: "",
  chatExpiresAt: 0,
  correctCount: 0,
  firstTryCorrectCount: 0
};

let swimTotalTime = 0;
let swimIdleTime = 0;

const localPet = {
  x: -28,
  y: 0,
  z: 60,
  rotY: 0,
  drivingBoat: false,
  boatX: 0,
  boatZ: 0,
  boatRotY: 0
};

// 場景物件集合
let trees = [];
let bushes = [];
let rocks = [];
let lamps = [];
let clouds = [];
let seagulls = [];
let sailboats = [];

// 集章與金幣
const stampPoints = [
  { id: "01", name: "渡輪碼頭樞紐", x: 0, z: 20, collected: false },
  { id: "02", name: "河濱綠意公園", x: -500, z: 115, collected: false },
  { id: "03", name: "紅毛城山坡學堂", x: 0, z: -475, collected: false },
  { id: "04", name: "漁人觀景水岸", x: 500, z: -40, collected: false },
  { id: "05", name: "老街美食市集", x: 80, z: 455, collected: false }
];

const coinPoints = [
  [-115, 25], [115, 25], [0, -140], [0, 140],
  [-500, 150], [-560, 45], [0, -570], [60, -470],
  [500, -10], [560, -110], [80, 430], [140, 525]
].map(([x, z]) => ({ x, z, collected: false }));

const walkers = [
  { name: "河濱散步旅人", x: -500, z: 120, speed: 42, path: [[-570, 120], [-430, 120], [-430, 160], [-570, 160]], target: 1, color: "#10b981" },
  { name: "山坡導覽員", x: 0, z: -465, speed: 38, path: [[-65, -465], [65, -465], [65, -425], [-65, -425]], target: 1, color: "#f59e0b" },
  { name: "老街美食客", x: 80, z: 445, speed: 35, path: [[15, 445], [145, 445], [145, 480], [15, 480]], target: 1, color: "#ef4444" }
];

const cyclist = {
  x: 0, z: 55, target: 1, speed: 60,
  path: [[-105, 55], [105, 55], [105, -20], [-105, -20]]
};

let collectedStamps = 0;
let collectedCoins = 0;
let lastCollectNotice = "沿著金色弧形步橋，探索五座河岸地標！";

// Socket.IO 狀態
let socket = null;
let remotePlayers = {};
let leaderboard = [];
let lastMoveEmitTime = 0;

// ==========================================
// 1. UI 與 Socket.IO 初始化
// ==========================================
function initUI() {
  const colorGrid = document.getElementById("color-grid");
  SHIRT_COLORS.forEach((hex, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "color-btn" + (idx === 0 ? " active" : "");
    btn.style.backgroundColor = hex;
    btn.addEventListener("click", () => {
      document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      localPlayer.characterId = idx;
      localPlayer.shirtColor = hex;
    });
    colorGrid.appendChild(btn);
  });

  document.querySelectorAll(".pet-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".pet-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      localPlayer.petType = btn.dataset.pet;
    });
  });

  document.getElementById("start-btn").addEventListener("click", () => {
    const rawNick = document.getElementById("nickname-input").value.trim();
    const chars = Array.from(rawNick).slice(0, 12).join("");
    localPlayer.name = chars || "淡水旅人";
    gameStarted = true;
    document.getElementById("setup-modal").style.display = "none";
    document.getElementById("hud").style.display = "block";
    connectSocketServer();
  });

  document.querySelectorAll(".time-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".time-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      timeOfDay = btn.dataset.time;
    });
  });

  document.getElementById("chat-send-btn").addEventListener("click", sendChatMessage);

  document.getElementById("btn-answer-normal").addEventListener("click", () => {
    if (localPlayer.correctCount < TOTAL_QUESTIONS) {
      localPlayer.correctCount += 1;
      emitProgress();
    }
  });

  document.getElementById("btn-answer-first").addEventListener("click", () => {
    if (localPlayer.correctCount < TOTAL_QUESTIONS) {
      localPlayer.correctCount += 1;
      localPlayer.firstTryCorrectCount = Math.min(
        localPlayer.correctCount,
        localPlayer.firstTryCorrectCount + 1
      );
      emitProgress();
    }
  });

  document.getElementById("btn-all-six").addEventListener("click", () => {
    localPlayer.correctCount = TOTAL_QUESTIONS;
    localPlayer.firstTryCorrectCount = Math.max(localPlayer.firstTryCorrectCount, 4);
    emitProgress();
  });

  document.getElementById("btn-reset-round").addEventListener("click", () => {
    if (!socket) return;
    const keyInput = document.getElementById("teacher-key-input");
    socket.emit("reset", { teacherKey: keyInput.value });
  });
}

function connectSocketServer() {
  if (typeof io !== "function") {
    appendChatLine("系統", "目前為離線展示模式；啟動 node server.js 後即可即時多人連線。", true);
    return;
  }

  socket = io();

  socket.on("connect", () => {
    localPlayer.id = socket.id;
    socket.emit("join", {
      nickname: localPlayer.name,
      characterId: localPlayer.characterId
    });
    updateOnlineCount();
  });

  socket.on("joined", (info) => {
    localPlayer.id = info.id;
    localPlayer.name = info.nickname;
    localPlayer.characterId = info.characterId;
    localPlayer.shirtColor = SHIRT_COLORS[info.characterId % SHIRT_COLORS.length];
    appendChatLine("系統", `已加入河岸群島：${info.nickname}`, true);
  });

  socket.on("players", (serverPlayers) => {
    const nextMap = {};
    for (const sp of serverPlayers) {
      if (sp.id === socket.id) continue;
      const prev = remotePlayers[sp.id];
      const movedDist = prev ? Math.hypot(sp.x - prev.x, sp.z - prev.z) : 0;
      nextMap[sp.id] = {
        id: sp.id,
        name: sp.nickname,
        characterId: sp.characterId,
        shirtColor: SHIRT_COLORS[(sp.characterId || 0) % SHIRT_COLORS.length],
        x: sp.x,
        y: 0,
        z: sp.z,
        rotY: sp.yaw,
        walkCycle: (prev ? prev.walkCycle : 0) + (movedDist > 0.2 ? 0.35 : 0),
        chatText: prev ? prev.chatText : "",
        chatExpiresAt: prev ? prev.chatExpiresAt : 0
      };
    }
    remotePlayers = nextMap;
    updateOnlineCount();
  });

  socket.on("rank", (data) => {
    leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
    renderLeaderboard();
  });

  socket.on("roundReset", () => {
    localPlayer.correctCount = 0;
    localPlayer.firstTryCorrectCount = 0;
    updateQuizUI();
    appendChatLine("系統", "老師已重置並開啟新一局！", true);
  });

  socket.on("resetResult", (res) => {
    appendChatLine("系統", res.message, true);
  });

  socket.on("chat", (msg) => {
    appendChatLine(msg.nickname, msg.text);
    if (remotePlayers[msg.id]) {
      remotePlayers[msg.id].chatText = msg.text;
      remotePlayers[msg.id].chatExpiresAt = Date.now() + 5500;
    }
  });
}

function updateOnlineCount() {
  const el = document.getElementById("online-status");
  if (!el) return;
  const total = Object.keys(remotePlayers).length + (gameStarted ? 1 : 0);
  el.textContent = `● 線上玩家：${total} 人`;
}

function emitMove() {
  if (!socket || !socket.connected || !gameStarted) return;
  const now = Date.now();
  if (now - lastMoveEmitTime < 80) return;
  lastMoveEmitTime = now;
  socket.emit("move", {
    x: Math.round(localPlayer.x * 10) / 10,
    z: Math.round(localPlayer.z * 10) / 10,
    yaw: Math.round(localPlayer.rotY * 100) / 100
  });
}

function emitProgress() {
  updateQuizUI();
  if (!socket || !socket.connected) return;
  socket.emit("progress", {
    correctCount: localPlayer.correctCount,
    firstTryCorrectCount: localPlayer.firstTryCorrectCount
  });
}

function updateQuizUI() {
  const el = document.getElementById("quiz-progress");
  if (!el) return;
  el.textContent = `答對：${localPlayer.correctCount} / ${TOTAL_QUESTIONS} ｜ 首答對：${localPlayer.firstTryCorrectCount} / ${TOTAL_QUESTIONS}`;
}

function renderLeaderboard() {
  const container = document.getElementById("rank-list");
  if (!container) return;
  if (leaderboard.length === 0) {
    container.innerHTML = `<div class="rank-row"><span>目前尚無玩家</span><span>-</span></div>`;
    return;
  }

  container.innerHTML = leaderboard.map((item, idx) => {
    const timeText = item.completed && item.elapsedMs != null
      ? `・${(item.elapsedMs / 1000).toFixed(1)}s (#${item.finishOrder})`
      : "";
    return `
      <div class="rank-row">
        <span>#${idx + 1} ${escapeHtml(item.nickname)}</span>
        <span>${item.correctCount}/6 (首${item.firstTryCorrectCount})${timeText}</span>
      </div>
    `;
  }).join("");
}

// ==========================================
// 2. 聊天室與快捷鍵
// ==========================================
function toggleChat(open) {
  const wrap = document.getElementById("chat-input-wrap");
  const hint = document.getElementById("chat-hint");
  const input = document.getElementById("chat-input");
  isChatOpen = open;

  if (open) {
    wrap.classList.add("open");
    hint.style.display = "none";
    input.focus();
  } else {
    wrap.classList.remove("open");
    hint.style.display = "block";
    input.blur();
  }
}

function sendChatMessage() {
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (text) {
    localPlayer.chatText = text;
    localPlayer.chatExpiresAt = Date.now() + 5500;
    if (socket && socket.connected) {
      socket.emit("chat", { text });
    } else {
      appendChatLine(localPlayer.name, text);
    }
  }
  input.value = "";
  toggleChat(false);
}

function appendChatLine(sender, text, isSystem = false) {
  const box = document.getElementById("chat-messages");
  const div = document.createElement("div");
  div.className = "chat-line" + (isSystem ? " chat-system" : "");
  if (isSystem) {
    div.textContent = text;
  } else {
    div.innerHTML = `<strong>${escapeHtml(sender)}：</strong>${escapeHtml(text)}`;
  }
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

// ==========================================
// 3. p5.js 生命週期
// ==========================================
function setup() {
  const canvas = createCanvas(windowWidth, windowHeight, WEBGL);
  canvas.parent("canvas-container");
  noStroke();
  initUI();
  generateWorldProps();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

function generateWorldProps() {
  trees = [
    { x: -155, z: -95, scale: 1.15, type: "round" },
    { x: 155, z: -95, scale: 1.1, type: "pine" },
    { x: -145, z: 125, scale: 1.05, type: "sakura" },
    { x: 145, z: 125, scale: 1.15, type: "round" },
    { x: -585, z: 20, scale: 1.2, type: "sakura" },
    { x: -415, z: 10, scale: 1.1, type: "round" },
    { x: -590, z: 150, scale: 1.05, type: "pine" },
    { x: -410, z: 150, scale: 1.12, type: "sakura" },
    { x: -110, z: -585, scale: 1.2, type: "pine" },
    { x: 110, z: -585, scale: 1.15, type: "round" },
    { x: -120, z: -455, scale: 1.0, type: "sakura" },
    { x: 120, z: -455, scale: 1.05, type: "pine" },
    { x: 415, z: -155, scale: 1.1, type: "pine" },
    { x: 585, z: -155, scale: 1.15, type: "round" },
    { x: 430, z: 15, scale: 1.0, type: "round" },
    { x: -15, z: 430, scale: 1.05, type: "sakura" },
    { x: 180, z: 430, scale: 1.1, type: "round" },
    { x: -10, z: 595, scale: 1.15, type: "pine" },
    { x: 180, z: 595, scale: 1.05, type: "round" }
  ];

  bushes = [
    { x: -85, z: -150, flower: "#f472b6" }, { x: 85, z: -150, flower: "#fbbf24" },
    { x: -550, z: 75, flower: "#f472b6" }, { x: -450, z: 75, flower: "#60a5fa" },
    { x: -75, z: -510, flower: "#fbbf24" }, { x: 75, z: -510, flower: "#f472b6" },
    { x: 440, z: -85, flower: "#60a5fa" }, { x: 25, z: 550, flower: "#fbbf24" }
  ];

  rocks = [
    { x: -255, z: -140, s: 1.25 }, { x: -275, z: -118, s: 0.85 },
    { x: 260, z: 140, s: 1.35 }, { x: 242, z: 162, s: 0.8 },
    { x: -690, z: 135, s: 1.15 }, { x: 205, z: -610, s: 1.3 },
    { x: 695, z: -150, s: 1.2 }, { x: 275, z: 590, s: 1.25 }
  ];

  lamps = [
    { x: -85, z: -55 }, { x: 85, z: -55 }, { x: -85, z: 95 }, { x: 85, z: 95 },
    { x: -545, z: 140 }, { x: -455, z: 140 },
    { x: -65, z: -445 }, { x: 65, z: -445 },
    { x: 440, z: -30 }, { x: 555, z: -30 },
    { x: 25, z: 435 }, { x: 135, z: 435 }
  ];

  clouds = [
    { x: -440, y: -340, z: -340, scale: 1.25, speed: 9 },
    { x: 290, y: -370, z: -460, scale: 1.55, speed: 7 },
    { x: -230, y: -320, z: 370, scale: 1.15, speed: 11 },
    { x: 540, y: -350, z: 270, scale: 1.35, speed: 8 },
    { x: 45, y: -390, z: -45, scale: 1.45, speed: 6 }
  ];

  sailboats = [
    { cx: -270, cz: -290, r: 95, angle: 0.4, speed: 0.15, sailColor: "#f8fafc" },
    { cx: 320, cz: 270, r: 110, angle: 2.2, speed: -0.12, sailColor: "#fde68a" },
    { cx: -330, cz: 370, r: 85, angle: 4.1, speed: 0.17, sailColor: "#bae6fd" }
  ];

  seagulls = [
    { cx: 0, cz: 0, r: 185, y: -180, angle: 0, speed: 0.55 },
    { cx: -500, cz: 80, r: 145, y: -170, angle: 2.1, speed: 0.62 },
    { cx: 500, cz: -80, r: 155, y: -190, angle: 4.2, speed: 0.5 }
  ];
}

function isOnIslandOrBridge(x, z) {
  for (const island of ISLANDS) {
    if (hypot2D(x - island.x, z - island.z) <= island.beach) return true;
  }
  for (const bridge of ISLAND_BRIDGES) {
    if (pointToSegmentDistance(x, z, bridge.ax, bridge.az, bridge.bx, bridge.bz) <= bridge.width / 2) {
      return true;
    }
  }
  return false;
}

function pointToSegmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq === 0) return hypot2D(px - ax, pz - az);
  const t = constrain(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1);
  return hypot2D(px - (ax + t * dx), pz - (az + t * dz));
}

function getNearestIsland(x, z) {
  return ISLANDS.reduce((best, island) => {
    const distance = hypot2D(x - island.x, z - island.z);
    return !best || distance < best.distance ? { island, distance } : best;
  }, null).island;
}

function draw() {
  const dt = min(deltaTime / 1000, 0.1);
  applyLightingAndSky();

  if (gameStarted) {
    updateLocalPlayer(dt);
    updateLocalPetAndRescue();
    updateExplorationSystems(dt);
    emitMove();
  } else {
    localPlayer.rotY += 0.015;
    localPet.x = cos(frameCount * 0.03) * 42;
    localPet.z = 60 + sin(frameCount * 0.03) * 42;
    localPet.rotY = -frameCount * 0.03;
  }

  updateCamera();

  drawSkyDetails(dt);
  drawRiverMeshAndIslands();
  drawSailboats(dt);
  drawRocksAndBushes();
  drawCampfireAndLamps();
  drawTrees();
  drawRealisticLandmarks();
  drawExplorationCollectibles();
  drawPatrolNPCs();
  drawCyclist();

  drawCharacter(localPlayer);
  drawPetAndBoat(localPet, localPlayer.petType);

  for (const id in remotePlayers) {
    drawCharacter(remotePlayers[id]);
  }

  updateFloatingLabels();
}

// ==========================================
// 4. 光影與天空雲海
// ==========================================
function applyLightingAndSky() {
  if (timeOfDay === "morning") {
    background(135, 206, 248);
    ambientLight(178, 188, 204);
    directionalLight(255, 248, 232, -0.45, 0.82, -0.35);
    directionalLight(160, 208, 246, 0.5, 0.35, 0.55);
  } else if (timeOfDay === "dusk") {
    background(242, 142, 94);
    ambientLight(168, 118, 126);
    directionalLight(255, 166, 88, -0.82, 0.4, -0.25);
    directionalLight(155, 108, 168, 0.5, 0.4, 0.5);
  } else {
    background(14, 22, 44);
    ambientLight(60, 74, 112);
    directionalLight(115, 142, 210, 0.4, 0.85, 0.3);
    pointLight(255, 155, 65, 0, -35, 48);
  }
}

function drawSkyDetails(dt) {
  for (const c of clouds) {
    c.x += c.speed * dt;
    if (c.x > 980) c.x = -980;

    push();
    translate(c.x, c.y, c.z);
    scale(c.scale);
    if (timeOfDay === "dusk") fill(255, 206, 178, 235);
    else if (timeOfDay === "night") fill(48, 64, 98, 210);
    else fill(255, 255, 255, 242);

    sphere(28, 10, 8);
    push(); translate(-24, 6, 4); sphere(21, 10, 8); pop();
    push(); translate(25, 5, -3); sphere(23, 10, 8); pop();
    push(); translate(0, 10, 14); sphere(19, 10, 8); pop();
    pop();
  }

  for (const g of seagulls) {
    g.angle += g.speed * dt;
    const gx = g.cx + cos(g.angle) * g.r;
    const gz = g.cz + sin(g.angle) * g.r;
    const gy = g.y + sin(frameCount * 0.08 + g.angle) * 6;
    const wingFlap = sin(frameCount * 0.28 + g.angle) * 0.45;

    push();
    translate(gx, gy, gz);
    rotateY(-g.angle);
    fill(252, 252, 254);
    box(4, 3, 12);
    push(); translate(-6, 0, 0); rotateZ(wingFlap); box(10, 1.5, 4); pop();
    push(); translate(6, 0, 0); rotateZ(-wingFlap); box(10, 1.5, 4); pop();
    pop();
  }
}

// ==========================================
// 5. 玩家物理與游泳溺水
// ==========================================
function updateLocalPlayer(dt) {
  if (localPlayer.isRescued) return;

  let moveX = 0;
  let moveZ = 0;

  if (!isChatOpen) {
    const forwardX = -sin(camYaw);
    const forwardZ = -cos(camYaw);
    const rightX = cos(camYaw);
    const rightZ = -sin(camYaw);

    if (keyIsDown(87) || keyIsDown(UP_ARROW)) { moveX += forwardX; moveZ += forwardZ; }
    if (keyIsDown(83) || keyIsDown(DOWN_ARROW)) { moveX -= forwardX; moveZ -= forwardZ; }
    if (keyIsDown(65) || keyIsDown(LEFT_ARROW)) { moveX -= rightX; moveZ -= rightZ; }
    if (keyIsDown(68) || keyIsDown(RIGHT_ARROW)) { moveX += rightX; moveZ += rightZ; }
  }

  const isMoving = hypot2D(moveX, moveZ) > 0.01;
  const inWater = !isOnIslandOrBridge(localPlayer.x, localPlayer.z);

  if (!localPlayer.isDrowning && isMoving) {
    const len = hypot2D(moveX, moveZ);
    moveX /= len;
    moveZ /= len;

    const speed = inWater ? 2.6 : 4.5;
    localPlayer.x += moveX * speed;
    localPlayer.z += moveZ * speed;
    localPlayer.rotY = atan2(moveX, moveZ);
    localPlayer.walkCycle += dt * (inWater ? 9 : 13);
  }

  localPlayer.y += localPlayer.vy;
  if (inWater) {
    const waterSurfaceY = 14;
    if (localPlayer.y >= waterSurfaceY) {
      localPlayer.y = waterSurfaceY;
      localPlayer.vy = 0;
      localPlayer.isGrounded = true;
    } else {
      localPlayer.vy += GRAVITY * 0.7;
    }
  } else {
    if (localPlayer.y >= 0) {
      localPlayer.y = 0;
      localPlayer.vy = 0;
      localPlayer.isGrounded = true;
    } else {
      localPlayer.vy += GRAVITY;
    }
  }

  const swimAlert = document.getElementById("swim-alert");
  const swimText = document.getElementById("swim-status-text");
  const swimBar = document.getElementById("swim-progress");

  if (inWater && localPlayer.y >= 10) {
    localPlayer.isSwimming = true;
    swimAlert.style.display = "flex";

    if (!localPlayer.isDrowning) {
      swimTotalTime += dt;
      if (isMoving) swimIdleTime = 0;
      else swimIdleTime += dt;

      const idleRatio = swimIdleTime / 3.0;
      const totalRatio = swimTotalTime / 10.0;
      const dangerRatio = min(1, max(idleRatio, totalRatio));
      swimBar.style.width = `${Math.round(dangerRatio * 100)}%`;

      if (idleRatio > totalRatio) {
        swimAlert.classList.add("danger");
        swimBar.style.background = "#ef4444";
        swimText.textContent = `⚠️ 停止移動警告！${max(0, 3 - swimIdleTime).toFixed(1)} 秒後溺水`;
      } else {
        swimAlert.classList.toggle("danger", swimTotalTime > 7);
        swimBar.style.background = swimTotalTime > 7 ? "#ef4444" : "#38bdf8";
        swimText.textContent = `🌊 體力剩餘：${max(0, 10 - swimTotalTime).toFixed(1)} 秒（停下超過 3 秒也會溺水）`;
      }

      if (swimIdleTime >= 3.0 || swimTotalTime >= 10.0) {
        triggerDrowning();
      }
    } else {
      swimAlert.classList.add("danger");
      swimBar.style.width = "100%";
      swimBar.style.background = "#ef4444";
      swimText.textContent = `🆘 溺水了！你的${getPetLabel(localPlayer.petType)}正在開救援船趕來！`;
    }
  } else if (!inWater) {
    localPlayer.isSwimming = false;
    localPlayer.isDrowning = false;
    swimTotalTime = 0;
    swimIdleTime = 0;
    swimAlert.style.display = "none";
    swimAlert.classList.remove("danger");
  }
}

function triggerDrowning() {
  localPlayer.isDrowning = true;
  localPlayer.chatText = "救命啊！我溺水了！";
  localPlayer.chatExpiresAt = Date.now() + 5000;
  appendChatLine("系統", `${localPlayer.name} 溺水了！${getPetLabel(localPlayer.petType)}正開救援船趕來！`, true);

  const nearestIsland = getNearestIsland(localPlayer.x, localPlayer.z);
  const angleToPlayer = atan2(localPlayer.x - nearestIsland.x, localPlayer.z - nearestIsland.z);
  localPet.drivingBoat = true;
  localPet.boatX = nearestIsland.x + sin(angleToPlayer) * (nearestIsland.beach - 15);
  localPet.boatZ = nearestIsland.z + cos(angleToPlayer) * (nearestIsland.beach - 15);
  localPet.boatRotY = angleToPlayer;
}

function updateLocalPetAndRescue() {
  if (!localPet.drivingBoat) {
    const targetX = localPlayer.x - cos(localPlayer.rotY) * 28;
    const targetZ = localPlayer.z + sin(localPlayer.rotY) * 28;
    const dx = targetX - localPet.x;
    const dz = targetZ - localPet.z;
    const dist = hypot2D(dx, dz);

    if (dist > 4) {
      localPet.x += dx * 0.08;
      localPet.z += dz * 0.08;
      localPet.rotY = atan2(dx, dz);
    }
    return;
  }

  if (localPlayer.isDrowning && !localPlayer.isRescued) {
    const dx = localPlayer.x - localPet.boatX;
    const dz = localPlayer.z - localPet.boatZ;
    const dist = hypot2D(dx, dz);

    if (dist > 22) {
      const speed = 7.5;
      localPet.boatX += (dx / dist) * speed;
      localPet.boatZ += (dz / dist) * speed;
      localPet.boatRotY = atan2(dx, dz);
    } else {
      localPlayer.isDrowning = false;
      localPlayer.isRescued = true;
      localPlayer.chatText = "得救了！謝謝小夥伴";
      localPlayer.chatExpiresAt = Date.now() + 4000;
    }
    localPet.x = localPet.boatX;
    localPet.z = localPet.boatZ;
    localPet.rotY = localPet.boatRotY;
    return;
  }

  if (localPlayer.isRescued) {
    const safeIsland = getNearestIsland(localPet.boatX, localPet.boatZ);
    const dxToLand = safeIsland.x - localPet.boatX;
    const dzToLand = safeIsland.z - localPet.boatZ;
    const distFromLand = hypot2D(dxToLand, dzToLand);
    const safeRadius = safeIsland.grass - 30;

    if (distFromLand > safeRadius) {
      const dirX = dxToLand / (distFromLand || 1);
      const dirZ = dzToLand / (distFromLand || 1);
      const speed = 7.2;

      localPet.boatX += dirX * speed;
      localPet.boatZ += dirZ * speed;
      localPet.boatRotY = atan2(dirX, dirZ);

      localPlayer.x = localPet.boatX - dirX * 14;
      localPlayer.z = localPet.boatZ - dirZ * 14;
      localPlayer.y = -6;
      localPlayer.rotY = localPet.boatRotY;
      localPet.x = localPet.boatX;
      localPet.z = localPet.boatZ;
      localPet.rotY = localPet.boatRotY;
    } else {
      localPlayer.isRescued = false;
      localPlayer.isSwimming = false;
      localPlayer.y = 0;
      localPet.drivingBoat = false;
      swimTotalTime = 0;
      swimIdleTime = 0;
      document.getElementById("swim-alert").style.display = "none";
      document.getElementById("swim-alert").classList.remove("danger");
      appendChatLine("系統", `${localPlayer.name} 已被平安送回河岸島上！`, true);
    }
  }
}

// ==========================================
// 6. 輸入與相機
// ==========================================
function keyPressed() {
  if (!gameStarted) return;

  if (keyCode === ENTER) {
    if (!isChatOpen) toggleChat(true);
    else sendChatMessage();
    return false;
  }

  if (keyCode === ESCAPE && isChatOpen) {
    toggleChat(false);
    return false;
  }

  if (keyCode === 32 && !isChatOpen) {
    if (localPlayer.isGrounded && !localPlayer.isSwimming && !localPlayer.isRescued) {
      localPlayer.vy = -JUMP_FORCE;
      localPlayer.isGrounded = false;
    }
    return false;
  }
}

function mousePressed() {
  if (mouseButton === LEFT && !isChatOpen) {
    isDraggingCam = true;
    prevMouseX = mouseX;
    prevMouseY = mouseY;
  }
}

function mouseDragged() {
  if (isDraggingCam) {
    const dx = mouseX - prevMouseX;
    const dy = mouseY - prevMouseY;
    camYaw -= dx * 0.007;
    camPitch = constrain(camPitch + dy * 0.006, 0.18, 1.15);
    prevMouseX = mouseX;
    prevMouseY = mouseY;
  }
}

function mouseReleased() {
  isDraggingCam = false;
}

function mouseWheel(event) {
  if (!gameStarted) return;
  camDist = constrain(camDist + event.delta * 0.25, 220, 780);
  return false;
}

function updateCamera() {
  const targetX = localPlayer.x;
  const targetY = localPlayer.y - 28;
  const targetZ = localPlayer.z;

  const eyeX = targetX + sin(camYaw) * cos(camPitch) * camDist;
  const eyeY = targetY - sin(camPitch) * camDist;
  const eyeZ = targetZ + cos(camYaw) * cos(camPitch) * camDist;

  camera(eyeX, eyeY, eyeZ, targetX, targetY, targetZ, 0, 1, 0);
}

// ==========================================
// 7. 高密度波浪河面、地形網格與寫實建築細節
// ==========================================
function drawRiverMeshAndIslands() {
  // 高密度波浪河面網格（28x28 頂點位移模擬水流起伏與光影波紋）
  const cols = 28;
  const rows = 28;
  const span = 2600;
  const cellW = span / cols;
  const cellD = span / rows;
  const tSec = frameCount * 0.035;

  if (timeOfDay === "night") fill(16, 48, 86, 245);
  else if (timeOfDay === "dusk") fill(44, 112, 148, 245);
  else fill(34, 162, 218, 245);

  for (let r = 0; r < rows; r++) {
    beginShape(TRIANGLE_STRIP);
    for (let c = 0; c <= cols; c++) {
      const x1 = -span / 2 + c * cellW;
      const z1 = -span / 2 + r * cellD;
      const z2 = z1 + cellD;

      const y1 = 18 + sin(x1 * 0.012 + tSec) * 1.4 + cos(z1 * 0.014 - tSec * 0.8) * 1.1;
      const y2 = 18 + sin(x1 * 0.012 + tSec) * 1.4 + cos(z2 * 0.014 - tSec * 0.8) * 1.1;

      vertex(x1, y1, z1);
      vertex(x1, y2, z2);
    }
    endShape();
  }

  // 五座河岸島嶼：淺灘浪花帶 + 沙灘坡 + 雙層草坡 + 石砌護岸邊緣
  for (const island of ISLANDS) {
    const waveRing = sin(frameCount * 0.05 + island.x) * 4;

    // 岸邊浪花帶
    push();
    translate(island.x, 17.2, island.z);
    if (timeOfDay === "night") fill(78, 136, 184, 145);
    else if (timeOfDay === "dusk") fill(245, 195, 155, 145);
    else fill(225, 248, 255, 165);
    torus(island.beach + 14 + waveRing, 3.5, 6, 36);
    pop();

    // 細沙岸
    push();
    translate(island.x, 7.5, island.z);
    fill(238, 214, 158);
    cylinder(island.beach, 14, 36);
    pop();

    // 草坡外層
    push();
    translate(island.x, 1.5, island.z);
    if (island.theme === "pavilion") fill(98, 178, 94);
    else if (island.theme === "academy") fill(126, 166, 122);
    else if (island.theme === "wharf") fill(110, 172, 168);
    else if (island.theme === "market") fill(172, 178, 110);
    else fill(106, 182, 98);
    cylinder(island.grass, 10, 36);
    pop();

    // 草坡高地與石板步道
    push();
    translate(island.x, -0.8, island.z);
    fill(124, 198, 112);
    cylinder(island.grass * 0.72, 6, 32);
    pop();

    push();
    translate(island.x, -3.2, island.z + 18);
    fill(208, 202, 190);
    box(island.grass * 0.66, 2, island.grass * 0.48);
    pop();
  }

  // 金色弧形步橋（含橋面木紋、金色扶手柱、橋頭石燈籠）
  for (const bridge of ISLAND_BRIDGES) {
    const dx = bridge.bx - bridge.ax;
    const dz = bridge.bz - bridge.az;
    const length = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const cx = (bridge.ax + bridge.bx) / 2;
    const cz = (bridge.az + bridge.bz) / 2;
    const segments = 14;

    push();
    translate(cx, 0, cz);
    rotateY(angle);

    for (let i = 0; i < segments; i++) {
      const t = (i + 0.5) / segments - 0.5;
      const zPos = t * length;
      const archY = -cos(t * PI) * 8 + 3;
      const segLen = length / segments + 2.5;

      push();
      translate(0, archY, zPos);
      fill(i % 2 === 0 ? color(152, 102, 58) : color(134, 88, 48));
      box(bridge.width, 7, segLen);
      pop();

      for (const side of [-1, 1]) {
        const railX = side * (bridge.width / 2 - 3);
        push();
        translate(railX, archY - 10, zPos);
        fill(242, 194, 72);
        box(3.5, 16, 3.5);
        translate(0, -8, 0);
        box(4.5, 3, segLen + 2);
        pop();
      }
    }

    for (const endZ of [-length / 2 - 4, length / 2 + 4]) {
      for (const side of [-1, 1]) {
        drawStoneLantern(side * (bridge.width / 2 + 4), 0, endZ);
      }
    }
    pop();
  }
}

function drawStoneLantern(x, y, z) {
  push();
  translate(x, y, z);
  fill(142, 146, 150);
  push(); translate(0, -8, 0); box(10, 16, 10); pop();
  push();
  translate(0, -21, 0);
  if (timeOfDay !== "morning") emissiveMaterial(255, 215, 110);
  else fill(255, 238, 185);
  box(9, 10, 9);
  pop();
  fill(108, 112, 118);
  push(); translate(0, -30, 0); cone(11, 10, 4); pop();
  pop();
}

function drawSailboats(dt) {
  for (const b of sailboats) {
    b.angle += b.speed * dt;
    const bx = b.cx + cos(b.angle) * b.r;
    const bz = b.cz + sin(b.angle) * b.r;
    const bob = sin(frameCount * 0.08 + b.angle) * 1.6;

    push();
    translate(bx, 13 + bob, bz);
    rotateY(-b.angle + (b.speed > 0 ? 0 : PI));
    fill(134, 80, 42);
    box(16, 8, 38);
    fill(246, 242, 232);
    push(); translate(0, -5, 0); box(14, 3, 32); pop();
    fill(88, 52, 28);
    push(); translate(0, -24, 0); cylinder(1.5, 38, 8); pop();
    fill(b.sailColor);
    push(); translate(2, -24, 2); rotateY(0.25); box(1, 28, 20); pop();
    pop();
  }
}

function drawRocksAndBushes() {
  for (const r of rocks) {
    push();
    translate(r.x, 12, r.z);
    scale(r.s);
    fill(124, 132, 142);
    sphere(16, 8, 6);
    push(); translate(12, 4, 8); fill(104, 112, 122); sphere(11, 8, 6); pop();
    pop();
  }

  for (const b of bushes) {
    push();
    translate(b.x, -7, b.z);
    fill(66, 158, 76);
    sphere(12, 8, 6);
    push(); translate(9, 2, 4); sphere(9, 8, 6); pop();
    fill(b.flower);
    push(); translate(-4, -9, 5); sphere(3, 6, 6); pop();
    push(); translate(7, -6, 6); sphere(3, 6, 6); pop();
    pop();
  }
}

// 五座河岸地標建築：加入窗框、階梯、欄杆、屋簷挑樑與細節結構
function drawRealisticLandmarks() {
  // 1. 渡輪碼頭樞紐：紅磚鐘樓渡輪站 + 階梯 + 窗框 + 靠岸渡輪
  push();
  translate(0, -2, -108);

  // 入口石階
  fill(195, 190, 180);
  push(); translate(0, -2, 32); box(38, 4, 12); pop();
  push(); translate(0, -5, 29); box(34, 4, 8); pop();

  // 紅磚建築主體與白框窗戶
  fill(184, 86, 62);
  push(); translate(0, -22, 0); box(106, 38, 52); pop();
  fill(246, 242, 232);
  push(); translate(0, -41, 0); box(110, 5, 56); pop();
  push(); translate(0, -15, 27); box(32, 26, 4); pop();
  fill(46, 60, 80);
  push(); translate(0, -13, 28.5); box(20, 22, 2); pop();

  for (const wx of [-36, 36]) {
    push();
    translate(wx, -21, 27);
    fill(248, 246, 240);
    box(20, 18, 3);
    translate(0, 0, 1.5);
    if (timeOfDay !== "morning") emissiveMaterial(255, 222, 125);
    else fill(178, 222, 245);
    box(15, 13, 1.5);
    pop();
  }

  // 雙層斜瓦屋頂
  fill(56, 106, 136);
  push(); translate(0, -48, 0); box(114, 12, 60); pop();
  fill(72, 126, 156);
  push(); translate(0, -57, 0); box(92, 10, 44); pop();

  // 鐘樓高塔
  push();
  translate(65, 0, -4);
  fill(172, 78, 56);
  push(); translate(0, -43, 0); box(28, 82, 28); pop();
  fill(252, 248, 238);
  push(); translate(0, -66, 15); cylinder(8.5, 3, 18); pop();
  fill(242, 190, 64);
  push(); translate(0, -96, 0); rotateY(QUARTER_PI); cone(23, 26, 4); pop();
  pop();

  // 碼頭棧道與渡輪
  push();
  translate(-80, 8, 26);
  fill(140, 92, 52);
  box(48, 6, 26);
  translate(-18, 4, 28);
  fill(248, 246, 242);
  box(26, 10, 54);
  fill(37, 99, 235);
  push(); translate(0, -7, -2); box(22, 9, 36); pop();
  fill(239, 68, 68);
  push(); translate(0, -13, -4); box(16, 5, 22); pop();
  pop();
  pop();

  // 2. 河濱綠意公園：雙層六角飛簷涼亭 + 噴水池
  push();
  translate(-500, -2, 35);
  fill(154, 106, 64);
  push(); translate(0, -4, 0); cylinder(46, 8, 6); pop();
  for (let i = 0; i < 6; i++) {
    const a = (TWO_PI / 6) * i;
    push();
    translate(cos(a) * 35, -24, sin(a) * 35);
    fill(218, 80, 64);
    cylinder(3.2, 36, 8);
    pop();
  }
  fill(54, 144, 120);
  push(); translate(0, -46, 0); cone(56, 22, 6); pop();
  fill(245, 238, 224);
  push(); translate(0, -58, 0); cylinder(20, 12, 6); pop();
  fill(66, 162, 136);
  push(); translate(0, -72, 0); cone(30, 18, 6); pop();
  fill(245, 194, 66);
  push(); translate(0, -83, 0); sphere(4.5); pop();

  push();
  translate(0, -3, 74);
  fill(184, 190, 198);
  torus(22, 4, 8, 24);
  fill(68, 192, 236);
  cylinder(20, 3, 24);
  const jetH = 14 + sin(frameCount * 0.16) * 4;
  fill(215, 246, 255);
  push(); translate(0, -jetH / 2, 0); cylinder(3, jetH, 8); pop();
  pop();
  pop();

  // 3. 紅毛城山坡學堂：拱廊主樓 + 雉堞女牆 + 角樓
  push();
  translate(0, -2, -540);
  fill(146, 150, 156);
  push(); translate(0, -6, 0); box(124, 12, 62); pop();
  fill(176, 74, 54);
  push(); translate(0, -33, 0); box(114, 42, 48); pop();

  fill(246, 242, 232);
  for (let x = -44; x <= 44; x += 22) {
    push(); translate(x, -26, 26); box(6, 30, 6); pop();
    push(); translate(x + 11, -13, 26); box(16, 4, 6); pop();
  }
  for (let x = -48; x <= 48; x += 16) {
    push(); translate(x, -57, 23); fill(176, 74, 54); box(10, 7, 4); pop();
  }
  fill(50, 110, 92);
  push(); translate(0, -61, -2); box(106, 12, 42); pop();

  push();
  translate(67, -43, -4);
  fill(162, 66, 48);
  box(26, 74, 26);
  fill(245, 194, 66);
  push(); translate(0, -46, 0); rotateY(QUARTER_PI); cone(22, 22, 4); pop();
  pop();
  pop();

  // 4. 漁人觀景水岸：白紅燈塔 + 斜張橋塔 + 木棧平台
  push();
  translate(500, -2, -85);
  fill(186, 144, 94);
  push(); translate(0, -5, 0); box(106, 10, 78); pop();
  fill(210, 170, 116);
  push(); translate(-18, -12, -8); box(58, 6, 48); pop();

  push();
  translate(-22, -15, -10);
  fill(248, 246, 242);
  push(); translate(0, -14, 0); cylinder(15, 24, 18); pop();
  fill(216, 66, 56);
  push(); translate(0, -34, 0); cylinder(13, 18, 18); pop();
  fill(248, 246, 242);
  push(); translate(0, -52, 0); cylinder(11, 18, 18); pop();
  fill(45, 55, 72);
  push(); translate(0, -63, 0); cylinder(15, 3, 18); pop();
  push();
  translate(0, -72, 0);
  if (timeOfDay !== "morning") emissiveMaterial(255, 232, 125);
  else fill(255, 236, 155);
  cylinder(9, 14, 14);
  pop();
  fill(216, 66, 56);
  push(); translate(0, -84, 0); cone(13, 14, 14); pop();
  pop();

  push();
  translate(30, -5, 10);
  fill(248, 250, 252);
  push(); translate(-8, -42, 0); rotateZ(-0.18); box(5, 86, 6); pop();
  push(); translate(8, -42, 0); rotateZ(0.18); box(5, 86, 6); pop();
  stroke(248, 250, 252);
  strokeWeight(2);
  line(0, -78, 0, -34, -6, 18);
  line(0, -78, 0, -24, -6, -18);
  line(0, -78, 0, 32, -6, 16);
  noStroke();
  pop();
  pop();

  // 5. 老街美食市集：連棟店屋 + 招牌 + 遮陽棚 + 燈籠串
  push();
  translate(80, -2, 520);
  fill(216, 166, 116);
  push(); translate(-28, -22, 0); box(52, 40, 44); pop();
  fill(184, 92, 66);
  push(); translate(28, -24, 0); box(52, 44, 44); pop();

  fill(120, 66, 50);
  push(); translate(-28, -46, 0); box(56, 10, 48); pop();
  fill(62, 94, 116);
  push(); translate(28, -50, 0); box(56, 10, 48); pop();

  fill(245, 194, 66);
  push(); translate(-52, -28, 24); box(7, 24, 3); pop();
  fill(239, 68, 68);
  push(); translate(52, -30, 24); box(7, 24, 3); pop();

  for (const shopX of [-28, 28]) {
    push();
    translate(shopX, -14, 27);
    rotateX(0.32);
    fill(shopX < 0 ? color(239, 68, 68) : color(245, 158, 11));
    box(44, 3, 18);
    pop();
  }

  for (let lx = -45; lx <= 45; lx += 18) {
    push();
    translate(lx, -26 + abs(lx) * 0.05, 32);
    if (timeOfDay !== "morning") emissiveMaterial(255, 145, 45);
    else fill(239, 68, 68);
    sphere(4.5, 8, 8);
    pop();
  }
  pop();
}

function updateExplorationSystems(dt) {
  for (const npc of walkers) {
    const target = npc.path[npc.target];
    const dx = target[0] - npc.x;
    const dz = target[1] - npc.z;
    const d = Math.hypot(dx, dz);
    if (d < 5) npc.target = (npc.target + 1) % npc.path.length;
    else { npc.x += dx / d * npc.speed * dt; npc.z += dz / d * npc.speed * dt; }
  }

  const bikeTarget = cyclist.path[cyclist.target];
  const bdx = bikeTarget[0] - cyclist.x;
  const bdz = bikeTarget[1] - cyclist.z;
  const bd = Math.hypot(bdx, bdz);
  if (bd < 5) cyclist.target = (cyclist.target + 1) % cyclist.path.length;
  else { cyclist.x += bdx / bd * cyclist.speed * dt; cyclist.z += bdz / bd * cyclist.speed * dt; }

  if (!gameStarted || localPlayer.isSwimming || localPlayer.isDrowning) return;

  for (const stamp of stampPoints) {
    if (!stamp.collected && hypot2D(localPlayer.x - stamp.x, localPlayer.z - stamp.z) < 44) {
      stamp.collected = true;
      collectedStamps++;
      lastCollectNotice = `🎖️ 收集到「${stamp.name}」紀念章！`;
      appendChatLine("探索紀錄", lastCollectNotice, true);
    }
  }

  for (const coin of coinPoints) {
    if (!coin.collected && hypot2D(localPlayer.x - coin.x, localPlayer.z - coin.z) < 28) {
      coin.collected = true;
      collectedCoins++;
      lastCollectNotice = `🪙 找到河岸金幣！目前 ${collectedCoins}/${coinPoints.length}`;
    }
  }

  const progressEl = document.getElementById("explore-progress");
  if (progressEl) {
    progressEl.innerHTML = `<strong>集章進度：${collectedStamps} / ${stampPoints.length}</strong> 🪙 金幣：${collectedCoins}/${coinPoints.length}<br><span style="font-size:11px; color:#cbd5e1;">${lastCollectNotice}</span>`;
  }
}

function drawExplorationCollectibles() {
  for (const st of stampPoints) {
    if (st.collected) continue;
    push();
    translate(st.x, -20 + sin(frameCount * 0.06 + st.x) * 4, st.z);
    rotateY(frameCount * 0.025);
    rotateX(HALF_PI);
    if (timeOfDay === "night") emissiveMaterial(255, 210, 95); else fill(255, 195, 65);
    torus(24, 4.5, 12, 24);
    pop();
  }

  for (const c of coinPoints) {
    if (c.collected) continue;
    push();
    translate(c.x, -20 + sin(frameCount * 0.08 + c.z) * 5, c.z);
    rotateY(frameCount * 0.04);
    rotateX(HALF_PI);
    fill(255, 208, 55);
    cylinder(11, 4, 20);
    pop();
  }
}

function drawPatrolNPCs() {
  for (const npc of walkers) {
    push();
    translate(npc.x, -30, npc.z);
    fill(238, 198, 158); sphere(10);
    translate(0, 17, 0);
    const rgb = color(npc.color);
    fill(red(rgb), green(rgb), blue(rgb)); box(17, 24, 11);
    fill(55, 65, 82);
    push(); translate(-5, 19, 0); box(5, 15, 6); pop();
    push(); translate(5, 19, 0); box(5, 15, 6); pop();
    pop();
  }
}

function drawCyclist() {
  push();
  translate(cyclist.x, -16, cyclist.z);
  const target = cyclist.path[cyclist.target];
  rotateY(atan2(target[0] - cyclist.x, target[1] - cyclist.z));
  noFill(); stroke(45, 53, 65); strokeWeight(4);
  push(); translate(0, 0, -19); torus(12, 2.2, 8, 18); pop();
  push(); translate(0, 0, 19); torus(12, 2.2, 8, 18); pop();
  stroke(232, 128, 55); strokeWeight(4);
  line(0, 0, -19, 0, -13, 0); line(0, -13, 0, 0, 0, 19); line(0, 0, -19, 0, 0, 19);
  noStroke();
  push(); translate(0, -34, 0); fill(238, 198, 158); sphere(8); translate(0, 12, 0); fill(78, 168, 220); box(13, 18, 9); pop();
  pop();
}

function drawCampfireAndLamps() {
  push();
  translate(0, -4, 48);
  fill(115, 120, 130);
  for (let i = 0; i < 8; i++) {
    const a = (TWO_PI / 8) * i;
    push();
    translate(cos(a) * 20, 0, sin(a) * 20);
    sphere(5.5);
    pop();
  }
  if (timeOfDay !== "morning") {
    const flicker = 1 + sin(frameCount * 0.25) * 0.15;
    translate(0, -13 * flicker, 0);
    emissiveMaterial(255, 125, 25);
    cone(12, 26 * flicker, 8);
  }
  pop();

  lamps.forEach(l => {
    push();
    translate(l.x, -38, l.z);
    fill(52, 60, 72);
    cylinder(3.2, 74, 8);
    push(); translate(0, -35, 0); cylinder(8, 3, 8); pop();
    translate(0, -41, 0);
    if (timeOfDay === "night" || timeOfDay === "dusk") emissiveMaterial(255, 228, 125);
    else fill(250, 248, 225);
    sphere(8.5);
    pop();
  });
}

function drawTrees() {
  trees.forEach(t => {
    push();
    translate(t.x, -2, t.z);
    scale(t.scale);
    push(); translate(0, -28, 0); fill(120, 76, 42); cylinder(8.5, 56, 8); pop();

    if (t.type === "sakura") {
      fill(244, 143, 177);
      push(); translate(0, -64, 0); sphere(32, 10, 8); pop();
      fill(248, 187, 208);
      push(); translate(-14, -56, 10); sphere(22, 8, 6); pop();
      push(); translate(15, -58, -8); sphere(23, 8, 6); pop();
    } else if (t.type === "round") {
      fill(64, 160, 76);
      push(); translate(0, -66, 0); sphere(33, 10, 8); pop();
      fill(90, 184, 96);
      push(); translate(-13, -58, 11); sphere(21, 8, 6); pop();
      push(); translate(14, -60, -9); sphere(22, 8, 6); pop();
    } else {
      fill(52, 140, 66);
      push(); translate(0, -66, 0); cone(36, 52, 8); pop();
      fill(72, 166, 82);
      push(); translate(0, -92, 0); cone(26, 42, 8); pop();
    }
    pop();
  });
}

function drawCharacter(p) {
  push();
  translate(p.x, p.y, p.z);
  rotateY(p.rotY);

  if (p.isDrowning) {
    translate(0, sin(frameCount * 0.35) * 4, 0);
    rotateZ(sin(frameCount * 0.25) * 0.35);
  }

  const swing = sin(p.walkCycle || 0) * 0.45;

  fill(45, 55, 72);
  push(); translate(-6, -10, 0); rotateX(swing); box(7, 20, 7); pop();
  push(); translate(6, -10, 0); rotateX(-swing); box(7, 20, 7); pop();

  fill(p.shirtColor || "#dc2626");
  push(); translate(0, -30, 0); box(20, 22, 13); pop();
  fill(217, 119, 6);
  push(); translate(0, -30, -9); box(14, 16, 6); pop();

  fill(255, 218, 185);
  push(); translate(-14, -30, 0); rotateX(p.isDrowning ? -2.6 : -swing); box(6, 18, 6); pop();
  push(); translate(14, -30, 0); rotateX(p.isDrowning ? -2.6 : swing); box(6, 18, 6); pop();

  push();
  translate(0, -50, 0);
  fill(255, 222, 192);
  sphere(12);
  fill(56, 42, 34);
  push(); translate(0, -4, -1); sphere(12.2); pop();
  fill(25, 25, 30);
  push(); translate(-4, -1, 10.5); sphere(1.8); pop();
  push(); translate(4, -1, 10.5); sphere(1.8); pop();
  pop();

  pop();
}

function drawPetAndBoat(pet, petType) {
  if (pet.drivingBoat) {
    push();
    translate(pet.boatX, 11 + sin(frameCount * 0.15) * 1.5, pet.boatZ);
    rotateY(pet.boatRotY);
    fill(217, 119, 6);
    box(34, 10, 62);
    push(); translate(0, 0, 35); rotateY(QUARTER_PI); box(24, 10, 24); pop();
    push(); translate(18, -3, 0); rotateY(HALF_PI); fill(239, 68, 68); torus(7, 2.5); pop();
    pop();
  }

  push();
  const petY = pet.drivingBoat ? 2 : (hypot2D(pet.x, pet.z) > BEACH_RADIUS ? 12 : 0);
  translate(pet.x, petY + abs(sin(frameCount * 0.15)) * -2, pet.z);
  rotateY(pet.rotY);

  if (petType === "dog") {
    fill(198, 134, 66);
    translate(0, -8, 0); box(12, 10, 16);
    translate(0, -7, 7); sphere(7);
    fill(120, 72, 32);
    push(); translate(-6, 1, 0); box(3, 8, 4); pop();
    push(); translate(6, 1, 0); box(3, 8, 4); pop();
  } else if (petType === "cat") {
    fill(245, 240, 230);
    translate(0, -8, 0); box(11, 9, 15);
    translate(0, -7, 7); sphere(6.5);
    fill(245, 180, 185);
    push(); translate(-4, -6, 0); cone(2.5, 6, 4); pop();
    push(); translate(4, -6, 0); cone(2.5, 6, 4); pop();
  } else if (petType === "bird") {
    fill(250, 204, 21);
    translate(0, -11, 0); sphere(7.5);
    fill(249, 115, 22);
    push(); translate(0, 0, 8); rotateX(HALF_PI); cone(2.5, 6, 5); pop();
  } else {
    fill(156, 163, 175);
    translate(0, -6, 0); box(10, 8, 13);
    translate(0, -4, 6); sphere(5.5);
    fill(244, 164, 175);
    push(); translate(-5, -5, -1); sphere(3.5); pop();
    push(); translate(5, -5, -1); sphere(3.5); pop();
  }
  pop();
}

// ==========================================
// 8. 3D 座標投影至 2D 浮動標籤
// ==========================================
function updateFloatingLabels() {
  const container = document.getElementById("overlay-labels");
  if (!gameStarted) {
    container.innerHTML = "";
    return;
  }

  const allPlayers = [localPlayer, ...Object.values(remotePlayers)];
  const now = Date.now();
  let html = "";

  for (const p of allPlayers) {
    const pos = worldToScreen(p.x, p.y - 72, p.z);
    if (!pos) continue;

    const hasBubble = p.chatText && (p.chatExpiresAt || 0) > now;
    html += `
      <div class="player-tag" style="left:${pos.x}px; top:${pos.y}px;">
        ${hasBubble ? `<div class="chat-bubble">${escapeHtml(p.chatText)}</div>` : ""}
        <div class="name-badge">${escapeHtml(p.name || "旅人")}</div>
      </div>
    `;
  }
  container.innerHTML = html;
}

function worldToScreen(wx, wy, wz) {
  const targetX = localPlayer.x;
  const targetY = localPlayer.y - 28;
  const targetZ = localPlayer.z;

  const eyeX = targetX + sin(camYaw) * cos(camPitch) * camDist;
  const eyeY = targetY - sin(camPitch) * camDist;
  const eyeZ = targetZ + cos(camYaw) * cos(camPitch) * camDist;

  let fX = targetX - eyeX, fY = targetY - eyeY, fZ = targetZ - eyeZ;
  const fLen = Math.hypot(fX, fY, fZ) || 1;
  fX /= fLen; fY /= fLen; fZ /= fLen;

  let rX = -fZ, rZ = fX;
  const rLen = Math.hypot(rX, 0, rZ) || 1;
  rX /= rLen; rZ /= rLen;

  const uX = fY * rZ;
  const uY = fZ * rX - fX * rZ;
  const uZ = -fX * rX;

  const dX = wx - eyeX, dY = wy - eyeY, dZ = wz - eyeZ;
  const camX = dX * rX + dZ * rZ;
  const camY = dX * uX + dY * uY + dZ * uZ;
  const camZ = dX * fX + dY * fY + dZ * fZ;

  if (camZ <= 1) return null;

  const fov = PI / 3;
  const focal = (height / 2) / tan(fov / 2);
  const sx = width / 2 + (camX * focal) / camZ;
  const sy = height / 2 + (camY * focal) / camZ;
  return { x: sx, y: sy };
}

function hypot2D(x, z) {
  return Math.sqrt(x * x + z * z);
}

function getPetLabel(type) {
  return { dog: "小狗", cat: "小貓", bird: "小鳥", mouse: "小老鼠" }[type] || "寵物";
}