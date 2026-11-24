// Dashboard: render, eventos e ligação com P2P, calendário, ponto e cofre.
let state = null;
let padDirty = false;

const $ = (id) => document.getElementById(id);
const newId = () => crypto.randomUUID();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const live = (arr) => arr.filter((x) => !x.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
const fmtHM = (ms) => ms == null ? "—" : new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtHours = (ms) => (ms / 3600000).toFixed(2).replace(".", ",");
const fmtSize = (bytes) => bytes > 1048576
  ? `${(bytes / 1048576).toFixed(1)} MB`
  : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const sameDay = (ms, ref) => {
  const a = new Date(ms), b = new Date(ref);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
};

// ---------- Notificações e progresso ----------
function toast(msg, kind = "info") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $("toasts").appendChild(el);
  setTimeout(() => {
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 320);
  }, 3600);
}

function setStatus(text) {
  $("status").textContent = text;
}

function setProgress(label, p) {
  $("progress-wrap").hidden = false;
  $("progress-bar").style.width = `${Math.round(p * 100)}%`;
  $("send-progress").textContent = label;
  if (p >= 1) setTimeout(() => { $("progress-wrap").hidden = true; }, 1500);
}

function setDot(kind) {
  $("p2p-dot").className = `dot ${kind || ""}`;
}

// ---------- Relógio e saudação ----------
function tickClock() {
  const d = new Date();
  const hr = d.getHours();
  $("clock").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  $("date").textContent = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  $("greeting").textContent = hr < 5 ? "Boa madrugada" : hr < 12 ? "Bom dia" : hr < 18 ? "Boa tarde" : "Boa noite";
  renderPunch();
}

// ---------- Salvar ----------
async function save() {
  await Store.save(state);
  render();
  P2P.sendState(state);
}

async function commit(collection, item) {
  item.updatedAt = Date.now();
  const list = state[collection];
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
  await save();
}

// Para objetos únicos (bloco compartilhado, configurações): substitui e marca o horário.
async function commitObject(key, value) {
  state[key] = { ...value, updatedAt: Date.now() };
  await save();
}

async function remove(collection, id) {
  const item = state[collection].find((x) => x.id === id);
  if (!item) return;
  item.deleted = true;
  item.updatedAt = Date.now();
  await save();
  toast("Item removido");
}

// ---------- Render ----------
function render() {
  renderTasks();
  renderPunch();
  renderNotes();
  renderFavs();
  renderPad();
  renderSettings();
}

function renderTasks() {
  const items = live(state.tasks);
  const open = items.filter((t) => !t.done).length;
  $("task-count").textContent = `${open} abertas`;
  $("task-list").innerHTML = items.length
    ? items.map((t) => `
        <li class="${t.done ? "done" : ""}">
          <label><input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""}><span>${esc(t.text)}</span></label>
          <button class="icon-btn" data-del-task="${t.id}" title="Excluir">×</button>
        </li>`).join("")
    : '<li class="empty">Nenhuma tarefa. Respira. ☕</li>';
}

// Pontos de hoje e estimativa de saída
function renderPunch() {
  if (!state) return;
  const now = Date.now();
  const todays = live(state.punches).filter((p) => sameDay(p.time, now));
  const opts = { targetMin: state.settings.targetMin, lunchMin: state.settings.lunchMin };
  const r = computeDay(todays, opts, now);

  const labels = {
    none: "sem ponto",
    working: "trabalhando",
    out: "em intervalo",
    done: "meta batida"
  };
  $("punch-status").textContent = labels[r.status];
  $("punch-worked").textContent = fmtHours(r.workedMs);

  if (r.status === "done") {
    $("punch-exit").textContent = "concluído";
  } else {
    $("punch-exit").textContent = r.exitAt ? fmtHM(r.exitAt) : "—";
  }

  const hints = [];
  if (r.status === "working" && r.lunchOutAt) hints.push(`Almoço: sair ~${fmtHM(r.lunchOutAt)}, voltar ~${fmtHM(r.returnAt)}`);
  if (r.status === "out" && r.returnAt) hints.push(`Volte ~${fmtHM(r.returnAt)}`);
  $("punch-hint").textContent = hints.join(" · ");

  $("punch-list").innerHTML = todays.length
    ? [...todays].sort((a, b) => a.time - b.time).map((p) => `
        <li>
          <span><strong>${p.type === "in" ? "Entrada" : "Saída"}</strong> ${fmtHM(p.time)}</span>
          <button class="icon-btn" data-del-punch="${p.id}" title="Excluir">×</button>
        </li>`).join("")
    : '<li class="empty">Nenhum ponto registrado hoje</li>';
}

function renderSettings() {
  if (document.activeElement !== $("set-target")) $("set-target").value = state.settings.targetMin;
  if (document.activeElement !== $("set-lunch")) $("set-lunch").value = state.settings.lunchMin;
}

function renderNotes() {
  const items = live(state.notes);
  $("note-list").innerHTML = items.length
    ? items.map((n) => `
        <article>
          <strong>${esc(n.title)}</strong>
          <pre>${esc(n.body)}</pre>
          <div class="actions">
            <button data-edit-note="${n.id}">Editar</button>
            <button data-del-note="${n.id}">Excluir</button>
          </div>
        </article>`).join("")
    : '<p class="empty">Nenhuma nota ainda</p>';
}

function renderFavs() {
  const items = live(state.favorites);
  $("fav-list").innerHTML = items.length
    ? items.map((f) => `
        <span class="fav-wrap">
          <a class="fav" href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.title)}</a>
          <button class="icon-btn" data-del-fav="${f.id}" title="Remover">×</button>
        </span>`).join("")
    : '<p class="empty">Nenhum favorito</p>';
}

// Bloco compartilhado: não sobrescreve enquanto há edição local não enviada.
function renderPad() {
  const pad = state.pad;
  if (!padDirty && document.activeElement !== $("pad-text")) {
    $("pad-text").value = pad.text;
  }
  $("pad-meta").textContent = pad.updatedAt
    ? `última atualização ${new Date(pad.updatedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
    : "nunca atualizado";
}

async function loadCalendar() {
  let events = null;
  try {
    events = await Calendar.upcoming();
  } catch (e) {
    toast(e.message, "error");
  }
  if (events === null) {
    $("cal-events").innerHTML = '<li class="empty">Conecte sua conta para ver os próximos eventos.</li>';
    return;
  }
  $("cal-events").innerHTML = events.length
    ? events.map((ev) => {
        const start = ev.start?.dateTime || ev.start?.date;
        const d = start ? new Date(start) : null;
        const when = d
          ? (ev.start.dateTime
              ? d.toLocaleString("pt-BR", { weekday: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })
              : d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) + " · dia todo")
          : "";
        return `<li><span class="event-time">${esc(when)}</span><span class="event-name">${esc(ev.summary || "(sem título)")}</span></li>`;
      }).join("")
    : '<li class="empty">Nenhum evento nos próximos 7 dias</li>';
}

function addReceived(name, blob) {
  const li = document.createElement("li");
  li.innerHTML = `<span>${esc(name)} <span class="muted small">${fmtSize(blob.size)}</span></span>`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.textContent = "Baixar";
  li.appendChild(a);
  $("received").prepend(li);
}

// ---------- Ponto ----------
function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function timeToday(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

async function registerPunch(type) {
  const value = $("punch-time").value || nowHHMM();
  await commit("punches", { id: newId(), type, time: timeToday(value) });
  $("punch-time").value = nowHHMM();
  toast(type === "in" ? "Entrada registrada" : "Saída registrada", "ok");
}

// ---------- Envio ----------
async function sendOne(blob, name) {
  if (!P2P.ready()) {
    toast("Conecte as máquinas antes de enviar.", "error");
    return;
  }
  setProgress(`Enviando ${name}`, 0);
  try {
    await P2P.sendFile(blob, name, (p) => setProgress(`Enviando ${name} · ${Math.round(p * 100)}%`, p));
    toast(`Enviado: ${name}`, "ok");
  } catch (err) {
    $("progress-wrap").hidden = true;
    toast(err.message, "error");
  }
}

function bindDropZone() {
  const dz = $("drop-zone");
  ["dragenter", "dragover"].forEach((ev) =>
    dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) =>
    dz.addEventListener(ev, (e) => {
      if (ev === "dragleave" && dz.contains(e.relatedTarget)) return;
      dz.classList.remove("over");
    }));
  dz.addEventListener("drop", async (e) => {
    e.preventDefault();
    for (const f of [...e.dataTransfer.files]) await sendOne(f, f.name);
  });
}

// ---------- Eventos ----------
function bindEvents() {
  $("task-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await commit("tasks", { id: newId(), text: $("task-text").value.trim(), done: false });
    e.target.reset();
    toast("Tarefa adicionada", "ok");
  });
  $("task-list").addEventListener("change", async (e) => {
    const id = e.target.dataset.task;
    if (!id) return;
    const t = state.tasks.find((x) => x.id === id);
    await commit("tasks", { ...t, done: e.target.checked });
  });
  $("task-list").addEventListener("click", (e) => {
    if (e.target.dataset.delTask) remove("tasks", e.target.dataset.delTask);
  });

  $("punch-in").addEventListener("click", () => registerPunch("in"));
  $("punch-out").addEventListener("click", () => registerPunch("out"));
  $("punch-list").addEventListener("click", (e) => {
    if (e.target.dataset.delPunch) remove("punches", e.target.dataset.delPunch);
  });
  const saveSettings = async () => {
    const targetMin = Math.max(60, parseInt($("set-target").value, 10) || 480);
    const lunchMin = Math.max(0, parseInt($("set-lunch").value, 10) || 0);
    if (targetMin === state.settings.targetMin && lunchMin === state.settings.lunchMin) return;
    await commitObject("settings", { targetMin, lunchMin });
  };
  $("set-target").addEventListener("change", saveSettings);
  $("set-lunch").addEventListener("change", saveSettings);

  $("note-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await commit("notes", {
      id: $("note-id").value || newId(),
      title: $("note-title").value.trim(),
      body: $("note-body").value
    });
    resetNoteForm();
    toast("Nota salva", "ok");
  });
  $("note-cancel").addEventListener("click", resetNoteForm);
  $("note-list").addEventListener("click", (e) => {
    const editId = e.target.dataset.editNote;
    const delId = e.target.dataset.delNote;
    if (editId) {
      const n = state.notes.find((x) => x.id === editId);
      $("note-id").value = n.id;
      $("note-title").value = n.title;
      $("note-body").value = n.body;
      $("note-title").scrollIntoView({ behavior: "smooth", block: "center" });
      $("note-title").focus();
    }
    if (delId) remove("notes", delId);
  });

  $("pad-text").addEventListener("input", () => { padDirty = true; });
  $("pad-update").addEventListener("click", async () => {
    await commitObject("pad", { text: $("pad-text").value });
    padDirty = false;
    $("pad-sync").textContent = P2P.ready()
      ? "enviado para as outras máquinas"
      : "salvo; será enviado quando as máquinas conectarem";
    toast("Bloco atualizado", "ok");
  });

  $("fav-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    let url;
    try { url = new URL($("fav-url").value.trim()).href; } catch { toast("URL inválida", "error"); return; }
    await commit("favorites", { id: newId(), title: $("fav-title").value.trim(), url });
    e.target.reset();
  });
  $("fav-list").addEventListener("click", (e) => {
    if (e.target.dataset.delFav) remove("favorites", e.target.dataset.delFav);
  });

  $("cal-connect").addEventListener("click", async () => {
    try {
      await Calendar.connect();
      await loadCalendar();
      toast("Calendário conectado", "ok");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("p2p-host").addEventListener("click", async () => {
    try {
      $("p2p-out").value = await P2P.createOffer($("p2p-pass").value);
      $("p2p-state").textContent = "Código gerado. Leve à outra máquina e cole a resposta dela aqui.";
      setDot("connecting");
    } catch (err) {
      toast(err.message, "error");
    }
  });
  $("p2p-copy").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("p2p-out").value);
    toast("Código copiado", "ok");
  });
  $("p2p-apply").addEventListener("click", async () => {
    try {
      const answer = await P2P.applyCode($("p2p-in").value.trim(), $("p2p-pass").value);
      if (answer) {
        $("p2p-out").value = answer;
        $("p2p-state").textContent = "Resposta gerada. Leve de volta à outra máquina e cole em Código recebido.";
      } else {
        $("p2p-state").textContent = "Conectando...";
      }
      setDot("connecting");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("file-input").addEventListener("change", async (e) => {
    for (const f of [...e.target.files]) await sendOne(f, f.name);
    e.target.value = "";
  });
  $("folder-input").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    if (!P2P.ready()) {
      toast("Conecte as máquinas antes de enviar.", "error");
      e.target.value = "";
      return;
    }
    const root = files[0].webkitRelativePath.split("/")[0];
    setProgress(`Compactando ${root}...`, 0);
    const zip = await buildZip(files.map((f) => ({ path: f.webkitRelativePath, blob: f })));
    await sendOne(zip, `${root}.zip`);
    e.target.value = "";
  });

  bindDropZone();
}

function resetNoteForm() {
  $("note-id").value = "";
  $("note-form").reset();
}

// ---------- P2P ----------
const P2P_LABELS = {
  connected: "Conectado — criptografado de ponta a ponta",
  connecting: "Conectando...",
  closed: "Desconectado",
  disconnected: "Desconectado",
  failed: "Falhou",
  "wrong-pass": "Senha de pareamento diferente nas duas máquinas"
};

P2P.on({
  onStatus(s) {
    $("p2p-state").textContent = P2P_LABELS[s] || s;
    if (s === "connected") {
      setDot("connected");
      P2P.sendState(state);
      toast("Máquinas conectadas", "ok");
    } else if (s === "wrong-pass" || s === "failed") {
      setDot("error");
    } else if (s === "closed" || s === "disconnected") {
      setDot("");
    } else {
      setDot("connecting");
    }
  },
  async onState(remote) {
    const before = state.pad.updatedAt;
    state = Store.merge(state, remote);
    await Store.save(state);
    render();
    if (state.pad.updatedAt !== before) {
      padDirty = false;
      toast("Bloco compartilhado atualizado pela outra máquina", "ok");
    }
  },
  onFile(name, blob) {
    addReceived(name, blob);
    toast(`Recebido: ${name}`, "ok");
    $("progress-wrap").hidden = true;
  },
  onProgress(kind, name, p) {
    if (kind === "recv") setProgress(`Recebendo ${name} · ${Math.round(p * 100)}%`, p);
  }
});

// ---------- Inicialização ----------
(async function init() {
  $("cal-redirect").textContent = "Redirect URI: " + Calendar.redirectUrl();
  tickClock();
  setInterval(tickClock, 15000);
  $("punch-time").value = nowHHMM();

  await startLock();
  state = await Store.load();
  bindEvents();
  render();
  loadCalendar();
  setStatus("pronto");
})();
