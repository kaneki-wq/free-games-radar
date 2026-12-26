let allDeals = [];
let currentFilter = "all";

const dealsGrid = document.getElementById("dealsGrid");
const emptyState = document.getElementById("emptyState");
const activeCountEl = document.getElementById("activeCount");
const updatedAtEl = document.getElementById("updatedAt");
const searchInput = document.getElementById("searchInput");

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

  const diff = new Date(deal.end_date).getTime() - now;
  if (diff <= 0) return "Акция завершается";
  return "Осталось: " + formatDuration(diff);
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

function createBadge(text, className) {
  const span = document.createElement("span");
  span.className = `badge ${className}`;
  span.textContent = text;
  return span;
}

function renderDeals() {
  const query = searchInput.value.trim().toLowerCase();

  const filtered = allDeals
    .filter((deal) => {
      if (currentFilter === "epic" && deal.store !== "epic") return false;
      if (currentFilter === "steam" && deal.store !== "steam") return false;
      if (currentFilter === "hidden" && !deal.hidden) return false;
      if (currentFilter === "upcoming" && deal.status !== "upcoming") return false;
      if (currentFilter === "all" && deal.status === "upcoming") return false;

      if (query && !deal.title.toLowerCase().includes(query)) return false;
      return true;
    })
    .sort((a, b) => {
      // Сначала официальные активные, потом скрытые, потом будущие
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      if (a.hidden !== b.hidden) return a.hidden ? 1 : -1;
      return 0;
    });

  dealsGrid.innerHTML = "";

  if (filtered.length === 0) {
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  for (const deal of filtered) {
    const card = document.createElement("article");
    card.className = "card";

    // Верх с обложкой и бейджами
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

    if (deal.hidden) {
      badges.appendChild(createBadge("Скрытая раздача", "badge-hidden"));
    } else if (deal.status === "upcoming") {
      badges.appendChild(createBadge("Скоро", "badge-upcoming"));
    }

    thumb.appendChild(badges);
    card.appendChild(thumb);

    // Тело карточки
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

    const btn = document.createElement("a");
    btn.className =
      deal.status === "upcoming" ? "btn-claim upcoming" : "btn-claim";
    btn.href = safeUrl(deal.url);
    btn.target = "_blank";
    btn.rel = "noopener noreferrer";
    btn.textContent =
      deal.status === "upcoming" ? "Открыть страницу игры" : "Забрать бесплатно";

    body.appendChild(title);
    body.appendChild(desc);
    body.appendChild(meta);
    body.appendChild(btn);
    card.appendChild(body);

    dealsGrid.appendChild(card);
  }
}

async function loadDeals() {
  try {
    const resp = await fetch(`data/deals.json?t=${Date.now()}`);
    if (!resp.ok) throw new Error("Не удалось загрузить deals.json");
    const data = await resp.json();

    allDeals = Array.isArray(data.deals) ? data.deals : [];
    activeCountEl.textContent =
      data.count_active ??
      allDeals.filter((d) => d.status === "active").length;
    updatedAtEl.textContent = formatUpdatedAt(data.updated_at);

    renderDeals();
  } catch (err) {
    updatedAtEl.textContent = "Ошибка загрузки данных";
    emptyState.classList.remove("hidden");
    console.error(err);
  }
}

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".filter-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderDeals();
  });
});

searchInput.addEventListener("input", renderDeals);

loadDeals();
setInterval(renderDeals, 60000);