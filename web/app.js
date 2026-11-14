const $ = id => document.getElementById(id);
let token = localStorage.getItem("xaubot_token") || "";
let snap = null, timer = null;

async function api(path, opts = {}) {
  const r = await fetch("/api" + path, { ...opts, headers: { "X-Token": token, "Content-Type": "application/json" } });
  if (r.status === 401) { logout(); throw new Error("PIN salah"); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail || "Error " + r.status);
  return body;
}
const fmt = (n, d = 2) => (n == null ? "–" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const signed = n => (n > 0 ? "+" : "") + fmt(n);
const cls = n => (n > 0 ? "win" : n < 0 ? "loss" : "");
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), 3500); }

// ---------- login ----------
async function login() {
  token = $("pin").value.trim();
  try { await api("/status"); localStorage.setItem("xaubot_token", token); showApp(); }
  catch (e) { $("loginErr").textContent = e.message; }
}
function logout() { localStorage.removeItem("xaubot_token"); token = ""; clearInterval(timer); $("app").classList.add("hidden"); $("login").classList.remove("hidden"); }
function showApp() { $("login").classList.add("hidden"); $("app").classList.remove("hidden"); refresh(); timer = setInterval(refresh, 3000); }

// ---------- dashboard ----------
async function refresh() {
  try {
    const [s, ev] = await Promise.all([api("/status"), api("/events?limit=30")]);
    snap = s; renderStatus(s); renderEvents(ev);
  } catch (e) { $("statusText").textContent = "Ga konek ke bot: " + e.message; }
}
function renderStatus(s) {
  $("modeBadge").textContent = s.mode === "mt5" ? "LIVE MT5" : "SIMULASI";
  $("modeBadge").className = "badge " + (s.mode === "mt5" ? "mt5" : "paper");
  $("serverTime").textContent = `${s.symbol} · jam server ${s.server_time || "–"}`;
  $("price").textContent = s.price ? fmt(s.price.bid) : "–";
  const pb = $("power");
  pb.classList.toggle("on", s.running); pb.classList.toggle("locked", !s.running && !!s.locked);
  $("powerLabel").textContent = s.running ? "ON" : "OFF";
  $("statusText").textContent = s.last_error ? "⚠️ " + s.last_error : s.status;
  $("pnlToday").textContent = signed(s.pnl_today); $("pnlToday").className = "big " + cls(s.pnl_today);
  $("target").textContent = "+" + fmt(s.target_today); $("maxLoss").textContent = "-" + fmt(s.max_loss_today);
  $("winFill").style.width = Math.min(100, Math.max(0, s.pnl_today / s.target_today * 100)) + "%";
  $("lossFill").style.width = Math.min(100, Math.max(0, -s.pnl_today / s.max_loss_today * 100)) + "%";
  $("balance").textContent = fmt(s.balance); $("equity").textContent = fmt(s.equity);
  $("tradesToday").textContent = `${s.trades_today}/${s.max_trades}`;
  $("positions").innerHTML = s.positions.length ? s.positions.map(p => `
    <div class="pos"><span><b class="${p.side === "buy" ? "win" : "loss"}">${p.side.toUpperCase()}</b> ${p.lot} @ ${fmt(p.open_price)}
      <br><span class="muted small">SL ${fmt(p.sl)} · TP ${fmt(p.tp)}</span></span>
      <b class="${cls(p.profit)}">${signed(p.profit)}</b></div>`).join("") : "Ga ada posisi.";
}
function renderEvents(ev) {
  $("events").innerHTML = ev.map(e => `<li class="${e.level}"><time>${e.time.slice(5, 16)}</time>${esc(e.message)}</li>`).join("");
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

$("power").onclick = async () => {
  if (!snap) return;
  try {
    if (snap.running) { await api("/stop", { method: "POST" }); toast("Bot OFF. Posisi yang masih kebuka tetap pakai SL/TP."); }
    else {
      if (snap.mode === "mt5" && !confirm("Nyalain bot di akun MT5 (uang beneran kalau akun real). Lanjut?")) return;
      const r = await api("/start", { method: "POST" }); toast(r.message);
    }
  } catch (e) { toast(e.message); }
  refresh();
};
$("closeAll").onclick = async () => {
  if (!confirm("Tutup semua posisi & matikan bot?")) return;
  try { await api("/close_all", { method: "POST" }); toast("Semua posisi ditutup"); } catch (e) { toast(e.message); }
  refresh();
};

// ---------- jurnal ----------
async function loadJournal() {
  const [st, tr] = await Promise.all([api("/stats"), api("/trades?limit=200")]);
  const items = [["Total trade", st.total_trades], ["Winrate", st.winrate + "%"], ["Net P/L", signed(st.net_pnl)],
    ["Rata² win", fmt(st.avg_win)], ["Rata² loss", fmt(st.avg_loss)], ["Max DD", fmt(st.max_drawdown)]];
  $("statsGrid").innerHTML = items.map(([k, v]) => `<div class="card stat"><span class="muted small">${k}</span><b>${v}</b></div>`).join("");
  const max = Math.max(1, ...st.daily.map(d => Math.abs(d.pnl)));
  $("dailyBars").innerHTML = st.daily.length ? st.daily.map(d =>
    `<div title="${d.day}: ${signed(d.pnl)}" style="height:${Math.max(3, Math.abs(d.pnl) / max * 100)}%;background:${d.pnl >= 0 ? "var(--win)" : "var(--loss)"}"></div>`).join("")
    : '<span class="muted small">Belum ada data.</span>';
  $("trades").innerHTML = tr.length ? tr.map(t => `
    <div class="trade">
      <div class="row"><span><b class="${t.side === "buy" ? "win" : "loss"}">${t.side.toUpperCase()}</b> ${t.lot} lot · <span class="muted small">${t.open_time.slice(0, 16)}</span></span>
        <b class="${cls(t.pnl)}">${t.status === "open" ? "berjalan" : signed(t.pnl)}</b></div>
      <div class="muted small">${fmt(t.open_price)} → ${t.close_price ? fmt(t.close_price) : "…"} · SL ${fmt(t.sl)} TP ${fmt(t.tp)} ${t.note ? "· " + esc(t.note) : ""}</div>
      <div class="muted small">Skor ${t.score}/5: ${esc(t.reasons || "")}</div>
    </div>`).join("") : '<p class="muted small">Belum ada trade.</p>';
}

// ---------- setting ----------
const FIELDS = [
  ["Risiko", null],
  ["risk_per_trade_pct", "Risiko per trade (%)", "Rugi maksimal kalau 1 trade kena SL", 0.05],
  ["daily_target_pct", "Target harian (%)", "Tercapai → tutup semua & bot OFF", 0.1],
  ["daily_max_loss_pct", "Batas loss harian (%)", "Kena → tutup semua & bot OFF", 0.1],
  ["max_trades_per_day", "Maks trade per hari", "", 1],
  ["max_consecutive_losses", "Maks loss beruntun", "Kena → istirahat sampai besok", 1],
  ["max_spread", "Maks spread (USD)", "Spread lebih lebar → ga entry", 0.05],
  ["auto_resume_next_day", "ON lagi otomatis besoknya", "", "bool"],
  ["Strategi", null],
  ["min_score", "Skor minimal (3–5)", "5 = paling selektif, trade lebih jarang", 1],
  ["sl_atr", "Stop loss (× ATR)", "", 0.1],
  ["tp_atr", "Take profit (× ATR)", "", 0.1],
  ["breakeven_atr", "Breakeven setelah (× ATR)", "", 0.1],
  ["trail_atr", "Jarak trailing (× ATR)", "", 0.1],
  ["trade_start_hour", "Jam mulai (server)", "", 1],
  ["trade_end_hour", "Jam selesai (server)", "", 1],
];
async function loadSettings() {
  const s = await api("/settings");
  $("settingsForm").innerHTML = FIELDS.map(([k, label, hint, step]) => label === null
    ? `<h3>${k}</h3>`
    : `<label><span>${label}${hint ? `<span class="hint">${hint}</span>` : ""}</span>${step === "bool"
        ? `<input type="checkbox" name="${k}" ${s[k] ? "checked" : ""}>`
        : `<input type="number" name="${k}" step="${step}" value="${s[k]}">`}</label>`).join("")
    + `<button class="btn primary" type="submit" style="margin-top:12px">Simpan</button>`;
}
$("settingsForm").onsubmit = async e => {
  e.preventDefault();
  const body = {};
  for (const el of e.target.querySelectorAll("input")) body[el.name] = el.type === "checkbox" ? el.checked : Number(el.value);
  try { await api("/settings", { method: "PUT", body: JSON.stringify(body) }); toast("Setting tersimpan ✓"); }
  catch (err) { toast(err.message); }
};

// ---------- navigasi ----------
document.querySelectorAll("nav button").forEach(b => b.onclick = () => {
  document.querySelectorAll("nav button").forEach(x => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("hidden", t.dataset.tab !== b.dataset.go));
  if (b.dataset.go === "journal") loadJournal().catch(e => toast(e.message));
  if (b.dataset.go === "settings") loadSettings().catch(e => toast(e.message));
});
$("loginBtn").onclick = login;
$("pin").onkeydown = e => e.key === "Enter" && login();
$("logout").onclick = logout;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
if (token) api("/status").then(showApp).catch(() => {});
