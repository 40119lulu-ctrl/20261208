/**
 * public/sketch.js - 淡水河岸群島 p5.js (WEBGL) 多人連線版
 * 建築特色：河岸低多邊形地標（紅磚斜頂渡輪站、觀景涼亭、拱廊市集、河岸燈塔、觀景高台）與金色步橋
 * 連線功能：透過 Socket.IO 連接 server.js，傳送 join / move / progress / reset，接收 players / rank
 */

const SHIRT_COLORS = [
  "#ef4444", "#f97316", "#eab308", "#22c55e",
  "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"
];

const BEACH_RADIUS = 290;
const GRAVITY = 0.65;
const JUMP_FORCE = 11.5;
const TOTAL_QUESTIONS = 6;

// 五座河岸群島地標（參考淡水河岸群島與步橋相連布局）
const ISLANDS = [
  { id: "ferry",   x: 0,    z: 0,    grass: 220, beach: 270, name: "渡輪碼頭樞紐", theme: "ferry" },
  { id: "park",    x: -475, z: 80,   grass: 170, beach: 210, name: "河濱綠意公園", theme: "pavilion" },
  { id: "academy", x: 0,    z: -500, grass: 165, beach: 205, name: "紅毛城山坡學堂", theme: "academy" },
  { id: "wharf",   x: 475,  z: -80,  grass: 175, beach: 215, name: "漁人觀景水岸", theme: "wharf" },
  { id: "market",  x: 80,   z: 480,  grass: 185, beach: 225, name: "老街美食市集", theme: "market" }
];

// 金色步橋連接五座河岸島嶼
const ISLAND_BRIDGES = [
  { ax: 0, az: -205, bx: 0, bz: -335, width: 58 },
  { ax: 205, az: -35, bx: 305, bz: -63, width: 58 },
  { ax: 35, az: 205, bx: 52, bz: 295, width: 58 },
  { ax: -205, az: 35, bx: -305, bz: 52, width: 58 }
];

let gameStarted = false;
let timeOfDay = "morning";
let isChatOpen = false;

// 相機參數（左鍵拖曳旋轉，滾輪縮放）
let camYaw = 0.65;
let camPitch = 0.42;
let camDist = 420;
let isDraggingCam = false;
let prevMouseX = 0;
let prevMouseY = 0;

// 本地玩家與答題進度狀態
const localPlayer = {
  id: "local_temp",
  name: "淡水旅人",
  characterId: 0,
  shirtColor: SHIRT_COLORS[0],
  petType: "dog",
  x: 0,
  y: 0,
  z: 40,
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
  z: 40,
  rotY: 0,
  drivingBoat: false,
  boatX: 0,
  boatZ: 0,
  boatRotY: 0
};

let trees = [];
let lamps = [];

// 五座河岸地標集章點與金幣
const stampPoints = [
  { id: "01", name: "渡輪碼頭樞紐", x: 0, z: 0, collected: false },
  { id: "02", name: "河濱綠意公園", x: -475, z: 80, collected: false },
  { id: "03", name: "紅毛城山坡學堂", x: 0, z: -500, collected: false },
  { id: "04", name: "漁人觀景水岸", x: 475, z: -80, collected: false },
  { id: "05", name: "老街美食市集", x: 80, z: 480, collected: false }
];

const coinPoints = [
  [-95, 0], [95, 0], [0, -105], [0, 105],
  [-475, 80], [-520, 0], [0, -500], [0, -550],
  [475, -80], [530, -80], [80, 480], [130, 480]
].map(([x, z]) => ({ x, z, collected: false }));

const walkers = [
  { name: "河濱散步旅人", x: -475, z: 80, speed: 48, path: [[-540, 80], [-410, 80], [-410, 125], [-540, 125]], target: 1, color: "#68b684" },
  { name: "山坡導覽員", x: 0, z: -500, speed: 42, path: [[-55, -500], [55, -500], [55, -455], [-55, -455]], target: 1, color: "#d97706" },
  { name: "老街攤商", x: 80, z: 480, speed: 38, path: [[25, 480], [135, 480], [135, 520], [25, 520]], target: 1, color: "#dc2626" }
];

const cyclist = {
  x: 0, z: 35, target: 1, speed: 66,
  path: [[-90, 35], [90, 35], [90, -35], [-90, -35]]
};

let collectedStamps = 0;
let collectedCoins = 0;
let lastCollectNotice = "沿著金色步橋收集五座河岸地標紀念章！";

// Socket.IO 連線與多人狀態
let socket = null;
let remotePlayers = {};
let leaderboard = [];
let lastMoveEmitTime = 0;

// ==========================================
// 1. UI 互動與 Socket.IO 連線初始化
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

  // 答題進度測試按鈕（送 progress 事件到 server.js）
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

  // 老師送 reset 開新一局
  document.getElementById("btn-reset-round").addEventListener("click", () => {
    if (!socket) return;
    const keyInput = document.getElementById("teacher-key-input");
    socket.emit("reset", { teacherKey: keyInput.value });
  });
}

function connectSocketServer() {
  if (typeof io !== "function") {
    appendChatLine("系統", "找不到 socket.io 客戶端，請確認由 server.js 啟動網頁。", true);
    return;
  }

  // 若部署在 GitHub Pages 且後端在別的網址，可把 io() 改為 io("https://你的伺服器網址")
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

  // 每 0.1 秒接收伺服器廣播的所有玩家位置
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

  // 接收記憶體排行榜廣播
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
// 2. 聊天室與 Enter 鍵控制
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
// 3. p5.js 生命週期：setup & draw
// ==========================================
function setup() {
  const canvas = createCanvas(windowWidth, windowHeight, WEBGL);
  canvas.parent("canvas-container");
  noStroke();
  initUI();
  generateIslandProps();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

function generateIslandProps() {
  trees = [
    { x: -115, z: -95, scale: 1.05 }, { x: 105, z: -115, scale: 1.0 },
    { x: -125, z: 105, scale: 0.95 }, { x: 120, z: 115, scale: 1.1 },
    { x: -55, z: -560, scale: 1.0 }, { x: 65, z: -470, scale: 1.15 },
    { x: 420, z: -125, scale: 1.05 }, { x: 520, z: -35, scale: 0.95 },
    { x: 20, z: 425, scale: 1.0 }, { x: 145, z: 525, scale: 1.1 },
    { x: -520, z: 35, scale: 1.05 }, { x: -430, z: 125, scale: 0.95 }
  ];

  lamps = [
    { x: -75, z: -45 }, { x: 85, z: -30 }, { x: 0, z: 170 },
    { x: 0, z: -500 }, { x: 475, z: -80 },
    { x: 80, z: 480 }, { x: -475, z: 80 }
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
    localPet.z = sin(frameCount * 0.03) * 42;
    localPet.rotY = -frameCount * 0.03;
  }

  updateCamera();

  drawOceanAndIslands();
  drawCampfireAndLamps();
  drawTrees();
  drawRiverLandmarks();
  drawExplorationCollectibles();
  drawPatrolNPCs();
  drawCyclist();

  drawCharacter(localPlayer);
  drawPetAndBoat(localPet, localPlayer.petType);

  for (const id in remotePlayers) {
    const rp = remotePlayers[id];
    drawCharacter(rp);
  }

  updateFloatingLabels();
}

// ==========================================
// 4. 光影與物理移動
// ==========================================
function applyLightingAndSky() {
  if (timeOfDay === "morning") {
    background(135, 206, 245);
    ambientLight(165, 175, 190);
    directionalLight(255, 248, 230, -0.5, 0.8, -0.4);
  } else if (timeOfDay === "dusk") {
    background(245, 145, 95);
    ambientLight(155, 115, 125);
    directionalLight(255, 165, 90, -0.8, 0.45, -0.3);
  } else {
    background(16, 24, 48);
    ambientLight(55, 68, 105);
    directionalLight(110, 135, 200, 0.4, 0.85, 0.3);
    pointLight(255, 145, 50, 0, -25, 0);
  }
}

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

    const speed = inWater ? 2.6 : 4.4;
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
// 5. 輸入與相機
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
  camDist = constrain(camDist + event.delta * 0.25, 220, 750);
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
// 6. 河岸群島、金色步橋與地標建築繪製
// ==========================================
function drawOceanAndIslands() {
  // 淡水河面
  push();
  const waveY = 18 + sin(frameCount * 0.04) * 1.5;
  translate(0, waveY, 0);
  rotateX(HALF_PI);
  if (timeOfDay === "night") fill(20, 56, 96);
  else if (timeOfDay === "dusk") fill(52, 122, 158);
  else fill(42, 168, 222);
  plane(2600, 2600);
  pop();

  // 五座河岸島嶼底座（低多邊形河岸砂石與草坡）
  for (const island of ISLANDS) {
    push();
    translate(island.x, 6, island.z);
    fill(236, 208, 146);
    cylinder(island.beach, 12, 24);
    pop();

    push();
    translate(island.x, 1, island.z);
    if (island.theme === "pavilion") fill(108, 186, 102);
    else if (island.theme === "academy") fill(148, 168, 142);
    else if (island.theme === "wharf") fill(132, 178, 188);
    else if (island.theme === "market") fill(214, 182, 124);
    else fill(116, 188, 108);
    cylinder(island.grass, 10, 24);
    pop();
  }

  // 金色步橋（暖金欄杆 + 河岸木棧板）
  for (const bridge of ISLAND_BRIDGES) {
    const dx = bridge.bx - bridge.ax;
    const dz = bridge.bz - bridge.az;
    const length = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const cx = (bridge.ax + bridge.bx) / 2;
    const cz = (bridge.az + bridge.bz) / 2;

    push();
    translate(cx, 2, cz);
    rotateY(angle);
    fill(140, 96, 56);
    box(bridge.width, 8, length + 24);

    fill(235, 186, 78);
    for (const side of [-1, 1]) {
      push();
      translate(side * (bridge.width / 2 - 3), -10, 0);
      box(4, 16, length + 20);
      pop();
    }
    pop();
  }
}

// 五座河岸地標建築（紅磚斜頂渡輪站、河濱涼亭、山坡學堂、漁人燈塔、老街拱廊市集）
function drawRiverLandmarks() {
  // 1. 渡輪碼頭樞紐（中央主島北側）：紅磚站體 + 雙坡屋頂 + 碼頭鐘塔
  push();
  translate(0, -18, -95);
  fill(188, 92, 68);
  box(76, 36, 44);
  fill(244, 238, 224);
  push(); translate(0, 8, 23); box(24, 20, 4); pop();
  fill(62, 118, 148);
  push(); translate(0, -28, 0); box(84, 14, 52); pop();
  // 碼頭地標立柱與旗幟
  fill(245, 194, 66);
  push(); translate(46, -12, 10); cylinder(4, 52, 10); pop();
  push(); translate(56, -28, 10); fill(220, 76, 62); box(20, 12, 2); pop();
  pop();

  // 2. 河濱綠意公園（西側）：六角低多邊形觀景涼亭
  push();
  translate(-475, -18, 35);
  fill(152, 104, 64);
  cylinder(34, 38, 6, 6);
  for (let i = 0; i < 6; i++) {
    const a = (TWO_PI / 6) * i;
    push();
    translate(cos(a) * 26, -16, sin(a) * 26);
    fill(242, 236, 222);
    cylinder(3, 32, 8);
    pop();
  }
  fill(66, 152, 128);
  push(); translate(0, -40, 0); cone(44, 26, 6); pop();
  pop();

  // 3. 紅毛城山坡學堂（北側）：紅磚迴廊建築 + 瞭望塔樓
  push();
  translate(0, -22, -525);
  fill(176, 84, 62);
  box(92, 42, 42);
  fill(245, 240, 228);
  for (let x = -34; x <= 34; x += 17) {
    push(); translate(x, 6, 22); box(4, 28, 4); pop();
  }
  fill(56, 112, 96);
  push(); translate(0, -28, 0); box(98, 14, 48); pop();
  // 側邊瞭望方塔
  push(); translate(56, -14, -6); fill(165, 76, 56); box(24, 64, 24); translate(0, -40, 0); fill(245, 194, 66); cone(20, 18, 4); pop();
  pop();

  // 4. 漁人觀景水岸（東側）：白紅河岸燈塔 + 觀景木台
  push();
  translate(475, -16, -80);
  fill(225, 195, 145);
  box(58, 12, 48);
  push(); translate(10, -34, -6); fill(246, 244, 238); cylinder(11, 18, 12); pop();
  push(); translate(10, -56, -6); fill(216, 74, 64); cylinder(9, 11, 12); pop();
  push(); translate(10, -70, -6);
  if (timeOfDay !== "morning") emissiveMaterial(255, 226, 120); else fill(255, 220, 110);
  cylinder(10, 10, 14, 12);
  pop();
  pop();

  // 5. 老街美食市集（南側）：騎樓排屋 + 暖橘遮陽棚
  push();
  translate(80, -18, 505);
  fill(238, 212, 168);
  box(88, 34, 38);
  fill(224, 112, 56);
  push(); translate(0, -24, 0); box(94, 14, 44); pop();
  for (const offsetX of [-24, 24]) {
    push();
    translate(offsetX, 4, 24);
    fill(245, 194, 66);
    box(32, 6, 18);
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
    if (!stamp.collected && hypot2D(localPlayer.x - stamp.x, localPlayer.z - stamp.z) < 42) {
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
    translate(st.x, -18 + sin(frameCount * 0.06 + st.x) * 4, st.z);
    rotateX(HALF_PI);
    if (timeOfDay === "night") emissiveMaterial(255, 205, 95); else fill(255, 190, 70);
    torus(24, 5, 12, 24);
    pop();
  }

  for (const c of coinPoints) {
    if (c.collected) continue;
    push();
    translate(c.x, -20 + sin(frameCount * 0.08 + c.z) * 5, c.z);
    rotateY(frameCount * 0.035);
    rotateX(HALF_PI);
    fill(255, 205, 55);
    cylinder(12, 4, 20);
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
  translate(0, -3, 0);
  fill(110, 115, 125);
  for (let i = 0; i < 8; i++) {
    const a = (TWO_PI / 8) * i;
    push();
    translate(cos(a) * 22, 0, sin(a) * 22);
    sphere(6);
    pop();
  }
  if (timeOfDay !== "morning") {
    const flicker = 1 + sin(frameCount * 0.25) * 0.15;
    translate(0, -14 * flicker, 0);
    emissiveMaterial(255, 120, 20);
    cone(13, 28 * flicker, 8);
  }
  pop();

  lamps.forEach(l => {
    push();
    translate(l.x, -38, l.z);
    fill(65, 72, 85);
    cylinder(3.5, 76, 8);
    translate(0, -40, 0);
    if (timeOfDay === "night" || timeOfDay === "dusk") emissiveMaterial(255, 230, 130);
    else fill(245, 245, 220);
    sphere(9);
    pop();
  });
}

function drawTrees() {
  trees.forEach(t => {
    push();
    translate(t.x, 0, t.z);
    scale(t.scale);
    push(); translate(0, -28, 0); fill(125, 82, 48); cylinder(9, 56, 8); pop();
    fill(62, 152, 74);
    push(); translate(0, -68, 0); cone(36, 52, 7); pop();
    fill(78, 172, 86);
    push(); translate(0, -92, 0); cone(26, 42, 7); pop();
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

  fill(p.shirtColor || "#ef4444");
  push(); translate(0, -30, 0); box(20, 22, 13); pop();

  fill(255, 218, 185);
  push(); translate(-14, -30, 0); rotateX(p.isDrowning ? -2.6 : -swing); box(6, 18, 6); pop();
  push(); translate(14, -30, 0); rotateX(p.isDrowning ? -2.6 : swing); box(6, 18, 6); pop();

  push();
  translate(0, -50, 0);
  fill(255, 222, 192);
  sphere(12);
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
  } else if (petType === "cat") {
    fill(245, 240, 230);
    translate(0, -8, 0); box(11, 9, 15);
    translate(0, -7, 7); sphere(6.5);
  } else if (petType === "bird") {
    fill(250, 204, 21);
    translate(0, -11, 0); sphere(7.5);
  } else {
    fill(156, 163, 175);
    translate(0, -6, 0); box(10, 8, 13);
  }
  pop();
}

// ==========================================
// 7. 3D 座標投影至 2D 浮動標籤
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