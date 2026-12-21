import { ethers } from "https://cdn.jsdelivr.net/npm/ethers@6.13.5/dist/ethers.min.js";

const $ = (id) => document.getElementById(id);
const status = (text) => { $("status").textContent = text; };

let provider, signer, token, cfg, account;
let currentBalance = 0n;
let busy = false;

const fmt = (x) => ethers.formatUnits(x, 18);
const ACTION_BUTTON_IDS = ["disconnect", "preview-btn", "balance", "send", "approve", "allowance", "spend", "revoke"];

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function setActionsEnabled(enabled) {
  for (const id of ACTION_BUTTON_IDS) {
    const el = $(id);
    if (el) el.disabled = !enabled;
  }
}

function updateActionPreview() {
  const targetVal = $("target").value.trim() || "(no address entered)";
  const amtVal = $("amount").value.trim() ? `${$("amount").value.trim()} EPT` : "(no amount entered)";
  $("action-preview").innerHTML =
    `Pending review: target/spender <code>${escapeHtml(targetVal)}</code>, amount <code>${escapeHtml(amtVal)}</code>. <strong>Revoke approval</strong> sets allowance to <code>0 EPT</code>.`;
  if (typeof updateAwardPreview === "function") updateAwardPreview();
}

function reset() {
  token = signer = provider = cfg = account = null;
  currentBalance = 0n;
  $("wallet").textContent = "Not connected";
  $("metrics").textContent = "Connect MetaMask to read EPT name, symbol, total supply, and balance.";
  $("stat-token").textContent = "—";
  $("stat-supply").textContent = "—";
  $("stat-balance").textContent = "—";
  $("stat-treasury").textContent = "—";
  $("confirm-panel")?.classList.add("hidden");
  setActionsEnabled(false);
  updateActionPreview();
}

async function refresh() {
  const [name, symbol, supply, balance] = await Promise.all([
    token.name(),
    token.symbol(),
    token.totalSupply(),
    token.balanceOf(account)
  ]);
  currentBalance = balance;
  $("metrics").textContent = `${name} (${symbol}) | Supply ${fmt(supply)} | My balance ${fmt(balance)}`;
  $("stat-token").textContent = `${name} (${symbol})`;
  $("stat-supply").textContent = `${fmt(supply)} ${symbol}`;
  $("stat-balance").textContent = `${fmt(balance)} ${symbol}`;
  $("stat-treasury").textContent = cfg.treasury || "Not recorded";

  updateActionPreview();
}

async function connect() {
  reset();
  if (!window.ethereum) throw Error("Install MetaMask browser extension to connect.");
  const res = await fetch("./config.json", { cache: "no-store" });
  if (!res.ok) throw Error("Deploy contract first so frontend/config.json exists.");
  cfg = await res.json();
  if (![31337, 11155111].includes(cfg.chainId)) throw Error("Unsupported chain in config.json");

  provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  if (Number((await provider.getNetwork()).chainId) !== cfg.chainId) {
    throw Error(`Switch MetaMask to chain ${cfg.chainId}`);
  }
  if (!ethers.isAddress(cfg.address) || (await provider.getCode(cfg.address)) === "0x") {
    throw Error("No deployed contract at configured address. Redeploy and reload.");
  }
  signer = await provider.getSigner();
  account = await signer.getAddress();
  token = new ethers.Contract(cfg.address, cfg.abi, signer);

  $("wallet").textContent = `${account} | Chain ${cfg.chainId}`;
  setActionsEnabled(true);
  await refresh();
  status("Wallet connected");
}

function address(id) {
  const v = $(id).value.trim();
  if (!ethers.isAddress(v) || v === ethers.ZeroAddress) throw Error("Enter a valid nonzero address");
  return v;
}

function amount() {
  const raw = $("amount").value.trim();
  if (!raw) throw Error("Enter a token amount");
  const n = ethers.parseUnits(raw, 18);
  if (n <= 0n) throw Error("Amount must be positive");
  return n;
}

async function ready() {
  if (!token) throw Error("Connect wallet first");
  if (Number((await provider.getNetwork()).chainId) !== cfg.chainId) {
    throw Error(`Incorrect network: switch MetaMask to chain ${cfg.chainId}`);
  }
}

function friendlyError(e) {
  if (e?.code === "ACTION_REJECTED" || e?.code === 4001) {
    return "Wallet request rejected by user. No transaction was confirmed.";
  }
  return e.shortMessage || e.message || "Action failed";
}

function act(id, fn, needsWallet = true) {
  const el = $(id);
  if (!el) return;
  el.onclick = async () => {
    if (busy) return;
    busy = true;
    try {
      if (needsWallet) await ready();
      await fn();
    } catch (e) {
      if (id === "connect") reset();
      status(friendlyError(e));
    } finally {
      busy = false;
    }
  };
}

async function write(label, pending) {
  const tx = await pending;
  status(`Pending: ${tx.hash}`);
  const r = await tx.wait();
  if (r.status !== 1) throw Error("Transaction failed");

  const li = document.createElement("li");
  li.textContent = `${label} confirmed: ${tx.hash} `;
  if (cfg.chainId === 11155111) {
    const a = document.createElement("a");
    a.href = `https://sepolia.etherscan.io/tx/${tx.hash}`;
    a.textContent = "View receipt";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    li.append(a);
  }
  $("history").prepend(li);
  status(`Confirmed: ${tx.hash}`);
  await refresh();
  if (typeof onFeatureConfirmed === "function") onFeatureConfirmed(label, tx.hash);
}

act("connect", connect, false);
act("disconnect", () => { reset(); status("Site disconnected (UI cleared; MetaMask permissions unchanged)"); }, false);
act("balance", async () => status(`Balance: ${fmt(await token.balanceOf(address("target")))} EPT`));
act("send", () => write("Transfer", token.transfer(address("target"), amount())));
act("approve", () => {
  const spender = address("target");
  const amt = amount();
  status(`Awaiting approval for ${spender} to spend ${fmt(amt)} EPT...`);
  return write("Approval", token.approve(spender, amt));
});
act("allowance", async () => status(`Allowance: ${fmt(await token.allowance(address("owner"), address("target")))} EPT`));
act("spend", () => write("Delegated transfer", token.transferFrom(address("owner"), address("target"), amount())));
act("revoke", () => {
  const spender = address("target");
  status(`Awaiting wallet confirmation to revoke allowance (0 EPT) for ${spender}...`);
  return write("Revoke", token.approve(spender, 0n));
});


const FEATURE_ITEMS = [{"id": "workshop", "name": "Workshop Attendance", "type": "Workshop", "tag": "Workshop", "desc": "Hands-on technical workshop (illustrative)", "defaultAmt": "10"}, {"id": "seminar", "name": "Department Tech Seminar", "type": "Seminar", "tag": "Seminar", "desc": "Guest lecture & Q&A (illustrative)", "defaultAmt": "15"}, {"id": "festival", "name": "Annual Campus Festival", "type": "Festival", "tag": "Festival", "desc": "Student club booth coordination (illustrative)", "defaultAmt": "20"}];
const FILTER_TYPES = ["All", "Workshop", "Seminar", "Festival"];
let activeType = "All";
let selectedItem = FEATURE_ITEMS[0];
let pendingAward = null;
let sessionTxCount = 0;

function renderTypeFilters() {
  const wrap = document.getElementById("type-filters");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const t of FILTER_TYPES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `filter-btn${t === activeType ? " active" : ""}`;
    b.textContent = t;
    b.onclick = () => { activeType = t; renderTypeFilters(); renderTiles(); };
    wrap.append(b);
  }
}

function renderTiles() {
  const grid = $("feature-tiles");
  grid.innerHTML = "";
  const visible = activeType === "All" ? FEATURE_ITEMS : FEATURE_ITEMS.filter((x) => x.type === activeType);
  if (!visible.some((x) => x.id === selectedItem.id) && visible.length) selectedItem = visible[0];
  for (const item of visible) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tile${item.id === selectedItem.id ? " selected" : ""}`;
    btn.innerHTML = `<span class="tag">${item.tag} • Interface-only</span><span class="tile-title">${item.name}</span><span class="tile-meta">${item.desc}</span>`;
    btn.onclick = () => {
      selectedItem = item;
      if (!$("amount").value.trim()) $("amount").value = item.defaultAmt;
      renderTiles();
      updateAwardPreview();
    };
    grid.append(btn);
  }
}

function updateAwardPreview() {
  $("selected-item-label").textContent = selectedItem.name;
  $("prev-label").textContent = `${selectedItem.name} (interface-only)`;
  $("prev-recipient").textContent = $("target").value.trim() || "—";
  const raw = $("amount").value.trim();
  $("prev-amount").textContent = raw ? `${raw} EPT` : "0 EPT";
}

function onFeatureConfirmed(label, hash) {
  sessionTxCount += 1;
  const rc = $("feature-receipt-card");
  if (rc) {
    rc.classList.remove("hidden");
    rc.innerHTML = `<strong>Session Receipt (${escapeHtml(label)}):</strong> Confirmed tx <code>${escapeHtml(hash)}</code> (browser-session label only; contract stored only the EPT transfer).`;
  }
  const gv = document.getElementById("green-visualizer");
  if (gv && account) {
    gv.innerHTML = `<strong>Credit Visualizer:</strong> Connected account holds <strong>${fmt(currentBalance)} EPT credits</strong> (strictly digital credits — NOT verified environmental impact, kg of waste, or carbon saved).`;
  }
  const fill = document.getElementById("pathway-fill");
  if (fill) {
    fill.style.width = `${Math.min(sessionTxCount * 33, 100)}%`;
  }
}

act("preview-btn", () => {
  const dest = address("target");
  const amt = amount();
  pendingAward = { dest, amt, itemName: selectedItem.name };
  $("confirm-summary").textContent = `Send ${fmt(amt)} EPT to ${dest} tagged (interface-only) as "${selectedItem.name}"?`;
  $("confirm-panel").classList.remove("hidden");
  status(`Preview ready for ${fmt(amt)} EPT (${selectedItem.name}). Confirm or cancel below.`);
});

act("confirm-send", async () => {
  if (!pendingAward) throw Error("Preview an award first.");
  const { dest, amt, itemName } = pendingAward;
  $("confirm-panel").classList.add("hidden");
  pendingAward = null;
  await write(`Award (${itemName})`, token.transfer(dest, amt));
});

act("cancel-send", () => {
  pendingAward = null;
  $("confirm-panel").classList.add("hidden");
  status("Award preview cancelled. No transaction was sent.");
}, false);

renderTypeFilters();
renderTiles();
updateAwardPreview();


$("target").addEventListener("input", updateActionPreview);
$("amount").addEventListener("input", updateActionPreview);

for (const link of document.querySelectorAll(".nav-link")) {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach((n) => n.classList.remove("active"));
    link.classList.add("active");
  });
}

window.ethereum?.on("accountsChanged", () => location.reload());
window.ethereum?.on("chainChanged", () => location.reload());

reset();
