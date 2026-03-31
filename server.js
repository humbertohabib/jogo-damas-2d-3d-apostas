"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const HEARTBEAT_TTL_MS = 15000;
const TURN_MS = 40000;

const store = {
  sessions: new Map(),
  users: [],
  roomConfigs: [
    { id: "room-1", stake: 1, enabled: true },
    { id: "room-2", stake: 2, enabled: true },
    { id: "room-3", stake: 3, enabled: true },
    { id: "room-5", stake: 5, enabled: true },
    { id: "room-10", stake: 10, enabled: true },
    { id: "room-15", stake: 15, enabled: true },
    { id: "room-20", stake: 20, enabled: true },
    { id: "room-50", stake: 50, enabled: true },
    { id: "room-100", stake: 100, enabled: true }
  ],
  queue: [],
  customRooms: [],
  games: [],
  deposits: [],
  withdrawalRequests: [],
  transactions: [],
  adminConfig: { houseFeePercent: 20, affiliatePercent: 25 },
  cosmetics: {
    avatars: [
      { id: "avatar-classico", name: "Clássico", price: 0, emoji: "🙂" },
      { id: "avatar-rei", name: "Rei da Dama", price: 15, emoji: "👑" },
      { id: "avatar-foguete", name: "Foguete", price: 20, emoji: "🚀" },
      { id: "avatar-neon", name: "Neon", price: 25, emoji: "🎯" }
    ],
    pieceSkins: [
      { id: "skin-madeira", name: "Madeira Premium", price: 0, color: "#9a6b3f" },
      { id: "skin-ouro", name: "Ouro Real", price: 35, color: "#c89d14" },
      { id: "skin-neon", name: "Neon Cyber", price: 45, color: "#2bb8a5" },
      { id: "skin-rubi", name: "Rubi Imperial", price: 55, color: "#9d2340" }
    ],
    crownSkins: [
      { id: "crown-classica", name: "Coroa Clássica", price: 0, color: "#f5dc67" },
      { id: "crown-platina", name: "Coroa Platina", price: 30, color: "#d8e3f0" },
      { id: "crown-violeta", name: "Coroa Violeta", price: 40, color: "#9c5cff" },
      { id: "crown-solar", name: "Coroa Solar", price: 50, color: "#ff8f34" }
    ]
  }
};

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function now() {
  return Date.now();
}

function sanitizeUser(user) {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    walletBalance: user.walletBalance,
    avatarId: user.avatarId,
    pieceSkinId: user.pieceSkinId,
    crownSkinId: user.crownSkinId,
    ownedAvatarIds: [...user.ownedAvatarIds],
    ownedPieceSkinIds: [...user.ownedPieceSkinIds],
    ownedCrownSkinIds: [...user.ownedCrownSkinIds],
    referralCode: user.referralCode,
    referredBy: user.referredBy,
    affiliateEarnings: user.affiliateEarnings,
    pendingWithdrawal: user.pendingWithdrawal,
    createdAt: user.createdAt
  };
}

function seed() {
  store.users.push(
    {
      id: uid("usr"),
      role: "admin",
      name: "Administrador",
      email: "admin@damasbet.com",
      password: "123456",
      walletBalance: 0,
      avatarId: "avatar-classico",
      pieceSkinId: "skin-madeira",
      crownSkinId: "crown-classica",
      ownedAvatarIds: ["avatar-classico", "avatar-rei", "avatar-foguete", "avatar-neon"],
      ownedPieceSkinIds: ["skin-madeira", "skin-ouro", "skin-neon", "skin-rubi"],
      ownedCrownSkinIds: ["crown-classica", "crown-platina", "crown-violeta", "crown-solar"],
      referralCode: "ADMIN123",
      referredBy: null,
      affiliateEarnings: 0,
      pendingWithdrawal: 0,
      createdAt: now(),
      lastHeartbeatAt: now()
    },
    {
      id: uid("usr"),
      role: "player",
      name: "Jogador Demo",
      email: "demo@damasbet.com",
      password: "123456",
      walletBalance: 150,
      avatarId: "avatar-classico",
      pieceSkinId: "skin-madeira",
      crownSkinId: "crown-classica",
      ownedAvatarIds: ["avatar-classico"],
      ownedPieceSkinIds: ["skin-madeira"],
      ownedCrownSkinIds: ["crown-classica"],
      referralCode: "DEMO123",
      referredBy: null,
      affiliateEarnings: 0,
      pendingWithdrawal: 0,
      createdAt: now(),
      lastHeartbeatAt: now()
    }
  );
}

seed();

function createTransaction({ userId, type, amount, description }) {
  const transaction = { id: uid("txn"), userId, type, amount, description, createdAt: now() };
  store.transactions.push(transaction);
  return transaction;
}

function createSession(userId) {
  const token = uid("sess");
  store.sessions.set(token, { userId, expiresAt: now() + SESSION_TTL_MS });
  return token;
}

function getUserBySession(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) return null;
  const session = store.sessions.get(token);
  if (!session || session.expiresAt < now()) {
    store.sessions.delete(token);
    return null;
  }
  const user = store.users.find((item) => item.id === session.userId);
  if (!user) return null;
  session.expiresAt = now() + SESSION_TTL_MS;
  return user;
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS"
  });
  res.end(JSON.stringify(data));
}

function sendText(res, statusCode, data, contentType) {
  res.writeHead(statusCode, { "Content-Type": `${contentType}; charset=utf-8` });
  res.end(data);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error("Payload muito grande."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

function getPublicFile(filePath) {
  const target = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!target.startsWith(PUBLIC_DIR)) return null;
  return target;
}

function serveStatic(res, pathname) {
  const normalized = pathname === "/" ? "/index.html" : pathname;
  const target = getPublicFile(normalized);
  if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) return false;
  const ext = path.extname(target).toLowerCase();
  const contentType = ext === ".html" ? "text/html" : ext === ".css" ? "text/css" : ext === ".js" ? "application/javascript" : "application/octet-stream";
  sendText(res, 200, fs.readFileSync(target), contentType);
  return true;
}

function getBoardIndex(row, col) {
  return row * 8 + col;
}

function createInitialBoard() {
  const board = new Array(64).fill(null);
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if ((row + col) % 2 === 1) board[getBoardIndex(row, col)] = { color: "black", king: false };
    }
  }
  for (let row = 5; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if ((row + col) % 2 === 1) board[getBoardIndex(row, col)] = { color: "red", king: false };
    }
  }
  return board;
}

function inBounds(row, col) {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

function directionsForPiece(piece) {
  if (piece.king) return [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  return piece.color === "red" ? [[-1, 1], [-1, -1]] : [[1, 1], [1, -1]];
}

function getAllMoves(board, color, forcedPiece) {
  const captures = [];
  const normals = [];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const piece = board[getBoardIndex(row, col)];
      if (!piece || piece.color !== color) continue;
      if (forcedPiece && (forcedPiece.row !== row || forcedPiece.col !== col)) continue;
      for (const [dr, dc] of directionsForPiece(piece)) {
        const r1 = row + dr;
        const c1 = col + dc;
        const r2 = row + dr * 2;
        const c2 = col + dc * 2;
        if (inBounds(r2, c2)) {
          const adjacent = board[getBoardIndex(r1, c1)];
          const landing = board[getBoardIndex(r2, c2)];
          if (adjacent && adjacent.color !== piece.color && !landing) {
            captures.push({ from: { row, col }, to: { row: r2, col: c2 }, capture: { row: r1, col: c1 } });
          }
        }
        if (!forcedPiece && inBounds(r1, c1) && !board[getBoardIndex(r1, c1)]) {
          normals.push({ from: { row, col }, to: { row: r1, col: c1 }, capture: null });
        }
      }
    }
  }
  return captures.length ? captures : normals;
}

function applyMove(board, move) {
  const nextBoard = board.map((piece) => (piece ? { ...piece } : null));
  const fromIdx = getBoardIndex(move.from.row, move.from.col);
  const toIdx = getBoardIndex(move.to.row, move.to.col);
  const piece = nextBoard[fromIdx];
  nextBoard[fromIdx] = null;
  if (move.capture) nextBoard[getBoardIndex(move.capture.row, move.capture.col)] = null;
  if (piece && !piece.king) {
    if ((piece.color === "red" && move.to.row === 0) || (piece.color === "black" && move.to.row === 7)) piece.king = true;
  }
  nextBoard[toIdx] = piece;
  return nextBoard;
}

function getWinnerIfAny(game) {
  const redMoves = getAllMoves(game.board, "red", null);
  const blackMoves = getAllMoves(game.board, "black", null);
  const redPieces = game.board.filter((piece) => piece && piece.color === "red").length;
  const blackPieces = game.board.filter((piece) => piece && piece.color === "black").length;
  if (redPieces === 0 || redMoves.length === 0) return game.playersByColor.black.userId;
  if (blackPieces === 0 || blackMoves.length === 0) return game.playersByColor.red.userId;
  return null;
}

function gameForUser(game, userId) {
  const userColor = game.playersByColor.red.userId === userId ? "red" : game.playersByColor.black.userId === userId ? "black" : null;
  return {
    id: game.id,
    roomType: game.roomType,
    customCode: game.customCode || null,
    stake: game.stake,
    status: game.status,
    winnerUserId: game.winnerUserId || null,
    finishReason: game.finishReason || null,
    turnColor: game.turnColor,
    userColor,
    forcedPiece: game.forcedPiece,
    turnDeadlineAt: game.turnDeadlineAt,
    board: game.board,
    lastMove: game.lastMove || null,
    players: game.players.map((id) => sanitizeUser(store.users.find((item) => item.id === id))),
    playersByColor: {
      red: sanitizeUser(store.users.find((item) => item.id === game.playersByColor.red.userId)),
      black: sanitizeUser(store.users.find((item) => item.id === game.playersByColor.black.userId))
    }
  };
}

function finalizeGame(game, winnerUserId, reason) {
  if (game.status !== "active") return;
  game.status = "finished";
  game.finishedAt = now();
  game.winnerUserId = winnerUserId;
  game.finishReason = reason;
  const fee = Number(((game.stake * 2) * (store.adminConfig.houseFeePercent / 100)).toFixed(2));
  const prize = Number(((game.stake * 2) - fee).toFixed(2));
  const loserUserId = game.players.find((id) => id !== winnerUserId);
  const winner = store.users.find((item) => item.id === winnerUserId);
  const loser = store.users.find((item) => item.id === loserUserId);
  if (winner) {
    winner.walletBalance = Number((winner.walletBalance + prize).toFixed(2));
    createTransaction({ userId: winner.id, type: "prize", amount: prize, description: `Prêmio da partida ${game.id}` });
    createTransaction({ userId: winner.id, type: "game_result", amount: prize, description: `Vitória por ${reason}` });
  }
  if (loser) createTransaction({ userId: loser.id, type: "game_result", amount: -game.stake, description: `Derrota por ${reason}` });

  const houseCommission = Number((game.stake * 2 - prize).toFixed(2));
  for (const playerId of game.players) {
    const player = store.users.find((item) => item.id === playerId);
    if (!player || !player.referredBy) continue;
    const referrer = store.users.find((item) => item.referralCode === player.referredBy);
    if (!referrer) continue;
    const bonus = Number((houseCommission * (store.adminConfig.affiliatePercent / 100) / 2).toFixed(2));
    referrer.walletBalance = Number((referrer.walletBalance + bonus).toFixed(2));
    referrer.affiliateEarnings = Number((referrer.affiliateEarnings + bonus).toFixed(2));
    createTransaction({ userId: referrer.id, type: "affiliate_bonus", amount: bonus, description: `Comissão da partida ${game.id}` });
  }
}

function debitStake(user, stake, source) {
  if (user.walletBalance < stake) throw new Error("Saldo insuficiente.");
  user.walletBalance = Number((user.walletBalance - stake).toFixed(2));
  createTransaction({ userId: user.id, type: "stake_debit", amount: -stake, description: `Entrada em ${source}` });
}

function createGame({ userA, userB, stake, roomType, customCode }) {
  debitStake(userA, stake, `sala R$ ${stake.toFixed(2)}`);
  debitStake(userB, stake, `sala R$ ${stake.toFixed(2)}`);
  const userARed = Math.random() > 0.5;
  const game = {
    id: uid("game"),
    roomType,
    customCode: customCode || null,
    stake,
    board: createInitialBoard(),
    players: [userA.id, userB.id],
    playersByColor: userARed ? { red: { userId: userA.id }, black: { userId: userB.id } } : { red: { userId: userB.id }, black: { userId: userA.id } },
    turnColor: "red",
    turnDeadlineAt: now() + TURN_MS,
    forcedPiece: null,
    status: "active",
    winnerUserId: null,
    finishReason: null,
    lastMove: null,
    playerHeartbeats: { [userA.id]: now(), [userB.id]: now() }
  };
  store.games.push(game);
  return game;
}

function findRoomConfig(stake) {
  return store.roomConfigs.find((room) => room.stake === stake && room.enabled);
}

function cleanupQueues() {
  const validIds = new Set(store.users.map((user) => user.id));
  store.queue = store.queue.filter((entry) => validIds.has(entry.userId));
  store.customRooms = store.customRooms.filter((room) => room.status === "open" && validIds.has(room.ownerUserId));
}

function updateGameTimeouts() {
  for (const game of store.games) {
    if (game.status !== "active") continue;
    const currentUserId = game.playersByColor[game.turnColor].userId;
    const heartbeat = game.playerHeartbeats[currentUserId] || 0;
    if (heartbeat < now() - HEARTBEAT_TTL_MS) {
      finalizeGame(game, game.players.find((id) => id !== currentUserId), "queda de conexão");
      continue;
    }
    if (game.turnDeadlineAt < now()) {
      finalizeGame(game, game.players.find((id) => id !== currentUserId), "tempo esgotado");
      continue;
    }
    const winnerUserId = getWinnerIfAny(game);
    if (winnerUserId) finalizeGame(game, winnerUserId, "eliminação");
  }
}

setInterval(() => {
  cleanupQueues();
  updateGameTimeouts();
}, 1000);

function requireAuth(req, res) {
  const user = getUserBySession(req);
  if (!user) {
    sendJson(res, 401, { error: "Sessão inválida." });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    sendJson(res, 403, { error: "Acesso restrito ao administrador." });
    return null;
  }
  return user;
}

function validateEmail(email) {
  return /\S+@\S+\.\S+/.test(email);
}

async function handleApi(req, res, pathname) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {});
    return true;
  }

  if (pathname === "/api/bootstrap" && req.method === "GET") {
    sendJson(res, 200, {
      roomConfigs: store.roomConfigs,
      adminConfig: store.adminConfig,
      cosmetics: store.cosmetics,
      demoUsers: [
        { email: "admin@damasbet.com", password: "123456", perfil: "admin" },
        { email: "demo@damasbet.com", password: "123456", perfil: "jogador" }
      ]
    });
    return true;
  }

  if (pathname === "/api/auth/register" && req.method === "POST") {
    const body = await parseBody(req);
    if (!body.name || !body.email || !body.password) return sendJson(res, 400, { error: "Nome, e-mail e senha são obrigatórios." }), true;
    if (!validateEmail(body.email)) return sendJson(res, 400, { error: "Informe um e-mail válido." }), true;
    if (store.users.some((user) => user.email.toLowerCase() === String(body.email).toLowerCase())) {
      return sendJson(res, 400, { error: "Já existe um cadastro com este e-mail." }), true;
    }
    const user = {
      id: uid("usr"),
      role: "player",
      name: String(body.name).trim(),
      email: String(body.email).trim().toLowerCase(),
      password: String(body.password),
      walletBalance: 25,
      avatarId: "avatar-classico",
      pieceSkinId: "skin-madeira",
      crownSkinId: "crown-classica",
      ownedAvatarIds: ["avatar-classico"],
      ownedPieceSkinIds: ["skin-madeira"],
      ownedCrownSkinIds: ["crown-classica"],
      referralCode: crypto.randomBytes(3).toString("hex").toUpperCase(),
      referredBy: body.referralCode ? String(body.referralCode).trim().toUpperCase() : null,
      affiliateEarnings: 0,
      pendingWithdrawal: 0,
      createdAt: now(),
      lastHeartbeatAt: now()
    };
    store.users.push(user);
    createTransaction({ userId: user.id, type: "signup_bonus", amount: 25, description: "Bônus inicial de cadastro" });
    return sendJson(res, 201, { token: createSession(user.id), user: sanitizeUser(user) }), true;
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await parseBody(req);
    const user = store.users.find((item) => item.email.toLowerCase() === String(body.email || "").trim().toLowerCase() && item.password === body.password);
    if (!user) return sendJson(res, 401, { error: "Credenciais inválidas." }), true;
    return sendJson(res, 200, { token: createSession(user.id), user: sanitizeUser(user) }), true;
  }

  if (pathname === "/api/me" && req.method === "GET") {
    const user = requireAuth(req, res);
    if (!user) return true;
    return sendJson(res, 200, {
      user: sanitizeUser(user),
      roomConfigs: store.roomConfigs,
      adminConfig: store.adminConfig,
      cosmetics: store.cosmetics,
      transactions: store.transactions.filter((tx) => tx.userId === user.id).slice(-20).reverse(),
      withdrawals: store.withdrawalRequests.filter((item) => item.userId === user.id).slice(-10).reverse(),
      openCustomRooms: store.customRooms.filter((room) => room.status === "open"),
      currentGame: store.games.find((game) => game.status === "active" && game.players.includes(user.id)) || null
    }), true;
  }

  if (pathname === "/api/heartbeat" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    user.lastHeartbeatAt = now();
    const activeGame = store.games.find((game) => game.status === "active" && game.players.includes(user.id));
    if (activeGame) activeGame.playerHeartbeats[user.id] = now();
    return sendJson(res, 200, { ok: true }), true;
  }

  if (pathname === "/api/wallet/deposit" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    const amount = Number(body.amount);
    if (!amount || amount <= 0) return sendJson(res, 400, { error: "Valor inválido para depósito." }), true;
    user.walletBalance = Number((user.walletBalance + amount).toFixed(2));
    store.deposits.push({ id: uid("dep"), userId: user.id, amount, status: "credited", createdAt: now() });
    createTransaction({ userId: user.id, type: "deposit", amount, description: "Depósito manual em ambiente MVP" });
    return sendJson(res, 201, { ok: true, walletBalance: user.walletBalance }), true;
  }

  if (pathname === "/api/wallet/withdraw" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    const amount = Number(body.amount);
    const pixKey = String(body.pixKey || "").trim();
    if (!amount || amount <= 0 || !pixKey) return sendJson(res, 400, { error: "Informe valor e chave PIX." }), true;
    if (user.walletBalance < amount) return sendJson(res, 400, { error: "Saldo insuficiente para saque." }), true;
    user.walletBalance = Number((user.walletBalance - amount).toFixed(2));
    user.pendingWithdrawal = Number((user.pendingWithdrawal + amount).toFixed(2));
    const request = { id: uid("wd"), userId: user.id, amount, pixKey, status: "pending", createdAt: now(), approvedAt: null };
    store.withdrawalRequests.push(request);
    createTransaction({ userId: user.id, type: "withdraw_request", amount: -amount, description: "Solicitação de saque" });
    return sendJson(res, 201, { ok: true, request, walletBalance: user.walletBalance }), true;
  }

  if (pathname === "/api/profile/select-cosmetic" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    if (body.type === "avatar" && user.ownedAvatarIds.includes(body.id)) user.avatarId = body.id;
    if (body.type === "piece" && user.ownedPieceSkinIds.includes(body.id)) user.pieceSkinId = body.id;
    if (body.type === "crown" && user.ownedCrownSkinIds.includes(body.id)) user.crownSkinId = body.id;
    return sendJson(res, 200, { ok: true, user: sanitizeUser(user) }), true;
  }

  if (pathname === "/api/store/buy" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    let catalog = [];
    let ownedKey = "";
    if (body.type === "avatar") { catalog = store.cosmetics.avatars; ownedKey = "ownedAvatarIds"; }
    if (body.type === "piece") { catalog = store.cosmetics.pieceSkins; ownedKey = "ownedPieceSkinIds"; }
    if (body.type === "crown") { catalog = store.cosmetics.crownSkins; ownedKey = "ownedCrownSkinIds"; }
    const item = catalog.find((entry) => entry.id === body.id);
    if (!item) return sendJson(res, 404, { error: "Item não encontrado." }), true;
    if (user[ownedKey].includes(item.id)) return sendJson(res, 400, { error: "Item já adquirido." }), true;
    if (user.walletBalance < item.price) return sendJson(res, 400, { error: "Saldo insuficiente para comprar este item." }), true;
    user.walletBalance = Number((user.walletBalance - item.price).toFixed(2));
    user[ownedKey].push(item.id);
    createTransaction({ userId: user.id, type: "store_purchase", amount: -item.price, description: `Compra do item ${item.name}` });
    return sendJson(res, 200, { ok: true, user: sanitizeUser(user), item }), true;
  }

  if (pathname === "/api/matchmaking/join" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    const stake = Number(body.stake);
    if (!findRoomConfig(stake)) return sendJson(res, 404, { error: "Sala não disponível." }), true;
    if (store.games.some((game) => game.status === "active" && game.players.includes(user.id))) {
      return sendJson(res, 400, { error: "Você já está em uma partida ativa." }), true;
    }
    const existing = store.queue.find((entry) => entry.userId === user.id);
    if (existing) return sendJson(res, 200, { status: "waiting", queueEntry: existing }), true;
    const opponentIndex = store.queue.findIndex((entry) => entry.stake === stake && entry.userId !== user.id);
    if (opponentIndex >= 0) {
      const [opponentEntry] = store.queue.splice(opponentIndex, 1);
      const opponent = store.users.find((item) => item.id === opponentEntry.userId);
      if (!opponent) return sendJson(res, 404, { error: "Oponente não encontrado." }), true;
      try {
        const game = createGame({ userA: user, userB: opponent, stake, roomType: "queue" });
        return sendJson(res, 201, { status: "matched", game: gameForUser(game, user.id) }), true;
      } catch (error) {
        return sendJson(res, 400, { error: error.message }), true;
      }
    }
    const entry = { id: uid("queue"), userId: user.id, stake, createdAt: now() };
    store.queue.push(entry);
    return sendJson(res, 201, { status: "waiting", queueEntry: entry }), true;
  }

  if (pathname === "/api/matchmaking/status" && req.method === "GET") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const activeGame = store.games.find((game) => game.status === "active" && game.players.includes(user.id));
    if (activeGame) return sendJson(res, 200, { status: "matched", game: gameForUser(activeGame, user.id) }), true;
    const queueEntry = store.queue.find((entry) => entry.userId === user.id);
    return sendJson(res, 200, { status: queueEntry ? "waiting" : "idle", queueEntry: queueEntry || null }), true;
  }

  if (pathname === "/api/matchmaking/cancel" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    store.queue = store.queue.filter((entry) => entry.userId !== user.id);
    return sendJson(res, 200, { ok: true }), true;
  }

  if (pathname === "/api/custom-rooms" && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const body = await parseBody(req);
    const stake = Number(body.stake);
    if (!stake || stake <= 0) return sendJson(res, 400, { error: "Stake inválido." }), true;
    if (user.walletBalance < stake) return sendJson(res, 400, { error: "Saldo insuficiente para reservar esta sala." }), true;
    const customRoom = { id: uid("custom"), code: crypto.randomBytes(3).toString("hex").toUpperCase(), ownerUserId: user.id, stake, status: "open", createdAt: now() };
    store.customRooms.push(customRoom);
    return sendJson(res, 201, { customRoom }), true;
  }

  if (pathname === "/api/custom-rooms" && req.method === "GET") {
    const user = requireAuth(req, res);
    if (!user) return true;
    return sendJson(res, 200, { customRooms: store.customRooms.filter((room) => room.status === "open") }), true;
  }

  if (pathname.startsWith("/api/custom-rooms/join/") && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const code = pathname.split("/").pop().toUpperCase();
    const room = store.customRooms.find((item) => item.code === code && item.status === "open");
    if (!room) return sendJson(res, 404, { error: "Sala personalizada não encontrada." }), true;
    if (room.ownerUserId === user.id) return sendJson(res, 400, { error: "Você não pode entrar na própria sala como adversário." }), true;
    const owner = store.users.find((item) => item.id === room.ownerUserId);
    if (!owner) return sendJson(res, 404, { error: "Criador da sala não encontrado." }), true;
    try {
      const game = createGame({ userA: owner, userB: user, stake: room.stake, roomType: "custom", customCode: room.code });
      room.status = "matched";
      return sendJson(res, 201, { game: gameForUser(game, user.id) }), true;
    } catch (error) {
      return sendJson(res, 400, { error: error.message }), true;
    }
  }

  if (pathname.startsWith("/api/games/") && pathname.endsWith("/move") && req.method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const gameId = pathname.split("/")[3];
    const game = store.games.find((item) => item.id === gameId);
    if (!game || game.status !== "active") return sendJson(res, 404, { error: "Partida não encontrada." }), true;
    if (!game.players.includes(user.id)) return sendJson(res, 403, { error: "Você não faz parte desta partida." }), true;
    if (game.playersByColor[game.turnColor].userId !== user.id) return sendJson(res, 400, { error: "Não é sua vez." }), true;
    const body = await parseBody(req);
    const legalMoves = getAllMoves(game.board, game.turnColor, game.forcedPiece);
    const move = legalMoves.find((item) => item.from.row === body.from?.row && item.from.col === body.from?.col && item.to.row === body.to?.row && item.to.col === body.to?.col);
    if (!move) return sendJson(res, 400, { error: "Movimento inválido. Captura obrigatória quando disponível." }), true;
    game.board = applyMove(game.board, move);
    game.lastMove = move;
    game.playerHeartbeats[user.id] = now();
    if (move.capture) {
      const followUps = getAllMoves(game.board, game.turnColor, move.to).filter((item) => item.capture);
      if (followUps.length > 0) {
        game.forcedPiece = move.to;
        game.turnDeadlineAt = now() + TURN_MS;
        return sendJson(res, 200, { ok: true, game: gameForUser(game, user.id), message: "Captura em sequência obrigatória." }), true;
      }
    }
    game.forcedPiece = null;
    game.turnColor = game.turnColor === "red" ? "black" : "red";
    game.turnDeadlineAt = now() + TURN_MS;
    const winnerUserId = getWinnerIfAny(game);
    if (winnerUserId) finalizeGame(game, winnerUserId, "eliminação");
    return sendJson(res, 200, { ok: true, game: gameForUser(game, user.id) }), true;
  }

  if (pathname.startsWith("/api/games/") && req.method === "GET") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const gameId = pathname.split("/")[3];
    const game = store.games.find((item) => item.id === gameId);
    if (!game) return sendJson(res, 404, { error: "Partida não encontrada." }), true;
    if (!game.players.includes(user.id) && user.role !== "admin") return sendJson(res, 403, { error: "Sem permissão para visualizar esta partida." }), true;
    return sendJson(res, 200, { game: gameForUser(game, user.id) }), true;
  }

  if (pathname === "/api/admin/dashboard" && req.method === "GET") {
    const admin = requireAdmin(req, res);
    if (!admin) return true;
    const activeGames = store.games.filter((game) => game.status === "active").length;
    const finishedGames = store.games.filter((game) => game.status === "finished");
    const houseRevenue = Number(finishedGames.reduce((sum, game) => sum + ((game.stake * 2) * (store.adminConfig.houseFeePercent / 100)), 0).toFixed(2));
    const totalVolume = Number(store.deposits.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
    const activePlayers = store.users.filter((user) => user.lastHeartbeatAt > now() - 1000 * 60 * 10).length;
    return sendJson(res, 200, {
      metrics: {
        lucroCasa: houseRevenue,
        faturamento: totalVolume,
        partidasFinalizadas: finishedGames.length,
        partidasAtivas: activeGames,
        jogadoresAtivos: activePlayers,
        jogadoresCadastrados: store.users.filter((user) => user.role === "player").length,
        saquesPendentes: store.withdrawalRequests.filter((item) => item.status === "pending").length
      },
      roomConfigs: store.roomConfigs,
      adminConfig: store.adminConfig,
      withdrawals: store.withdrawalRequests.slice(-20).reverse(),
      users: store.users.map(sanitizeUser)
    }), true;
  }

  if (pathname === "/api/admin/withdrawals/approve" && req.method === "POST") {
    const admin = requireAdmin(req, res);
    if (!admin) return true;
    const body = await parseBody(req);
    const request = store.withdrawalRequests.find((item) => item.id === body.id && item.status === "pending");
    if (!request) return sendJson(res, 404, { error: "Solicitação não encontrada." }), true;
    request.status = "approved";
    request.approvedAt = now();
    const user = store.users.find((item) => item.id === request.userId);
    if (user) {
      user.pendingWithdrawal = Number((user.pendingWithdrawal - request.amount).toFixed(2));
      createTransaction({ userId: user.id, type: "withdraw_approved", amount: 0, description: "Saque aprovado pelo administrador" });
    }
    return sendJson(res, 200, { ok: true, request }), true;
  }

  if (pathname === "/api/admin/settings" && req.method === "POST") {
    const admin = requireAdmin(req, res);
    if (!admin) return true;
    const body = await parseBody(req);
    if (body.affiliatePercent !== undefined) store.adminConfig.affiliatePercent = Number(body.affiliatePercent);
    if (body.houseFeePercent !== undefined) store.adminConfig.houseFeePercent = Number(body.houseFeePercent);
    return sendJson(res, 200, { ok: true, adminConfig: store.adminConfig }), true;
  }

  if (pathname === "/api/admin/rooms" && req.method === "POST") {
    const admin = requireAdmin(req, res);
    if (!admin) return true;
    const body = await parseBody(req);
    const rooms = Array.isArray(body.rooms) ? body.rooms : [];
    store.roomConfigs = rooms
      .map((room, index) => ({ id: room.id || `room-${index + 1}`, stake: Number(room.stake), enabled: room.enabled !== false }))
      .filter((room) => room.stake > 0)
      .sort((a, b) => a.stake - b.stake);
    return sendJson(res, 200, { ok: true, roomConfigs: store.roomConfigs }), true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = parsedUrl.pathname;
    const handled = await handleApi(req, res, pathname);
    if (handled) return;
    if (serveStatic(res, pathname)) return;
    if (serveStatic(res, "/index.html")) return;
    sendJson(res, 404, { error: "Rota não encontrada." });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Erro interno." });
  }
});

server.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
