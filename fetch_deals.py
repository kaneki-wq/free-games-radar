import json
import os
import re
from datetime import datetime, timezone
import requests

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; FreeDealsRadar/1.2)"
}
TIMEOUT = 20

THIRD_PARTY_KEY_HINTS = (
    "alienware",
    "steelseries",
    "gleam",
    "fanatical",
    "indiegala",
    "razer",
    "intel",
    "crucial",
    "lenovo",
    "redeem your",
    "claim your key",
    "cd key",
    "key giveaway",
)


def normalize_title(title: str) -> str:
    clean = re.sub(r"\(.*?\)", "", title).lower()
    return re.sub(r"[^a-z0-9а-яё]+", "", clean)


def parse_iso(date_str: str | None) -> datetime | None:
    if not date_str:
        return None
    return datetime.fromisoformat(date_str.replace("Z", "+00:00"))


def parse_price_number(price_str: str | None) -> float:
    if not price_str:
        return 0.0
    m = re.search(r"(\d+(?:[.,]\d+)?)", price_str.replace(" ", ""))
    if not m:
        return 0.0
    try:
        return float(m.group(1).replace(",", "."))
    except ValueError:
        return 0.0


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
        currency_code = total_price.get("currencyCode", "USD")
        original_price_num = total_price.get("originalPrice", 0)
        discount_price_num = total_price.get("discountPrice", 0)
        orig_str = fmt_price.get("originalPrice") or "Платная"
        price_val = (
            round(original_price_num / 100, 2)
            if currency_code == "USD" and original_price_num
            else parse_price_number(orig_str)
        )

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
                "is_key_giveaway": False,
                "original_price": orig_str,
                "price_value": price_val,
                "rating": None,
                "discount_percent": 100,
                "image": pick_epic_image(game),
                "url": pick_epic_url(game),
                "end_date": matched_active.get("endDate"),
                "description": (game.get("description") or "")[:180],
                "source": "Epic Official",
            })
            continue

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
                    "is_key_giveaway": False,
                    "original_price": orig_str,
                    "price_value": price_val,
                    "rating": None,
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


def fetch_steam_rating(appid: str) -> int | None:
    try:
        r = requests.get(
            f"https://store.steampowered.com/appreviews/{appid}",
            params={"json": 1, "language": "all", "purchase_type": "all", "num_per_page": 0},
            headers=HEADERS,
            timeout=10,
        )
        r.raise_for_status()
        summary = r.json().get("query_summary") or {}
        total = summary.get("total_reviews", 0)
        pos = summary.get("total_positive", 0)
        if total >= 10:
            return round((pos / total) * 100)
    except Exception:
        pass
    return None


def fetch_steam_100_percent() -> list[dict]:
    search_url = "https://store.steampowered.com/search/results/"
    params = {
        "query": "",
        "specials": 1,
        "maxprice": "free",
        "category1": 998,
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

            orig_str = price.get("initial_formatted") or "Платная"
            initial_cents = price.get("initial", 0)
            rating = fetch_steam_rating(appid)

            deals.append({
                "id": f"steam-{appid}",
                "title": info.get("name", f"App {appid}"),
                "store": "steam",
                "status": "active",
                "hidden": False,
                "is_key_giveaway": False,
                "original_price": orig_str,
                "price_value": round(initial_cents / 100, 2) if initial_cents else parse_price_number(orig_str),
                "rating": rating,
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


def extract_direct_store_url(instructions: str, store: str) -> str | None:
    if store == "epic":
        m = re.search(r"https?://store\.epicgames\.com/[^\s\"'<>)]+", instructions)
        return m.group(0) if m else None
    if store == "steam":
        m = re.search(r"https?://store\.steampowered\.com/[^\s\"'<>)]+", instructions)
        return m.group(0) if m else None
    return None


def fetch_gamerpower_hidden() -> list[dict]:
    url = "https://www.gamerpower.com/api/giveaways?type=game"
    deals = []

    resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    if resp.status_code == 201:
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

        raw_title = item.get("title", "")
        clean_title = re.sub(
            r"\s*\((Epic Games|Steam)\)\s*Giveaway\s*$",
            "",
            raw_title,
            flags=re.IGNORECASE,
        ).strip()
        clean_title = re.sub(r"\s*Giveaway\s*$", "", clean_title, flags=re.IGNORECASE).strip()

        instructions = item.get("instructions") or ""
        text_check = f"{raw_title} {instructions}".lower()
        direct_url = extract_direct_store_url(instructions, store)
        has_third_party_hint = any(hint in text_check for hint in THIRD_PARTY_KEY_HINTS)

        is_key_giveaway = has_third_party_hint or not bool(direct_url)
        final_url = (
            direct_url
            if (direct_url and not has_third_party_hint)
            else (item.get("open_giveaway_url") or item.get("gamerpower_url"))
        )

        end_date = item.get("end_date")
        if end_date and end_date != "N/A":
            try:
                end_iso = (
                    datetime.strptime(end_date, "%Y-%m-%d %H:%M:%S")
                    .replace(tzinfo=timezone.utc)
                    .isoformat()
                )
            except ValueError:
                end_iso = None
        else:
            end_iso = None

        deals.append({
            "id": f"gp-{item.get('id')}",
            "title": clean_title,
            "store": store,
            "status": "active",
            "hidden": not is_key_giveaway,
            "is_key_giveaway": is_key_giveaway,
            "original_price": worth,
            "price_value": parse_price_number(worth),
            "rating": None,
            "discount_percent": 100,
            "image": item.get("image") or item.get("thumbnail") or "",
            "url": final_url,
            "end_date": end_iso,
            "description": (item.get("description") or "")[:180],
            "source": "Ключи (сторонний сайт)" if is_key_giveaway else "Скрытая в магазине",
        })

    return deals


def fetch_cheapshark_100_percent() -> list[dict]:
    """Ловит скрытые 100% скидки в Steam (storeID=1) и Epic (storeID=25)."""
    url = "https://www.cheapshark.com/api/1.0/deals"
    params = {
        "storeID": "1,25",
        "upperPrice": 0,
        "onSale": 1,
        "pageSize": 60,
    }
    deals = []

    resp = requests.get(url, params=params, headers=HEADERS, timeout=TIMEOUT)
    resp.raise_for_status()

    for item in resp.json():
        try:
            sale_price = float(item.get("salePrice", 1))
            normal_price = float(item.get("normalPrice", 0))
            savings = float(item.get("savings", 0))
        except (TypeError, ValueError):
            continue

        if sale_price > 0 or normal_price <= 0 or savings < 99:
            continue

        store_id = str(item.get("storeID"))
        store = "steam" if store_id == "1" else "epic"
        steam_app_id = item.get("steamAppID")
        image = (
            f"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{steam_app_id}/header.jpg"
            if steam_app_id
            else (item.get("thumb") or "")
        )

        rating = None
        try:
            sr = int(item.get("steamRatingPercent") or 0)
            ms = int(item.get("metacriticScore") or 0)
            rating = sr if sr > 0 else (ms if ms > 0 else None)
        except (TypeError, ValueError):
            rating = None

        deal_id = item.get("dealID")
        deals.append({
            "id": f"cs-{deal_id}",
            "title": item.get("title", "Unknown"),
            "store": store,
            "status": "active",
            "hidden": True,
            "is_key_giveaway": False,
            "original_price": f"${normal_price:.2f}",
            "price_value": round(normal_price, 2),
            "rating": rating,
            "discount_percent": 100,
            "image": image,
            "url": f"https://www.cheapshark.com/redirect?dealID={deal_id}",
            "end_date": None,
            "description": "Скидка 100% в магазине (найдено через CheapShark).",
            "source": "CheapShark",
        })

    return deals


def main():
    os.makedirs("data", exist_ok=True)
    all_deals = []

    for name, fn in [
        ("Epic Official", fetch_epic_official),
        ("Steam 100%", fetch_steam_100_percent),
        ("GamerPower", fetch_gamerpower_hidden),
        ("CheapShark", fetch_cheapshark_100_percent),
    ]:
        try:
            items = fn()
            print(f"{name}: найдено {len(items)}")
            all_deals.extend(items)
        except Exception as exc:
            print(f"Ошибка источника {name}: {exc}")

    # Сливаем дубли: если официальная карточка без рейтинга, подтягиваем рейтинг из дубля
    by_key = {}
    for deal in all_deals:
        key = (deal["store"], normalize_title(deal["title"]))
        if key not in by_key:
            by_key[key] = deal
        else:
            if by_key[key].get("rating") is None and deal.get("rating") is not None:
                by_key[key]["rating"] = deal["rating"]

    unique_deals = list(by_key.values())

    output = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count_active": sum(
            1 for d in unique_deals if d["status"] == "active" and not d.get("is_key_giveaway")
        ),
        "deals": unique_deals,
    }

    with open("data/deals.json", "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"Сохранено всего: {len(unique_deals)} раздач.")


if __name__ == "__main__":
    main()