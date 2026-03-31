const state = {
  token: localStorage.getItem("damasbet_token") || "",
  user: null,
  adminConfig: null,
  roomConfigs: [],
  cosmetics: null,
  transactions: [],
  withdrawals: [],
  openCustomRooms: [],
  queueStatus: null,
  currentGame: null,
  selectedSquare: null,
  renderMode: "2d",
  bootstrap: null
};

const app = document.getElementById("app");

function money(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("pt-BR");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Erro na requisição.");
  return data;
}

function setToken(token) {
  state.token = token || "";
  if (token) localStorage.setItem("damasbet_token", token);
  else localStorage.removeItem("damasbet_token");
}

function clearSession() {
  setToken("");
  state.user = null;
  state.currentGame = null;
  render();
}

async function loadBootstrap() {
  state.bootstrap = await api("/api/bootstrap");
}

async function loadMe() {
  if (!state.token) return;
  const data = await api("/api/me");
  state.user = data.user;
  state.roomConfigs = data.roomConfigs;
  state.adminConfig = data.adminConfig;
  state.cosmetics = data.cosmetics;
  state.transactions = data.transactions;
  state.withdrawals = data.withdrawals;
  state.openCustomRooms = data.openCustomRooms;
  state.currentGame = data.currentGame || null;
}

async function refreshSession() {
  await loadMe();
  if (state.currentGame?.id) {
    const data = await api(`/api/games/${state.currentGame.id}`);
    state.currentGame = data.game;
  }
  render();
}

async function auth(type, formData) {
  const payload = Object.fromEntries(formData.entries());
  const data = await api(`/api/auth/${type}`, { method: "POST", body: JSON.stringify(payload) });
  setToken(data.token);
  await loadMe();
  render();
}

function computeMoves(board, color, forcedPiece) {
  const captures = [];
  const normals = [];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const piece = board[row * 8 + col];
      if (!piece || piece.color !== color) continue;
      if (forcedPiece && (forcedPiece.row !== row || forcedPiece.col !== col)) continue;
      const dirs = piece.king ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : piece.color === "red" ? [[-1, 1], [-1, -1]] : [[1, 1], [1, -1]];
      for (const [dr, dc] of dirs) {
        const r1 = row + dr;
        const c1 = col + dc;
        const r2 = row + dr * 2;
        const c2 = col + dc * 2;
        if (r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8) {
          const mid = board[r1 * 8 + c1];
          const landing = board[r2 * 8 + c2];
          if (mid && mid.color !== piece.color && !landing) {
            captures.push({ from: { row, col }, to: { row: r2, col: c2 }, capture: { row: r1, col: c1 } });
          }
        }
        if (!forcedPiece && r1 >= 0 && r1 < 8 && c1 >= 0 && c1 < 8 && !board[r1 * 8 + c1]) {
          normals.push({ from: { row, col }, to: { row: r1, col: c1 }, capture: null });
        }
      }
    }
  }
  return captures.length ? captures : normals;
}

function getLegalMovesForSelected() {
  const game = state.currentGame;
  if (!game || !state.selectedSquare) return [];
  const board = game.board;
  const piece = board[state.selectedSquare.row * 8 + state.selectedSquare.col];
  if (!piece || piece.color !== game.userColor) return [];
  const allMoves = computeMoves(board, game.userColor, game.forcedPiece);
  return allMoves.filter((move) => move.from.row === state.selectedSquare.row && move.from.col === state.selectedSquare.col);
}

async function movePiece(from, to) {
  if (!state.currentGame) return;
  await api(`/api/games/${state.currentGame.id}/move`, { method: "POST", body: JSON.stringify({ from, to }) });
  state.selectedSquare = null;
  await refreshSession();
}

function onSquareClick(row, col) {
  const game = state.currentGame;
  if (!game || game.status !== "active") return;
  if (game.userColor !== game.turnColor) return;
  const legalMoves = getLegalMovesForSelected();
  const target = legalMoves.find((move) => move.to.row === row && move.to.col === col);
  if (target) return movePiece(target.from, target.to);
  const piece = game.board[row * 8 + col];
  if (piece && piece.color === game.userColor) {
    state.selectedSquare = { row, col };
    render();
  }
}

function renderAuthPanel(view) {
  const panel = document.getElementById("auth-panel");
  if (!panel) return;
  panel.innerHTML = view === "register"
    ? `<h2>Criar conta</h2>
       <form id="register-form" class="list">
         <input class="input" name="name" placeholder="Seu nome" required />
         <input class="input" name="email" type="email" placeholder="E-mail" required />
         <input class="input" name="password" type="password" placeholder="Senha" required />
         <input class="input" name="referralCode" placeholder="Código de afiliado (opcional)" />
         <button class="btn primary" type="submit">Cadastrar</button>
       </form>`
    : `<h2>Entrar</h2>
       <form id="login-form" class="list">
         <input class="input" name="email" type="email" placeholder="E-mail" required />
         <input class="input" name="password" type="password" placeholder="Senha" required />
         <button class="btn primary" type="submit">Acessar</button>
       </form>`;
  panel.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await auth(view === "register" ? "register" : "login", new FormData(event.currentTarget));
    } catch (error) {
      alert(error.message);
    }
  });
}

function renderLanding() {
  const demoUsers = state.bootstrap?.demoUsers || [];
  app.innerHTML = `
    <div class="page">
      <div class="topbar">
        <div class="actions"><strong>DamasBet 2D & 3D</strong><span class="status">MVP em memória pronto para Render</span></div>
        <div class="actions"><button class="btn secondary" data-view="login">Entrar</button><button class="btn primary" data-view="register">Criar conta</button></div>
      </div>
      <section class="hero">
        <div>
          <h1>Damas com apostas, carteira, afiliados e tabuleiro 2D/3D.</h1>
          <p class="muted">Plataforma MVP em português com landing page, login, cadastro, área do jogador, matchmaking por salas, sala personalizada, captura obrigatória, cronômetro de 40 segundos, loja de cosméticos, carteira e painel administrativo.</p>
          <div class="actions"><button class="btn primary" data-view="register">Começar agora</button><button class="btn secondary" data-view="login">Usar conta demo</button></div>
          <div class="badge-row">
            <div class="card"><strong>2D e 3D</strong><div class="muted">Alternância em tempo real no tabuleiro.</div></div>
            <div class="card"><strong>Apostas</strong><div class="muted">Salas prontas e personalizadas com taxa da casa.</div></div>
            <div class="card"><strong>Afiliados</strong><div class="muted">Link próprio e comissão configurável pelo admin.</div></div>
          </div>
        </div>
        <div class="hero-visual">
          <div class="board-preview">
            <div class="preview-piece red" style="top:22%;left:22%;"></div>
            <div class="preview-piece black" style="top:48%;left:44%;"></div>
            <div class="preview-piece red" style="top:36%;left:66%;"></div>
          </div>
        </div>
      </section>
      <section class="grid" style="margin-top:24px;">
        <div class="panel half" id="auth-panel"></div>
        <div class="panel half">
          <h2>Acesso rápido</h2>
          <div class="list">
            ${demoUsers.map((user) => `<div class="card"><strong>${user.perfil}</strong><div class="muted mono">${user.email}</div><div class="muted mono">${user.password}</div></div>`).join("")}
          </div>
        </div>
      </section>
    </div>`;
  renderAuthPanel("login");
  app.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => renderAuthPanel(button.dataset.view)));
}

function renderStoreCards(type, items, ownedIds, selectedId) {
  return items.map((item) => `
    <div class="shop-card">
      <strong>${item.name}</strong>
      <div class="muted">${item.emoji || item.color || ""}</div>
      <p class="muted">${item.price === 0 ? "Item liberado" : `Preço: ${money(item.price)}`}</p>
      ${ownedIds.includes(item.id)
        ? `<button class="btn ${selectedId === item.id ? "warn" : "secondary"}" data-select-type="${type}" data-id="${item.id}">${selectedId === item.id ? "Equipado" : "Equipar"}</button>`
        : `<button class="btn primary" data-buy-type="${type}" data-id="${item.id}">Comprar</button>`}
    </div>`).join("");
}

function renderGame() {
  const game = state.currentGame;
  if (!game) return `<div class="card"><p class="muted">Nenhuma partida ativa.</p></div>`;
  const legalMoves = getLegalMovesForSelected();
  const deadline = Math.max(0, Math.ceil((game.turnDeadlineAt - Date.now()) / 1000));
  const board = game.board.map((piece, index) => {
    const row = Math.floor(index / 8);
    const col = index % 8;
    const dark = (row + col) % 2 === 1;
    const selected = state.selectedSquare && state.selectedSquare.row === row && state.selectedSquare.col === col;
    const highlight = legalMoves.some((move) => move.to.row === row && move.to.col === col);
    const last = game.lastMove && ((game.lastMove.from.row === row && game.lastMove.from.col === col) || (game.lastMove.to.row === row && game.lastMove.to.col === col));
    return `<button class="square ${dark ? "dark" : "light"} ${selected ? "selected" : ""} ${highlight ? "highlight" : ""} ${last ? "last" : ""}" data-row="${row}" data-col="${col}">${piece ? `<div class="piece ${piece.color} ${piece.king ? "king" : ""}"></div>` : ""}</button>`;
  }).join("");
  const board3d = game.board.map((piece, index) => {
    const row = Math.floor(index / 8);
    const col = index % 8;
    const dark = (row + col) % 2 === 1;
    return `<button class="tile-3d ${dark ? "dark" : "light"}" data-row="${row}" data-col="${col}">${piece ? `<div class="disc-3d ${piece.color} ${piece.king ? "king" : ""}"></div>` : ""}</button>`;
  }).join("");
  return `
    <div class="topbar">
      <div class="actions">
        <span class="status ${game.userColor === game.turnColor ? "" : "warn"}">${game.userColor === game.turnColor ? "Sua vez" : "Vez do adversário"}</span>
        <span class="status">${deadline}s para jogar</span>
        <span class="status">Prêmio estimado: ${money(game.stake * 2 * (1 - state.adminConfig.houseFeePercent / 100))}</span>
      </div>
      <div class="actions">
        <button class="btn ${state.renderMode === "2d" ? "primary" : "secondary"}" data-render-mode="2d">Modo 2D</button>
        <button class="btn ${state.renderMode === "3d" ? "primary" : "secondary"}" data-render-mode="3d">Modo 3D</button>
      </div>
    </div>
    <div class="board-shell">
      <div>${state.renderMode === "2d" ? `<div class="board-2d">${board}</div>` : `<div class="board-3d-wrapper"><div class="board-3d">${board3d}</div></div>`}</div>
      <div class="list">
        <div class="card"><strong>Jogadores</strong><div class="muted">Vermelho: ${game.playersByColor.red.name}</div><div class="muted">Preto: ${game.playersByColor.black.name}</div><div class="muted">Cor do jogador: ${game.userColor === "red" ? "Vermelho" : "Preto"}</div></div>
        <div class="card"><strong>Regras</strong><div class="muted">Captura obrigatória ativa</div><div class="muted">40 segundos por jogada</div><div class="muted">Queda de rede gera derrota</div></div>
      </div>
    </div>`;
}

function cardMetrics(items) {
  return `<div class="cards">${items.map((item) => `<div class="dash-card"><span class="muted">${item.label}</span><strong>${item.value}</strong></div>`).join("")}</div>`;
}

function renderAdminArea(adminData) {
  if (!adminData) return `<div class="muted">Carregando dados do admin...</div>`;
  return `
    ${cardMetrics([
      { label: "Lucro da casa", value: money(adminData.metrics.lucroCasa) },
      { label: "Faturamento", value: money(adminData.metrics.faturamento) },
      { label: "Jogadores ativos", value: adminData.metrics.jogadoresAtivos },
      { label: "Cadastrados", value: adminData.metrics.jogadoresCadastrados }
    ])}
    <div class="grid" style="margin-top:24px;">
      <div class="panel half">
        <h3>Configurações</h3>
        <form id="admin-settings-form" class="list">
          <input class="input" type="number" name="affiliatePercent" value="${state.adminConfig.affiliatePercent}" min="0" max="100" step="1" />
          <input class="input" type="number" name="houseFeePercent" value="${state.adminConfig.houseFeePercent}" min="0" max="100" step="1" />
          <button class="btn primary" type="submit">Salvar regras</button>
        </form>
      </div>
      <div class="panel half">
        <h3>Salas disponíveis</h3>
        <form id="admin-rooms-form" class="list">
          <textarea class="input" name="roomsJson" rows="8">${JSON.stringify(state.roomConfigs, null, 2)}</textarea>
          <button class="btn primary" type="submit">Atualizar salas</button>
        </form>
      </div>
      <div class="panel half">
        <h3>Saques pendentes</h3>
        <div class="list">${adminData.withdrawals.map((item) => `<div class="withdraw-card"><strong>${money(item.amount)}</strong><div class="muted">Usuário: ${item.userId}</div><div class="muted">PIX: ${item.pixKey}</div><div class="muted">Status: ${item.status}</div>${item.status === "pending" ? `<button class="btn warn" data-approve-withdraw="${item.id}">Aprovar</button>` : ""}</div>`).join("") || '<div class="muted">Nenhum saque recente.</div>'}</div>
      </div>
      <div class="panel half">
        <h3>Usuários</h3>
        <div class="list">${adminData.users.map((item) => `<div class="user-card"><strong>${item.name}</strong><div class="muted">${item.email}</div><div class="muted">Saldo: ${money(item.walletBalance)}</div><div class="muted">Afiliado: ${item.referralCode}</div></div>`).join("")}</div>
      </div>
    </div>`;
}

async function renderDashboard() {
  let adminData = null;
  if (state.user.role === "admin") {
    adminData = await api("/api/admin/dashboard").catch(() => null);
  }
  app.innerHTML = `
    <div class="page">
      <div class="topbar">
        <div class="actions"><strong>DamasBet</strong><span class="status">${state.user.name}</span><span class="status">${state.user.role === "admin" ? "Administrador" : "Jogador"}</span></div>
        <div class="actions"><button class="btn secondary" id="refresh-btn">Atualizar</button><button class="btn danger" id="logout-btn">Sair</button></div>
      </div>
      ${cardMetrics([
        { label: "Carteira", value: money(state.user.walletBalance) },
        { label: "Saques pendentes", value: money(state.user.pendingWithdrawal) },
        { label: "Comissão afiliado", value: money(state.user.affiliateEarnings) },
        { label: "Código afiliado", value: state.user.referralCode }
      ])}
      <section class="grid" style="margin-top:24px;">
        <div class="panel half">
          <h2>Carteira</h2>
          <div class="wallet-actions"><button class="btn primary" data-deposit="10">Depositar R$ 10</button><button class="btn primary" data-deposit="25">Depositar R$ 25</button><button class="btn primary" data-deposit="50">Depositar R$ 50</button></div>
          <form id="withdraw-form" class="list" style="margin-top:16px;"><input class="input" name="amount" type="number" min="1" step="0.01" placeholder="Valor do saque" required /><input class="input" name="pixKey" placeholder="Chave PIX" required /><button class="btn secondary" type="submit">Solicitar saque</button></form>
        </div>
        <div class="panel half">
          <h2>Afiliado</h2>
          <div class="card mono">${location.origin}?ref=${state.user.referralCode}</div>
          <p class="muted">Comissão atual: ${state.adminConfig.affiliatePercent}% da taxa da casa.</p>
        </div>
        <div class="panel full">
          <h2>Jogar agora</h2>
          <div class="rooms-grid">${state.roomConfigs.filter((room) => room.enabled).map((room) => `<div class="room-card"><strong>Sala ${money(room.stake)}</strong><div class="muted">Entrada por jogador: ${money(room.stake)}</div><div class="muted">Prêmio líquido: ${money(room.stake * 2 * (1 - state.adminConfig.houseFeePercent / 100))}</div><button class="btn primary" data-stake="${room.stake}">Buscar adversário</button></div>`).join("")}</div>
          <div style="margin-top:18px;">${state.queueStatus?.status === "waiting" ? '<span class="status warn">Procurando adversário na fila...</span> <button class="btn secondary" id="cancel-queue">Cancelar busca</button>' : ""}</div>
        </div>
        <div class="panel half">
          <h2>Sala personalizada</h2>
          <form id="custom-room-form" class="list"><input class="input" type="number" step="0.01" min="1" name="stake" placeholder="Valor da sala personalizada" required /><button class="btn primary" type="submit">Criar sala</button></form>
          <div class="list" style="margin-top:16px;">${state.openCustomRooms.map((room) => `<div class="room-card"><strong>Código ${room.code}</strong><div class="muted">Entrada: ${money(room.stake)}</div><button class="btn secondary" data-custom-join="${room.code}">Entrar</button></div>`).join("") || '<div class="muted">Nenhuma sala personalizada aberta no momento.</div>'}</div>
        </div>
        <div class="panel half">
          <h2>Avatar e skins</h2>
          <div class="shop-grid">${renderStoreCards("avatar", state.cosmetics.avatars, state.user.ownedAvatarIds, state.user.avatarId)}${renderStoreCards("piece", state.cosmetics.pieceSkins, state.user.ownedPieceSkinIds, state.user.pieceSkinId)}${renderStoreCards("crown", state.cosmetics.crownSkins, state.user.ownedCrownSkinIds, state.user.crownSkinId)}</div>
        </div>
        <div class="panel full"><h2>Partida</h2>${renderGame()}</div>
        <div class="panel half">
          <h2>Últimas movimentações</h2>
          <table class="table"><thead><tr><th>Descrição</th><th>Valor</th><th>Data</th></tr></thead><tbody>${state.transactions.map((item) => `<tr><td>${item.description}</td><td>${money(item.amount)}</td><td>${fmtDate(item.createdAt)}</td></tr>`).join("") || '<tr><td colspan="3">Sem transações.</td></tr>'}</tbody></table>
        </div>
        <div class="panel half">
          <h2>Saques</h2>
          <div class="list">${state.withdrawals.map((item) => `<div class="withdraw-card"><strong>${money(item.amount)}</strong><div class="muted">Status: ${item.status}</div><div class="muted">Data: ${fmtDate(item.createdAt)}</div></div>`).join("") || '<div class="muted">Nenhuma solicitação registrada.</div>'}</div>
        </div>
        ${state.user.role === "admin" ? `<div class="panel full"><h2>Administração</h2>${renderAdminArea(adminData)}</div>` : ""}
      </section>
    </div>`;
  bindEvents();
}

function bindEvents() {
  document.getElementById("logout-btn")?.addEventListener("click", clearSession);
  document.getElementById("refresh-btn")?.addEventListener("click", () => refreshSession().catch((error) => alert(error.message)));
  document.querySelectorAll("[data-deposit]").forEach((button) => button.addEventListener("click", async () => {
    try { await api("/api/wallet/deposit", { method: "POST", body: JSON.stringify({ amount: Number(button.dataset.deposit) }) }); await refreshSession(); } catch (error) { alert(error.message); }
  }));
  document.getElementById("withdraw-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try { const form = new FormData(event.currentTarget); await api("/api/wallet/withdraw", { method: "POST", body: JSON.stringify({ amount: Number(form.get("amount")), pixKey: form.get("pixKey") }) }); event.currentTarget.reset(); await refreshSession(); } catch (error) { alert(error.message); }
  });
  document.querySelectorAll("[data-stake]").forEach((button) => button.addEventListener("click", async () => {
    try { await api("/api/matchmaking/join", { method: "POST", body: JSON.stringify({ stake: Number(button.dataset.stake) }) }); await pollMatchStatus(); } catch (error) { alert(error.message); }
  }));
  document.getElementById("cancel-queue")?.addEventListener("click", async () => {
    try { await api("/api/matchmaking/cancel", { method: "POST" }); state.queueStatus = null; render(); } catch (error) { alert(error.message); }
  });
  document.getElementById("custom-room-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try { const form = new FormData(event.currentTarget); await api("/api/custom-rooms", { method: "POST", body: JSON.stringify({ stake: Number(form.get("stake")) }) }); event.currentTarget.reset(); await refreshSession(); } catch (error) { alert(error.message); }
  });
  document.querySelectorAll("[data-custom-join]").forEach((button) => button.addEventListener("click", async () => {
    try { await api(`/api/custom-rooms/join/${button.dataset.customJoin}`, { method: "POST" }); await refreshSession(); } catch (error) { alert(error.message); }
  }));
  document.querySelectorAll("[data-buy-type]").forEach((button) => button.addEventListener("click", async () => {
    try { await api("/api/store/buy", { method: "POST", body: JSON.stringify({ type: button.dataset.buyType, id: button.dataset.id }) }); await refreshSession(); } catch (error) { alert(error.message); }
  }));
  document.querySelectorAll("[data-select-type]").forEach((button) => button.addEventListener("click", async () => {
    try { await api("/api/profile/select-cosmetic", { method: "POST", body: JSON.stringify({ type: button.dataset.selectType, id: button.dataset.id }) }); await refreshSession(); } catch (error) { alert(error.message); }
  }));
  document.querySelectorAll("[data-render-mode]").forEach((button) => button.addEventListener("click", () => { state.renderMode = button.dataset.renderMode; render(); }));
  document.querySelectorAll("[data-row]").forEach((button) => button.addEventListener("click", () => onSquareClick(Number(button.dataset.row), Number(button.dataset.col))));
  document.getElementById("admin-settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try { const form = new FormData(event.currentTarget); await api("/api/admin/settings", { method: "POST", body: JSON.stringify({ affiliatePercent: Number(form.get("affiliatePercent")), houseFeePercent: Number(form.get("houseFeePercent")) }) }); await refreshSession(); } catch (error) { alert(error.message); }
  });
  document.getElementById("admin-rooms-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try { const rooms = JSON.parse(new FormData(event.currentTarget).get("roomsJson")); await api("/api/admin/rooms", { method: "POST", body: JSON.stringify({ rooms }) }); await refreshSession(); } catch (error) { alert(error.message); }
  });
  document.querySelectorAll("[data-approve-withdraw]").forEach((button) => button.addEventListener("click", async () => {
    try { await api("/api/admin/withdrawals/approve", { method: "POST", body: JSON.stringify({ id: button.dataset.approveWithdraw }) }); await refreshSession(); } catch (error) { alert(error.message); }
  }));
}

async function pollMatchStatus() {
  const data = await api("/api/matchmaking/status");
  state.queueStatus = data;
  if (data.game) state.currentGame = data.game;
  render();
}

async function render() {
  if (!state.token || !state.user) return renderLanding();
  await renderDashboard();
}

async function heartbeatLoop() {
  if (state.token) {
    try {
      await api("/api/heartbeat", { method: "POST" });
      if (state.currentGame?.id) {
        const data = await api(`/api/games/${state.currentGame.id}`);
        state.currentGame = data.game;
      } else {
        await pollMatchStatus().catch(() => {});
      }
      render();
    } catch (error) {
      if (String(error.message).includes("Sessão inválida")) clearSession();
    }
  }
  setTimeout(heartbeatLoop, 5000);
}

async function init() {
  try {
    await loadBootstrap();
    const ref = new URLSearchParams(location.search).get("ref");
    if (state.token) await loadMe();
    render();
    if (ref && !state.token) {
      const input = document.querySelector('input[name="referralCode"]');
      if (input) input.value = ref;
    }
    heartbeatLoop();
  } catch (error) {
    app.innerHTML = `<div class="page"><div class="panel"><strong>Erro ao iniciar</strong><p class="muted">${error.message}</p></div></div>`;
  }
}

init();
