const ARCHIVE_STORAGE_KEY = "fgr_owned_archive_v1";
const VIEW_STORAGE_KEY = "fgr_compact_view_v1";

let allDeals = [];
let currentFilter = "all";
let currentSort = "default";
let isCompactView = localStorage.getItem(VIEW_STORAGE_KEY) === "1";
let ownedArchive = loadArchive();

const dealsGrid = document.getElementById("dealsGrid");
const emptyState = document.getElementById("emptyState");
const activeCountEl = document.getElementById("activeCount");
const savingsSumEl = document.getElementById("savingsSum");
const archiveActiveCountEl = document.getElementById("archiveActiveCount");
const updatedAtEl = document.getElementById("updatedAt");
const searchInput = document.getElementById("searchInput");
const sortSelect = document.getElementById("sortSelect");
const viewToggleBtn = document.getElementById("viewToggleBtn");
const copyShareBtn = document.getElementById("copyShareBtn");
const refreshBtn = document.getElementById("refreshBtn");
const archiveTabBtn = document.getElementById("archiveTabBtn");
const archivePanel = document.getElementById("archivePanel");
const archiveSummary = document.getElementById("archiveSummary");
const archiveSavedSection = document.getElementById("archiveSavedSection");
const archiveSavedList = document.getElementById("archiveSavedList");
const archiveAddForm = document.getElementById("archiveAddForm");
const archiveAddInput = document.getElementById("archiveAddInput");
const exportArchiveBtn = document.getElementById("exportArchiveBtn");
const importArchiveBtn = document.getElementById("importArchiveBtn");
const importArchiveFile = document.getElementById("importArchiveFile");

function normalizeTitle(title) {
  return String(title || "")
    .replace(/\(.*?\)/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/g, "");
}

function loadArchive() {
  try {
    const raw = localStorage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.title)
      .map((item) => ({
        key: item.key || normalizeTitle(item.title),
        title: String(item.title).trim(),
        addedAt: item.addedAt || new Date().toISOString(),
      }))
      .filter((item) => item.key.length > 0);
  } catch {
    return [];
  }
}

function saveArchive() {
  localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(ownedArchive));
}

function isOwned(title) {
  const key = normalizeTitle(title);
  return key.length > 0 && ownedArchive.some((item) => item.key === key);
}

function addToArchive(title) {
  const cleanTitle = String(title || "").trim();
  const key = normalizeTitle(cleanTitle);
  if (!key) return false;
  if (ownedArchive.some((item) => item.key === key)) return false;

  ownedArchive.unshift({
    key,
    title: cleanTitle,
    addedAt: new Date().toISOString(),
  });
  saveArchive();
  renderAll();
  return true;
}

function removeFromArchiveByTitle(title) {
  const key = normalizeTitle(title);
  ownedArchive = ownedArchive.filter((item) => item.key !== key);
  saveArchive();
  renderAll();
}

function removeFromArchiveByKey(key) {
  ownedArchive = ownedArchive.filter((item) => item.key !== key);
  saveArchive();
  renderAll();
}

function stripHtml(text) {
  if (!text) return "";
  const tmp = document.createElement("div");
  tmp.innerHTML = text;
  return (tmp.textContent || tmp.innerText || "").trim();
}

function safeUrl(url) {
  if (!url) return "#";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.href
      : "#";
  } catch {
    return "#";
  }
}

function formatUpdatedAt(isoString) {
  if (!isoString) return "Ещё не обновлялось";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Недавно";
  return (
    "Обновлено: " +
    date.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
  );
}

function getRemainingMs(deal) {
  if (!deal.end_date) return Infinity;
  return new Date(deal.end_date).getTime() - Date.now();
}

function isUrgent(deal) {
  if (deal.status !== "active" || !deal.end_date) return false;
  const ms = getRemainingMs(deal);
  return ms > 0 && ms <= 24 * 60 * 60 * 1000;
}

function formatDuration(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days} д. ${hours} ч.`;
  if (hours > 0) return `${hours} ч. ${minutes} мин.`;
  return `${minutes} мин.`;
}

function formatCountdown(deal) {
  const now = Date.now();

  if (deal.status === "upcoming" && deal.start_date) {
    const diff = new Date(deal.start_date).getTime() - now;
    if (diff <= 0) return "Старт уже скоро";
    return "Старт через: " + formatDuration(diff);
  }

  if (!deal.end_date) {
    return "Пока действует акция";
  }

  const diff = getRemainingMs(deal);
  if (diff <= 0) return "Акция завершается";
  return "Осталось: " + formatDuration(diff);
}

function createBadge(text, className) {
  const span = document.createElement("span");
  span.className = `badge ${className}`;
  span.textContent = text;
  return span;
}

function applySort(deals) {
  const list = [...deals];
  if (currentSort === "ending") {
    return list.sort((a, b) => getRemainingMs(a) - getRemainingMs(b));
  }
  if (currentSort === "price") {
    return list.sort((a, b) => (b.price_value || 0) - (a.price_value || 0));
  }
  if (currentSort === "rating") {
    return list.sort((a, b) => (b.rating || -1) - (a.rating || -1));
  }
  return list.sort((a, b) => {
    if (a.hidden !== b.hidden) return a.hidden ? 1 : -1;
    return (b.price_value || 0) - (a.price_value || 0);
  });
}

function buildDealCard(deal, inArchiveMode) {
  const urgent = isUrgent(deal);
  const card = document.createElement("article");
  card.className = urgent ? "card urgent" : "card";

  const thumb = document.createElement("div");
  thumb.className = "thumb";

  if (deal.image) {
    const img = document.createElement("img");
    img.src = safeUrl(deal.image);
    img.alt = deal.title;
    img.loading = "lazy";
    img.onerror = () => img.remove();
    thumb.appendChild(img);
  }

  const badges = document.createElement("div");
  badges.className = "badges";

  badges.appendChild(
    createBadge(
      deal.store === "epic" ? "Epic Games" : "Steam",
      deal.store === "epic" ? "badge-epic" : "badge-steam"
    )
  );

  if (deal.rating) {
    badges.appendChild(createBadge(`⭐ ${deal.rating}%`, "badge-rating"));
  }

  if (inArchiveMode) {
    badges.appendChild(createBadge("Раздаётся (уже есть)", "badge-owned"));
  } else if (urgent) {
    badges.appendChild(createBadge("🔥 <24 ч.", "badge-urgent"));
  } else if (deal.is_key_giveaway) {
    badges.appendChild(createBadge("Ключ на сайте", "badge-key"));
  } else if (deal.hidden) {
    badges.appendChild(createBadge("Скрытая в магазине", "badge-hidden"));
  } else if (deal.status === "upcoming") {
    badges.appendChild(createBadge("Скоро", "badge-upcoming"));
  }

  thumb.appendChild(badges);
  card.appendChild(thumb);

  const body = document.createElement("div");
  body.className = "card-body";

  const title = document.createElement("h2");
  title.className = "card-title";
  title.textContent = deal.title;

  const desc = document.createElement("p");
  desc.className = "card-desc";
  const cleanDesc = stripHtml(deal.description);
  desc.textContent = cleanDesc || "Временная раздача игры со скидкой 100%.";

  const meta = document.createElement("div");
  meta.className = "meta";

  const prices = document.createElement("div");
  const oldPrice = document.createElement("span");
  oldPrice.className = "price-old";
  oldPrice.textContent = deal.original_price || "";

  const freePrice = document.createElement("span");
  freePrice.className = "price-free";
  freePrice.textContent = "-100% БЕСПЛАТНО";

  prices.appendChild(oldPrice);
  prices.appendChild(freePrice);

  const timer = document.createElement("div");
  timer.className = "timer";
  timer.textContent = formatCountdown(deal);

  meta.appendChild(prices);
  meta.appendChild(timer);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const btn = document.createElement("a");
  btn.className =
    deal.status === "upcoming" ? "btn-claim upcoming" : "btn-claim";
  btn.href = safeUrl(deal.url);
  btn.target = "_blank";
  btn.rel = "noopener noreferrer";
  btn.textContent =
    deal.status === "upcoming"
      ? "Открыть страницу"
      : deal.is_key_giveaway
      ? "Открыть раздачу ключа"
      : "Забрать бесплатно";

  const archiveBtn = document.createElement("button");
  archiveBtn.type = "button";
  if (inArchiveMode) {
    archiveBtn.className = "btn-archive restore";
    archiveBtn.textContent = "↩ Вернуть на главную";
    archiveBtn.addEventListener("click", () =>
      removeFromArchiveByTitle(deal.title)
    );
  } else {
    archiveBtn.className = "btn-archive";
    archiveBtn.textContent = "✓ Уже есть (скрыть)";
    archiveBtn.addEventListener("click", () => addToArchive(deal.title));
  }

  actions.appendChild(btn);
  actions.appendChild(archiveBtn);

  body.appendChild(title);
  body.appendChild(desc);
  body.appendChild(meta);
  body.appendChild(actions);
  card.appendChild(body);

  return card;
}

function renderCounters() {
  const newMainDeals = allDeals.filter(
    (d) => d.status === "active" && !d.is_key_giveaway && !isOwned(d.title)
  );
  const ownedNowActive = allDeals.filter(
    (d) => d.status === "active" && isOwned(d.title)
  );

  const totalSavings = newMainDeals.reduce(
    (sum, d) => sum + (Number(d.price_value) || 0),
    0
  );

  activeCountEl.textContent = String(newMainDeals.length);
  savingsSumEl.textContent = `~$${totalSavings.toFixed(2)}`;
  archiveActiveCountEl.textContent = String(ownedNowActive.length);
  archiveTabBtn.textContent = `📦 Архив (${ownedNowActive.length} сейчас • ${ownedArchive.length})`;
  archiveSummary.textContent = `Сейчас бесплатно раздаётся игр из твоего архива: ${ownedNowActive.length}. Всего в архиве: ${ownedArchive.length}.`;

  return { newMainDeals, ownedNowActive };
}

function syncViewMode() {
  dealsGrid.classList.toggle("compact", isCompactView);
  viewToggleBtn.textContent = isCompactView ? "▦ Карточки" : "☰ Компактно";
}

function renderAll() {
  syncViewMode();
  const query = searchInput.value.trim().toLowerCase();
  const { ownedNowActive } = renderCounters();
  const isArchiveView = currentFilter === "archive";

  archivePanel.classList.toggle("hidden", !isArchiveView);
  dealsGrid.innerHTML = "";

  if (isArchiveView) {
    const activeMatched = applySort(
      ownedNowActive.filter(
        (d) => !query || d.title.toLowerCase().includes(query)
      )
    );

    for (const deal of activeMatched) {
      dealsGrid.appendChild(buildDealCard(deal, true));
    }

    const activeKeys = new Set(ownedNowActive.map((d) => normalizeTitle(d.title)));
    const inactiveSaved = ownedArchive.filter(
      (item) =>
        !activeKeys.has(item.key) &&
        (!query || item.title.toLowerCase().includes(query))
    );

    archiveSavedList.innerHTML = "";
    archiveSavedSection.classList.toggle("hidden", inactiveSaved.length === 0);

    for (const item of inactiveSaved) {
      const chip = document.createElement("div");
      chip.className = "saved-chip";

      const label = document.createElement("span");
      label.textContent = item.title;

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "chip-remove";
      rm.title = "Удалить из архива";
      rm.textContent = "×";
      rm.addEventListener("click", () => removeFromArchiveByKey(item.key));

      chip.appendChild(label);
      chip.appendChild(rm);
      archiveSavedList.appendChild(chip);
    }

    const totalShown = activeMatched.length + inactiveSaved.length;
    emptyState.classList.toggle("hidden", totalShown > 0);
    emptyState.textContent =
      ownedArchive.length === 0
        ? "Твой архив пока пуст. Нажми «Уже есть» на любой игре или добавь её вручную выше."
        : "По твоему запросу в архиве ничего не найдено.";
    return;
  }

  archiveSavedSection.classList.add("hidden");

  const filtered = applySort(
    allDeals.filter((deal) => {
      if (isOwned(deal.title)) return false;

      if (currentFilter === "all") {
        if (deal.status !== "active" || deal.is_key_giveaway) return false;
      } else if (currentFilter === "epic") {
        if (deal.status !== "active" || deal.store !== "epic" || deal.is_key_giveaway)
          return false;
      } else if (currentFilter === "steam") {
        if (deal.status !== "active" || deal.store !== "steam" || deal.is_key_giveaway)
          return false;
      } else if (currentFilter === "hidden") {
        if (deal.status !== "active" || !deal.hidden || deal.is_key_giveaway)
          return false;
      } else if (currentFilter === "keys") {
        if (deal.status !== "active" || !deal.is_key_giveaway) return false;
      } else if (currentFilter === "upcoming") {
        if (deal.status !== "upcoming") return false;
      }

      if (query && !deal.title.toLowerCase().includes(query)) return false;
      return true;
    })
  );

  for (const deal of filtered) {
    dealsGrid.appendChild(buildDealCard(deal, false));
  }

  emptyState.textContent =
    "По выбранному фильтру сейчас нет игр. Попробуй переключить вкладку или зайди после 21:05!";
  emptyState.classList.toggle("hidden", filtered.length > 0);
}

async function loadDeals(isManual = false) {
  if (isManual && refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = "⏳ Обновляю...";
  }

  try {
    const resp = await fetch(`data/deals.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!resp.ok) throw new Error("Не удалось загрузить deals.json");
    const data = await resp.json();

    allDeals = Array.isArray(data.deals) ? data.deals : [];
    updatedAtEl.textContent = formatUpdatedAt(data.updated_at);
    renderAll();

    if (isManual && refreshBtn) {
      refreshBtn.textContent = "✅ Обновлено!";
      setTimeout(() => {
        refreshBtn.textContent = "🔄 Обновить";
        refreshBtn.disabled = false;
      }, 1500);
    }
  } catch (err) {
    updatedAtEl.textContent = "Ошибка загрузки данных";
    renderAll();
    console.error(err);
    if (isManual && refreshBtn) {
      refreshBtn.textContent = "❌ Ошибка";
      setTimeout(() => {
        refreshBtn.textContent = "🔄 Обновить";
        refreshBtn.disabled = false;
      }, 1500);
    }
  }
}

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".filter-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderAll();
  });
});

searchInput.addEventListener("input", renderAll);

sortSelect.addEventListener("change", (e) => {
  currentSort = e.target.value;
  renderAll();
});

viewToggleBtn.addEventListener("click", () => {
  isCompactView = !isCompactView;
  localStorage.setItem(VIEW_STORAGE_KEY, isCompactView ? "1" : "0");
  renderAll();
});

copyShareBtn.addEventListener("click", async () => {
  const mainDeals = allDeals.filter(
    (d) => d.status === "active" && !d.is_key_giveaway && !isOwned(d.title)
  );
  if (mainDeals.length === 0) {
    alert("На главной сейчас нет активных раздач для копирования.");
    return;
  }

  const lines = mainDeals.map(
    (d) =>
      `• ${d.title} (${d.store === "epic" ? "Epic" : "Steam"}, обычно ${d.original_price}) — ${d.url}`
  );
  const text = `🎮 Бесплатные игры со 100% скидкой прямо сейчас:\n${lines.join("\n")}`;

  try {
    await navigator.clipboard.writeText(text);
    const oldText = copyShareBtn.textContent;
    copyShareBtn.textContent = "✅ Скопировано!";
    setTimeout(() => {
      copyShareBtn.textContent = oldText;
    }, 2000);
  } catch {
    alert(text);
  }
});

archiveAddForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = archiveAddInput.value.trim();
  if (!title) return;
  addToArchive(title);
  archiveAddInput.value = "";
});

exportArchiveBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(ownedArchive, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "free-games-archive.json";
  a.click();
  URL.revokeObjectURL(url);
});

importArchiveBtn.addEventListener("click", () => {
  importArchiveFile.click();
});

importArchiveFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error("Неверный формат файла");

    let added = 0;
    for (const entry of parsed) {
      const title = typeof entry === "string" ? entry : entry?.title;
      const key = normalizeTitle(title);
      if (key && !ownedArchive.some((x) => x.key === key)) {
        ownedArchive.push({
          key,
          title: String(title).trim(),
          addedAt: entry?.addedAt || new Date().toISOString(),
        });
        added++;
      }
    }
    saveArchive();
    renderAll();
    alert(`Импортировано новых игр в архив: ${added}`);
  } catch {
    alert("Не удалось прочитать файл. Нужен JSON, сохранённый через Экспорт.");
  } finally {
    importArchiveFile.value = "";
  }
});
refreshBtn.addEventListener("click", () => loadDeals(true));
loadDeals();
setInterval(renderAll, 60000);