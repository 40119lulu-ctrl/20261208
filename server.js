// 載入 Express 網頁伺服器模組
const express = require('express');
// 載入 Node.js 原生 HTTP 模組，供 Express 與 Socket.IO 共用同一個埠號
const http = require('http');
// 載入 Socket.IO 伺服器類別
const { Server } = require('socket.io');
// 載入 Node.js 路徑處理模組，用來組合 public 資料夾路徑
const path = require('path');

// 從環境變數讀取 PORT，若未設定則預設使用 3000
const PORT = Number(process.env.PORT) || 3000;
// 從環境變數讀取老師重置密碼，若未設定則使用預設字串（正式環境請務必設定環境變數）
const TEACHER_KEY = process.env.TEACHER_KEY || 'teacher1234';
// 從環境變數讀取允許跨網域的來源（例如 GitHub Pages 網址），可用逗號分隔多個網址
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '';
// 題目總數固定為 6 題
const TOTAL_QUESTIONS = 6;
// 玩家座標與面向的合理安全範圍
const MIN_COORD = -3000;
const MAX_COORD = 3000;
const MIN_YAW = -Math.PI * 4;
const MAX_YAW = Math.PI * 4;

// 解析 ALLOW_ORIGIN 字串，轉成來源白名單陣列
const allowedOrigins = ALLOW_ORIGIN
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// 檢查來源網址是否允許連線的輔助函式
function isOriginAllowed(origin) {
  // 沒有 Origin 標頭（例如本機直接開啟或非瀏覽器工具）時允許
  if (!origin) return true;
  // 未設定 ALLOW_ORIGIN 時預設允許；若有設定則比對是否包含在白名單中
  if (allowedOrigins.length === 0) return true;
  return allowedOrigins.includes(origin);
}

// 建立 Express 應用程式實例
const app = express();
// 啟用 JSON 解析中介軟體
app.use(express.json());

// 設定 Express 的跨網域回應標頭中介軟體
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// 使用 Express 提供 public 資料夾底下的靜態網頁與前端檔案
app.use(express.static(path.join(__dirname, 'public')));

// 建立 HTTP 伺服器並掛載 Express app
const server = http.createServer(app);

// 建立 Socket.IO 伺服器並設定 CORS 白名單
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by CORS'));
      }
    },
    methods: ['GET', 'POST']
  }
});

// 目前這一局開始的伺服器時間戳記（毫秒）
let roundStartTime = Date.now();
// 目前六題全對的完成人數，用來計算完成順序（1, 2, 3...）
let finishedCount = 0;
// 只存在記憶體中的玩家狀態表：key 為 socket.id，value 為玩家資料物件
const players = new Map();

// 驗證與清理暱稱：轉字串、去控制字元與前後空白、最多 12 個字
function sanitizeNickname(rawName) {
  if (typeof rawName !== 'string') return '島嶼旅人';
  const cleaned = rawName.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  const chars = Array.from(cleaned);
  const sliced = chars.slice(0, 12).join('');
  return sliced || '島嶼旅人';
}

// 驗證角色編號：轉為安全整數並限制在 0 到 99 之間
function sanitizeCharacterId(rawId) {
  const num = Number(rawId);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(99, Math.floor(num)));
}

// 驗證數字範圍：若不是有限數字則回傳預設值，否則限制在 [min, max] 區間
function clampNumber(value, min, max, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

// 驗證答題進度資料：答對題數與第一次就答對題數皆限制在 0 到 6 之間，且首次答對不可大於總答對題數
function sanitizeProgress(payload) {
  const safeData = payload && typeof payload === 'object' ? payload : {};
  const correctCount = Math.floor(
    clampNumber(safeData.correctCount, 0, TOTAL_QUESTIONS, 0)
  );
  const firstTryCorrectCount = Math.floor(
    clampNumber(safeData.firstTryCorrectCount, 0, correctCount, 0)
  );
  return { correctCount, firstTryCorrectCount };
}

// 產生排序後的記憶體排行榜資料
function buildLeaderboard() {
  return Array.from(players.values())
    .map((p) => ({
      id: p.id,
      nickname: p.nickname,
      characterId: p.characterId,
      correctCount: p.correctCount,
      firstTryCorrectCount: p.firstTryCorrectCount,
      completed: p.completed,
      finishOrder: p.finishOrder,
      elapsedMs: p.elapsedMs
    }))
    .sort((a, b) => {
      // 六題全對者優先排在前面
      if (a.completed !== b.completed) return a.completed ? -1 : 1;
      // 若都已完成六題全對，先完成者（finishOrder 較小）排前面
      if (a.completed && b.completed) {
        if (a.finishOrder !== b.finishOrder) return a.finishOrder - b.finishOrder;
        return (a.elapsedMs ?? Infinity) - (b.elapsedMs ?? Infinity);
      }
      // 未全對者依答對題數由高到低排序
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      // 答對題數相同時，依第一次就答對題數由高到低排序
      return b.firstTryCorrectCount - a.firstTryCorrectCount;
    });
}

// 廣播最新排行榜事件 rank 給所有連線中的客戶端
function broadcastRank() {
  io.emit('rank', {
    roundStartTime,
    leaderboard: buildLeaderboard()
  });
}

// 監聽 Socket.IO 客戶端連線
io.on('connection', (socket) => {
  // 新連線建立時先推送目前排行榜，讓畫面立即同步
  socket.emit('rank', {
    roundStartTime,
    leaderboard: buildLeaderboard()
  });

  // 處理玩家加入事件：接收暱稱與角色編號
  socket.on('join', (data = {}) => {
    const nickname = sanitizeNickname(data.nickname);
    const characterId = sanitizeCharacterId(data.characterId);

    // 在記憶體中建立玩家狀態
    const player = {
      id: socket.id,
      nickname,
      characterId,
      x: 0,
      z: 40,
      yaw: 0,
      correctCount: 0,
      firstTryCorrectCount: 0,
      completed: false,
      finishOrder: null,
      elapsedMs: null
    };

    players.set(socket.id, player);

    // 回傳加入成功資訊給該玩家
    socket.emit('joined', {
      id: socket.id,
      nickname,
      characterId,
      roundStartTime
    });

    // 排行榜人數有變化，廣播 rank
    broadcastRank();
  });

  // 處理玩家移動事件：更新 x、z、面向（相容 yaw 或 rotY 欄位）
  socket.on('move', (data = {}) => {
    const player = players.get(socket.id);
    if (!player) return;

    const rawYaw = data.yaw !== undefined ? data.yaw : data.rotY;
    player.x = clampNumber(data.x, MIN_COORD, MAX_COORD, player.x);
    player.z = clampNumber(data.z, MIN_COORD, MAX_COORD, player.z);
    player.yaw = clampNumber(rawYaw, MIN_YAW, MAX_YAW, player.yaw);
  });

  // 處理玩家答題進度事件：答對題數、第一次就答對題數
  socket.on('progress', (data = {}) => {
    const player = players.get(socket.id);
    if (!player) return;

    const { correctCount, firstTryCorrectCount } = sanitizeProgress(data);
    player.correctCount = correctCount;
    player.firstTryCorrectCount = firstTryCorrectCount;

    // 首次達到六題全對時，以「伺服器時間」記錄完成順序與用時
    if (correctCount >= TOTAL_QUESTIONS && !player.completed) {
      const serverNow = Date.now();
      finishedCount += 1;
      player.completed = true;
      player.finishOrder = finishedCount;
      player.elapsedMs = Math.max(0, serverNow - roundStartTime);
    }

    // 進度更新後排行榜可能改變，廣播 rank
    broadcastRank();
  });

  // 處理老師重置事件：驗證 TEACHER_KEY 後清空開新一局
  socket.on('reset', (data = {}) => {
    const key = data && typeof data.teacherKey === 'string' ? data.teacherKey : '';
    if (key !== TEACHER_KEY) {
      socket.emit('resetResult', { ok: false, message: '密碼錯誤，無法重置開新局' });
      return;
    }

    // 重置本局起始時間與完成計數器（使用伺服器時間）
    roundStartTime = Date.now();
    finishedCount = 0;

    // 清空所有在線玩家的答題與完成紀錄，準備開始新一局
    for (const player of players.values()) {
      player.correctCount = 0;
      player.firstTryCorrectCount = 0;
      player.completed = false;
      player.finishOrder = null;
      player.elapsedMs = null;
    }

    // 通知所有玩家已開新一局，並廣播最新的排行榜
    io.emit('roundReset', { roundStartTime });
    broadcastRank();
    socket.emit('resetResult', { ok: true, message: '已成功清空並開啟新一局' });
  });

  // 處理聊天訊息事件（選用：供玩家在河岸小鎮互相聊天）
  socket.on('chat', (data = {}) => {
    const player = players.get(socket.id);
    if (!player || typeof data.text !== 'string') return;
    const text = Array.from(data.text.replace(/[\u0000-\u001F\u007F]/g, '').trim())
      .slice(0, 60)
      .join('');
    if (!text) return;
    io.emit('chat', {
      id: socket.id,
      nickname: player.nickname,
      text
    });
  });

  // 處理玩家斷線事件：從記憶體移除並廣播最新排行榜
  socket.on('disconnect', () => {
    if (players.delete(socket.id)) {
      broadcastRank();
    }
  });
});

// 每 0.1 秒（100 毫秒）將所有玩家的位置送給所有連線玩家
setInterval(() => {
  if (players.size === 0) return;

  const list = Array.from(players.values()).map((p) => ({
    id: p.id,
    nickname: p.nickname,
    characterId: p.characterId,
    x: p.x,
    z: p.z,
    yaw: p.yaw
  }));

  io.emit('players', list);
}, 100);

// 啟動伺服器並監聽指定埠號
server.listen(PORT, () => {
  console.log(`p5.js 河岸群島伺服器已啟動：http://localhost:${PORT}`);
});