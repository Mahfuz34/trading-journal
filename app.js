const STORAGE_KEY = "tj_data_v1";
let state = loadState();
let selectedTradeId = null;
let dailyPnlChart, equityChart, timelineChart;

function defaultState() {
  return { apiKey: "", apiSecret: "", fills: [], notes: {} };
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : defaultState();
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function byDate(a, b) { return new Date(a.timestamp) - new Date(b.timestamp); }

function processTrades(fills) {
  const sorted = [...fills].sort(byDate);
  const open = {}; // key market+symbol => position
  const closed = [];

  for (const f of sorted) {
    const key = `${f.marketType}_${f.symbol}`;
    const signedQty = f.side === "buy" ? f.qty : -f.qty;

    if (!open[key] || open[key].qty === 0 || Math.sign(open[key].qty) !== Math.sign(signedQty)) {
      if (!open[key] || open[key].qty === 0) {
        open[key] = {
          id: crypto.randomUUID(),
          marketType: f.marketType,
          symbol: f.symbol,
          direction: signedQty > 0 ? "long" : "short",
          entryTime: f.timestamp,
          entryValue: Math.abs(signedQty) * f.price,
          entryQty: Math.abs(signedQty),
          qty: signedQty,
          exits: [],
          pnl: 0,
          fills: [f]
        };
      } else {
        const pos = open[key];
        const closable = Math.min(Math.abs(pos.qty), Math.abs(signedQty));
        const entryAvg = pos.entryValue / pos.entryQty;
        const pnlPerUnit = pos.direction === "long" ? (f.price - entryAvg) : (entryAvg - f.price);
        const realized = pnlPerUnit * closable;
        pos.pnl += realized;
        pos.exits.push({ price: f.price, qty: closable, time: f.timestamp });
        pos.qty += signedQty;
        pos.fills.push(f);

        if (Math.abs(pos.qty) < 1e-8) {
          pos.exitTime = f.timestamp;
          pos.holdHours = (new Date(pos.exitTime) - new Date(pos.entryTime)) / 36e5;
          closed.push(pos);
          open[key] = null;
        }

        const residual = signedQty + (pos.qty > 0 ? -closable : closable);
        if (Math.abs(residual) > 1e-8 && (!open[key] || Math.abs(open[key].qty) < 1e-8)) {
          open[key] = {
            id: crypto.randomUUID(),
            marketType: f.marketType,
            symbol: f.symbol,
            direction: residual > 0 ? "long" : "short",
            entryTime: f.timestamp,
            entryValue: Math.abs(residual) * f.price,
            entryQty: Math.abs(residual),
            qty: residual,
            exits: [],
            pnl: 0,
            fills: [f]
          };
        }
      }
    } else {
      const pos = open[key];
      pos.entryValue += Math.abs(signedQty) * f.price;
      pos.entryQty += Math.abs(signedQty);
      pos.qty += signedQty;
      pos.fills.push(f);
    }
  }

  return closed;
}

function getFilteredTrades() {
  const start = document.getElementById("startDate").value;
  const end = document.getElementById("endDate").value;
  const market = document.getElementById("filterMarket").value;

  return processTrades(state.fills).filter(t => {
    const d = new Date(t.exitTime || t.entryTime);
    const inStart = !start || d >= new Date(start);
    const inEnd = !end || d <= new Date(end + "T23:59:59");
    const inMarket = market === "all" || t.marketType === market;
    return inStart && inEnd && inMarket;
  });
}

function renderEvaluation(trades) {
  const total = trades.length;
  const wins = trades.filter(t => t.pnl > 0).length;
  const avgProfit = total ? trades.reduce((a, b) => a + b.pnl, 0) / total : 0;
  const avgHold = total ? trades.reduce((a, b) => a + b.holdHours, 0) / total : 0;
  const winRate = total ? (wins / total) * 100 : 0;

  document.getElementById("evaluation").innerHTML = `
    <div class="metric"><strong>Trades</strong><div>${total}</div></div>
    <div class="metric"><strong>Avg Profit</strong><div>${avgProfit.toFixed(2)} USDT</div></div>
    <div class="metric"><strong>Avg Hold Time</strong><div>${avgHold.toFixed(2)} h</div></div>
    <div class="metric"><strong>Win Rate</strong><div>${winRate.toFixed(1)}%</div></div>
  `;
}

function renderTrades(trades) {
  const tbody = document.getElementById("tradesTable");
  tbody.innerHTML = trades.map(t => `
    <tr>
      <td>${t.id.slice(0,8)}</td>
      <td>${t.marketType}</td>
      <td>${t.symbol}</td>
      <td>${t.direction}</td>
      <td>${(t.entryValue/t.entryQty).toFixed(2)} @ ${new Date(t.entryTime).toLocaleString()}</td>
      <td>${t.exits.map(e => `${e.qty}@${e.price}`).join(" | ")}</td>
      <td>${t.entryQty.toFixed(4)}</td>
      <td>${t.pnl.toFixed(2)}</td>
      <td>${t.holdHours.toFixed(2)}</td>
      <td><button onclick="selectTrade('${t.id}')">Review</button></td>
    </tr>
  `).join("");
}

function renderCharts(trades) {
  const daily = {};
  for (const t of trades) {
    const d = new Date(t.exitTime).toISOString().slice(0,10);
    daily[d] = (daily[d] || 0) + t.pnl;
  }
  const dates = Object.keys(daily).sort();
  const pnlVals = dates.map(d => daily[d]);
  const equity = [];
  pnlVals.reduce((acc, v) => { const n = acc + v; equity.push(n); return n; }, 0);

  if (dailyPnlChart) dailyPnlChart.destroy();
  if (equityChart) equityChart.destroy();

  dailyPnlChart = new Chart(document.getElementById("dailyPnlChart"), {
    type: "bar",
    data: { labels: dates, datasets: [{ label: "PnL / day", data: pnlVals }] }
  });

  equityChart = new Chart(document.getElementById("equityChart"), {
    type: "line",
    data: { labels: dates, datasets: [{ label: "Equity curve", data: equity }] }
  });

  const points = trades.flatMap(t => {
    const entry = t.fills[0];
    const exit = t.fills[t.fills.length-1];
    return [
      { x: entry.timestamp, y: entry.price, label: `${t.direction.toUpperCase()} ENTRY` },
      { x: exit.timestamp, y: exit.price, label: "CLOSE" }
    ];
  });
  if (timelineChart) timelineChart.destroy();
  timelineChart = new Chart(document.getElementById("timelineChart"), {
    type: "scatter",
    data: { datasets: [{ label: "Long/Short entries & closes", data: points }] },
    options: { scales: { x: { type: "time", time: { unit: "day" } } } }
  });
}

function selectTrade(id) {
  selectedTradeId = id;
  const t = processTrades(state.fills).find(x => x.id === id);
  document.getElementById("selectedTrade").textContent = t
    ? `Selected ${t.symbol} ${t.direction} (${t.id.slice(0,8)})`
    : "No trade selected";
  const n = state.notes[id] || {};
  document.getElementById("tvLink").value = n.tvLink || "";
  document.getElementById("shotLink").value = n.shotLink || "";
  document.getElementById("reason").value = n.reason || "";
  renderNotePreview();
}
window.selectTrade = selectTrade;

function renderNotePreview() {
  const n = selectedTradeId ? (state.notes[selectedTradeId] || {}) : {};
  document.getElementById("notePreview").innerHTML = `
    ${n.tvLink ? `<p><a href="${n.tvLink}" target="_blank">TradingView Link</a></p>` : ""}
    ${n.shotLink ? `<p><img src="${n.shotLink}" alt="trade screenshot" style="max-width:400px"></p>` : ""}
    ${n.reason ? `<p>${n.reason}</p>` : ""}
  `;
}

function rerender() {
  const trades = getFilteredTrades();
  renderEvaluation(trades);
  renderTrades(trades);
  renderCharts(trades);
  if (selectedTradeId) renderNotePreview();
}

function seedExample() {
  if (state.fills.length) return;
  const now = new Date();
  const t1 = new Date(now.getTime() - 3*24*3600*1000);
  const t2 = new Date(t1.getTime() + 3*3600*1000);
  const t3 = new Date(t1.getTime() + 6*3600*1000);
  state.fills.push(
    { id: crypto.randomUUID(), marketType: "perp", symbol: "BTCUSDT", side: "buy", qty: 1, price: 90000, timestamp: t1.toISOString() },
    { id: crypto.randomUUID(), marketType: "perp", symbol: "BTCUSDT", side: "sell", qty: 0.5, price: 91500, timestamp: t2.toISOString() },
    { id: crypto.randomUUID(), marketType: "perp", symbol: "BTCUSDT", side: "sell", qty: 0.5, price: 93000, timestamp: t3.toISOString() }
  );
  saveState();
}

function init() {
  seedExample();
  document.getElementById("apiKey").value = state.apiKey;
  document.getElementById("apiSecret").value = state.apiSecret;
  document.getElementById("timestamp").value = new Date().toISOString().slice(0,16);

  document.getElementById("saveApi").onclick = () => {
    state.apiKey = document.getElementById("apiKey").value;
    state.apiSecret = document.getElementById("apiSecret").value;
    saveState();
    alert("Saved locally. Use read-only API keys only.");
  };

  document.getElementById("addFill").onclick = () => {
    const fill = {
      id: crypto.randomUUID(),
      marketType: document.getElementById("marketType").value,
      symbol: document.getElementById("symbol").value.toUpperCase(),
      side: document.getElementById("side").value,
      qty: Number(document.getElementById("qty").value),
      price: Number(document.getElementById("price").value),
      timestamp: new Date(document.getElementById("timestamp").value).toISOString()
    };
    state.fills.push(fill);
    saveState();
    rerender();
  };

  document.getElementById("applyFilters").onclick = rerender;

  document.getElementById("saveNote").onclick = () => {
    if (!selectedTradeId) return alert("Select a trade first");
    state.notes[selectedTradeId] = {
      tvLink: document.getElementById("tvLink").value,
      shotLink: document.getElementById("shotLink").value,
      reason: document.getElementById("reason").value
    };
    saveState();
    renderNotePreview();
  };

  rerender();
}

init();
