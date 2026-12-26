import json
import os
import re
from datetime import datetime, timezone
import requests

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; FreeDealsRadar/1.0)"
}
TIMEOUT = 20


def normalize_title(title: str) -> str:
    clean = re.sub(r"\(.*?\)", "", title).lower()
    return re.sub(r"[^a-z0-9а-яё]+", "", clean)


def parse_iso(date_str: str | None) -> datetime | None:
    if not date_str:
        return None
    return datetime.fromisoformat(date_str.replace("Z", "+00:00"))


def pick_epic_image(game: dict) -> str:
    priority = [
        "OfferImageWide",
        "DieselStoreFrontWide",
        "Thumbnail",
        "DieselGameBoxWide",
    ]
    images = game.get("keyImages") or []
    for p in priority:
        for img in images:
            if img.get("type") == p and img.get("url"):
                return img["url"]
    return images[0].get("url", "") if images else ""


def pick_epic_url(game: dict) -> str:
    mappings = (game.get("catalogNs") or {}).get("mappings") or []
    for m in mappings:
        if m.get("pageSlug"):
            return f"https://store.epicgames.com/ru/p/{m['pageSlug']}"
    offer_mappings = game.get("offerMappings") or []
    for m in offer_mappings:
        if m.get("pageSlug"):
            return f"https://store.epicgames.com/ru/p/{m['pageSlug']}"
    slug = game.get("productSlug") or game.get("urlSlug") or ""
    slug = slug.split("/")[0]
    if slug:
        return f"https://store.epicgames.com/ru/p/{slug}"
    return "https://store.epicgames.com/ru/free-games"


def fetch_epic_official() -> list[dict]:
    url = (
        "https://store-site-backend-static-ipv4.ak.epicgames.com/"
        "freeGamesPromotions?locale=ru&country=KZ&allowCountries=KZ"
    )
    deals = []
    now = datetime.now(timezone.utc)

    resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    resp.raise_for_status()
    elements = (
        resp.json()
        .get("data", {})
        .get("Catalog", {})
        .get("searchStore", {})
        .get("elements", [])
    )

    for game in elements:
        promotions = game.get("promotions") or {}
        total_price = (game.get("price") or {}).get("totalPrice") or {}
        fmt_price = total_price.get("fmtPrice") or {}
        original_price_num = total_price.get("originalPrice", 0)
        discount_price_num = total_price.get("discountPrice", 0)

        # Проверяем активную 100% раздачу
        active_offers = []
        for group in promotions.get("promotionalOffers") or []:
            active_offers.extend(group.get("promotionalOffers") or [])

        matched_active = None
        for offer in active_offers:
            start = parse_iso(offer.get("startDate"))
            end = parse_iso(offer.get("endDate"))
            pct = (offer.get("discountSetting") or {}).get("discountPercentage")
            if start and end and start <= now < end and pct == 0:
                matched_active = offer
                break

        if matched_active and (original_price_num > 0 or discount_price_num == 0):
            deals.append({
                "id": f"epic-{game.get('id')}",
                "title": game.get("title", "Unknown"),
                "store": "epic",
                "status": "active",
                "hidden": False,
                "original_price": fmt_price.get("originalPrice") or "Платная",
                "discount_percent": 100,
                "image": pick_epic_image(game),
                "url": pick_epic_url(game),
                "end_date": matched_active.get("endDate"),
                "description": (game.get("description") or "")[:180],
                "source": "Epic Official",
            })
            continue

        # Проверяем будущие раздачи ("Скоро")
        upcoming_offers = []
        for group in promotions.get("upcomingPromotionalOffers") or []:
            upcoming_offers.extend(group.get("promotionalOffers") or [])

        for offer in upcoming_offers:
            pct = (offer.get("discountSetting") or {}).get("discountPercentage")
            start = parse_iso(offer.get("startDate"))
            if start and start > now and pct == 0:
                deals.append({
                    "id": f"epic-up-{game.get('id')}",
                    "title": game.get("title", "Unknown"),
                    "store": "epic",
                    "status": "upcoming",
                    "hidden": False,
                    "original_price": fmt_price.get("originalPrice") or "Платная",
                    "discount_percent": 100,
                    "image": pick_epic_image(game),
                    "url": pick_epic_url(game),
                    "start_date": offer.get("startDate"),
                    "end_date": offer.get("endDate"),
                    "description": (game.get("description") or "")[:180],
                    "source": "Epic Official",
                })
                break

    return deals


def fetch_steam_100_percent() -> list[dict]:
    search_url = "https://store.steampowered.com/search/results/"
    params = {
        "query": "",
        "specials": 1,
        "maxprice": "free",
        "category1": 998,  # только игры
        "infinite": 1,
        "start": 0,
        "count": 40,
    }
    deals = []

    resp = requests.get(search_url, params=params, headers=HEADERS, timeout=TIMEOUT)
    resp.raise_for_status()
    html = resp.json().get("results_html", "")
    appids = list(dict.fromkeys(re.findall(r'data-ds-appid="(\d+)"', html)))[:30]

    for appid in appids:
        try:
            detail_url = "https://store.steampowered.com/api/appdetails"
            r = requests.get(
                detail_url,
                params={"appids": appid, "cc": "kz", "l": "russian"},
                headers=HEADERS,
                timeout=TIMEOUT,
            )
            r.raise_for_status()
            payload = r.json().get(appid, {})
            if not payload.get("success"):
                continue

            info = payload.get("data") or {}
            if info.get("type") != "game" or info.get("is_free"):
                continue

            price = info.get("price_overview") or {}
            if price.get("discount_percent") != 100:
                continue

            deals.append({
                "id": f"steam-{appid}",
                "title": info.get("name", f"App {appid}"),
                "store": "steam",
                "status": "active",
                "hidden": False,
                "original_price": price.get("initial_formatted") or "Платная",
                "discount_percent": 100,
                "image": info.get("header_image", ""),
                "url": f"https://store.steampowered.com/app/{appid}/",
                "end_date": None,
                "description": (info.get("short_description") or "")[:180],
                "source": "Steam Store",
            })
        except Exception as exc:
            print(f"Steam app {appid} error: {exc}")

    return deals


def fetch_gamerpower_hidden() -> list[dict]:
    """Ловит скрытые 100% скидки в Epic и Steam, не попавшие в главный промо-блок."""
    url = "https://www.gamerpower.com/api/giveaways?type=game"
    deals = []

    resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    if resp.status_code == 201:  # нет активных
        return deals
    resp.raise_for_status()

    for item in resp.json():
        if item.get("status") != "Active":
            continue
        platforms = (item.get("platforms") or "").lower()
        worth = item.get("worth", "N/A")
        if worth in ("N/A", "$0.00", ""):
            continue

        if "epic games" in platforms:
            store = "epic"
        elif "steam" in platforms:
            store = "steam"
        else:
            continue

        end_date = item.get("end_date")
        if end_date and end_date != "N/A":
            try:
                end_iso = datetime.strptime(end_date, "%Y-%m-%d %H:%M:%S").replace(
                    tzinfo=timezone.utc
                ).isoformat()
            except ValueError:
                end_iso = None
        else:
            end_iso = None

        deals.append({
            "id": f"gp-{item.get('id')}",
            "title": item.get("title", "").replace(" (Epic Games) Giveaway", "").replace(" (Steam) Giveaway", ""),
            "store": store,
            "status": "active",
            "hidden": True,
            "original_price": worth,
            "discount_percent": 100,
            "image": item.get("image") or item.get("thumbnail") or "",
            "url": item.get("open_giveaway_url") or item.get("gamerpower_url"),
            "end_date": end_iso,
            "description": (item.get("description") or "")[:180],
            "source": "Hidden / GamerPower",
        })

    return deals


def main():
    os.makedirs("data", exist_ok=True)
    all_deals = []

    for name, fn in [
        ("Epic Official", fetch_epic_official),
        ("Steam 100%", fetch_steam_100_percent),
        ("GamerPower Hidden", fetch_gamerpower_hidden),
    ]:
        try:
            items = fn()
            print(f"{name}: найдено {len(items)}")
            all_deals.extend(items)
        except Exception as exc:
            print(f"Ошибка источника {name}: {exc}")

    # Дедупликация (официальные карточки в приоритете над скрытыми дублями)
    seen = set()
    unique_deals = []
    for deal in all_deals:
        key = (deal["store"], normalize_title(deal["title"]))
        if key in seen:
            continue
        seen.add(key)
        unique_deals.append(deal)

    output = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count_active": sum(1 for d in unique_deals if d["status"] == "active"),
        "deals": unique_deals,
    }

    with open("data/deals.json", "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"Сохранено всего: {len(unique_deals)} раздач.")


if __name__ == "__main__":
    main()