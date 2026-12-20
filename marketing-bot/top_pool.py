"""Read the dashboard pool registry and build factual rolling-24h top-pool posts."""
import datetime as dt
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import re
import urllib.request
import urllib.parse
import urllib.error
import time

ROOT = Path(__file__).resolve().parent.parent
MINT = "ASTYqeaoK83Zs1pTFEXZUB6BM8cG8YLTsN852NUkt7ZR"
ADDRESS = r"[1-9A-HJ-NP-Za-km-z]{32,44}"
SYMBOL = r"[A-Za-z0-9]{1,16}"
HEADER = "🟣 Today's Top Pool"
ADVANCE_HEADER = "🟣 Top Pool Snapshot"
MIN_FEES = Decimal("1.00")

def registry():
    html = (ROOT / "Dashboard.html").read_text(encoding="utf-8")
    match = re.search(r"\bconst\s+POOLS\s*=\s*(\[[\s\S]*?\])\s*;", html)
    if not match:
        raise ValueError("Dashboard pool registry not found")
    rows = json.loads(match.group(1), parse_float=Decimal, parse_int=Decimal)
    result = {}
    for address, label, rate in rows:
        if not re.fullmatch(ADDRESS, address) or not label.startswith("ASTY/") or not 0 < rate <= 100 or address in result:
            raise ValueError("Invalid or duplicate dashboard pool definition")
        result[address] = (label.split("/", 1)[1].lstrip("$"), rate)
    if not result:
        raise ValueError("Empty pool registry")
    return result

def decimal(value):
    result = Decimal(str(value))
    if not result.is_finite() or result < 0:
        raise ValueError("Invalid market number")
    return result

def optional_decimal(value):
    try:
        return decimal(value)
    except (InvalidOperation, ValueError, TypeError):
        return None

def mint(item, side):
    value = item["relationships"][side]["data"]["id"]
    if not isinstance(value, str) or not value.startswith("solana_"):
        raise ValueError("Invalid token relation")
    address = value[len("solana_"):]
    if not re.fullmatch(ADDRESS, address):
        raise ValueError("Invalid token mint")
    return address

def row(item, config):
    attrs = item["attributes"]
    address = attrs["address"]
    symbol, rate = config[address]
    base, quote = mint(item, "base_token"), mint(item, "quote_token")
    if (base == MINT) == (quote == MINT):
        raise ValueError("Unexpected token pair")
    counter = quote if base == MINT else base
    liquidity = optional_decimal(attrs.get("reserve_in_usd"))
    volume_value = attrs.get("volume_usd", {}).get("h24") if isinstance(attrs.get("volume_usd"), dict) else None
    # A confirmed zero-liquidity pool cannot be ranked as active. Do not invent volume for active pools.
    volume = optional_decimal(volume_value)
    fees = volume * rate / 100 if volume is not None else None
    return {"address": address, "symbol": symbol, "mint": counter, "rate": rate,
            "liquidity": liquidity, "volume": volume, "fees": fees}

def fetch_json(req, batch):
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=15) as response:
                return json.load(response)
        except urllib.error.HTTPError as err:
            print(f"GeckoTerminal batch {batch}: HTTP {err.code} (attempt {attempt+1}/2).")
            if attempt == 0 and (err.code == 429 or 500 <= err.code < 600):
                time.sleep(8)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as err:
            print(f"GeckoTerminal batch {batch}: {type(err).__name__} (attempt {attempt+1}/2).")
            if attempt == 0:
                time.sleep(3)
                continue
            raise
    raise RuntimeError("Unexpected retry exhaustion")

def fetch(config):
    addresses = list(config)
    items, symbols = {}, {}
    for start in range(0, len(addresses), 25):
        chunk = addresses[start:start+25]
        url = ("https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/"
               + urllib.parse.quote(",".join(chunk), safe="")
               + "?include=base_token,quote_token&include_volume_breakdown=false&include_composition=false")
        req = urllib.request.Request(url, headers={"Accept": "application/json;version=20230203",
                                                   "Cache-Control": "no-cache", "User-Agent": "ArbStrategy-Marketing/1.5"})
        batch = start // 25 + 1
        payload = fetch_json(req, batch)
        if not isinstance(payload.get("data"), list):
            raise ValueError(f"GeckoTerminal batch {batch}: invalid data list")
        print(f"GeckoTerminal batch {batch}: {len(payload['data'])}/{len(chunk)} pools returned.")
        for item in payload["data"]:
            address = item.get("attributes", {}).get("address")
            if address not in chunk or address in items:
                raise ValueError(f"GeckoTerminal batch {batch}: unexpected or duplicate pool")
            try:
                items[address] = row(item, config)
            except (ValueError, KeyError, TypeError, AttributeError, InvalidOperation) as err:
                print(f"GeckoTerminal invalid pool {address}: {type(err).__name__}: {str(err)[:160]}.")
                # Continue collecting diagnostics; completeness check still prevents an incomplete ranking.
                continue
        for token in payload.get("included", []):
            if token.get("type") == "token" and token.get("id", "").startswith("solana_"):
                symbol = token.get("attributes", {}).get("symbol")
                if isinstance(symbol, str):
                    symbols[token["id"][len("solana_"):]] = symbol.strip().lstrip("$")
    # Retry missing values with the individual pool endpoint. Keep unknowns unknown.
    unresolved = [a for a in config if a not in items or
                  (items[a]["liquidity"] != 0 and (items[a]["liquidity"] is None or items[a]["fees"] is None))]
    for address in unresolved[:5]:
        try:
            url = ("https://api.geckoterminal.com/api/v2/networks/solana/pools/" + address
                   + "?include=base_token,quote_token")
            req = urllib.request.Request(url, headers={"Accept": "application/json;version=20230203",
                                                       "User-Agent": "ArbStrategy-Marketing/1.6"})
            payload = fetch_json(req, "single")
            item = payload["data"]
            if item["attributes"]["address"] != address:
                raise ValueError("Unexpected single-pool address")
            fresh = row(item, config)
            items[address] = fresh
            for token in payload.get("included", []):
                if token.get("type") == "token" and token.get("id", "").startswith("solana_"):
                    symbol = token.get("attributes", {}).get("symbol")
                    if isinstance(symbol, str):
                        symbols[token["id"][len("solana_"):]] = symbol.strip().lstrip("$")
            print(f"Single pool {address}: liquidity known={fresh['liquidity'] is not None}, volume known={fresh['volume'] is not None}.")
        except (OSError, ValueError, TypeError, KeyError, AttributeError, InvalidOperation) as err:
            print(f"Single pool {address}: {type(err).__name__}; unknown values retained.")
    return items, symbols

def select_fees(config, items, symbols):
    if set(items) != set(config):
        print(f"Top pool skipped: complete coverage required ({len(items)}/{len(config)} pools).")
        return None
    active = [p for p in items.values() if p["liquidity"] is not None and p["liquidity"] > 0 and p["fees"] is not None]
    if not active:
        return None
    ranked = sorted(active, key=lambda p: (p["fees"], p["liquidity"]), reverse=True)
    winner = ranked[0]
    if winner["fees"] < MIN_FEES:
        print("Top pool skipped: estimated fees below the editorial minimum.")
        return None
    if len(ranked) > 1 and ranked[1]["fees"] == winner["fees"]:
        print("Top pool skipped: tied first place.")
        return None
    # Every other pool must be provably unable to beat the winner:
    # known inactive, or known estimated fees strictly below the winner.
    # A missing reserve alone does not affect that upper bound.
    for p in items.values():
        if p["address"] == winner["address"] or p["liquidity"] == 0:
            continue
        if p["fees"] is None or p["fees"] >= winner["fees"]:
            print("Top pool skipped: unresolved competitor could match or exceed winner.")
            return None
    symbol = symbols.get(winner["mint"])
    if not symbol or not re.fullmatch(SYMBOL, symbol) or symbol.upper() != winner["symbol"].upper():
        print("Top pool skipped: counter-token symbol not verified against registry.")
        return None
    return dict(winner, symbol=symbol.upper(), metric="fees")

def select(config, items, symbols):
    winner = select_fees(config, items, symbols)
    if winner is not None:
        return winner
    if set(items) != set(config) or any(p["liquidity"] is None for p in items.values()):
        return None
    if not any(p["liquidity"] > 0 and p["fees"] is None for p in items.values()):
        return None
    ranked = sorted(items.values(), key=lambda p: p["liquidity"], reverse=True)
    if not ranked or ranked[0]["liquidity"] <= 0:
        return None
    if len(ranked) > 1 and ranked[0]["liquidity"] == ranked[1]["liquidity"]:
        return None
    winner = ranked[0]
    symbol = symbols.get(winner["mint"])
    if not symbol or not re.fullmatch(SYMBOL, symbol) or symbol.upper() != winner["symbol"].upper():
        return None
    print("Fee ranking unavailable; complete liquidity ranking verified instead.")
    return dict(winner, symbol=symbol.upper(), metric="liquidity")

def rate_text(rate):
    return format(rate.normalize(), "f")

def render(winner, stamp):
    metric = ("Leading by estimated pool fees over the last 24h." if winner["metric"] == "fees"
              else "Leading by current USD pool liquidity.")
    return (f"{HEADER}\n\n$ASTY / \u0024{winner['symbol']} ({rate_text(winner['rate'])}% pool fee)\n\n"
            f"{metric} Explore our dashboard.\n\n"
            f"Snapshot: {stamp:%Y-%m-%d %H:%M} UTC\n\n#SOL #DeFi")

def dated_report(body):
    """Convert a verified report to past-tense, suitable for pre-scheduling."""
    return (body.replace(HEADER, ADVANCE_HEADER, 1)
            .replace("Leading by estimated pool fees over the last 24h.", "Led by estimated pool fees (24h).")
            .replace("Leading by current USD pool liquidity.", "Led by USD pool liquidity."))

def is_report(text):
    return isinstance(text, str) and text.startswith((HEADER + "\n\n", ADVANCE_HEADER + "\n\n"))

def repeated(winner, stamp, previous):
    pair = f"$ASTY / \u0024{winner['symbol']} ({rate_text(winner['rate'])}% pool fee)"
    for post in previous:
        if not is_report(post):
            continue
        match = re.search(r"Snapshot: (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC", post)
        if not match:
            continue
        old_stamp = dt.datetime.strptime(match.group(1), "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc)
        age = stamp - old_stamp
        if age < dt.timedelta(hours=20):
            return True
        if age <= dt.timedelta(days=3) and pair.casefold() in post.casefold():
            fee = re.search(r"Est\. 24h pool fees: \u0024([\d,.]+)", post)
            if not fee or winner.get("metric") != "fees" or winner["fees"] is None:
                # Compact reports do not publish fee amounts: keep the three-day cooldown.
                return True
            old = decimal(fee.group(1).replace(",", ""))
            # A recurring winner warrants another post only if the estimate changed materially.
            if abs(winner["fees"]-old) < max(Decimal("1"), old * Decimal("0.30")):
                return True
    return False

def get_report(previous):
    try:
        # No AI arithmetic or invented token names: the same inputs and formula as the dashboard.
        start = dt.datetime.now(dt.timezone.utc)
        config = registry()
        items, symbols = fetch(config)
        stamp = dt.datetime.now(dt.timezone.utc)
        if stamp - start > dt.timedelta(minutes=3):
            print("Top pool skipped: collection took too long.")
            return None
        winner = select(config, items, symbols)
        if not winner:
            return None
        if repeated(winner, stamp, previous):
            print("Top pool skipped: recent report or no material change.")
            return None
        print(f"Top pool verified from {len(items)} dashboard pools (metric: {winner['metric']}).")
        return render(winner, stamp)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, InvalidOperation) as err:
        print(f"Top pool skipped: {type(err).__name__}: {str(err)[:200]}; no ranking asserted.")
        return None

def self_test():
    stamp = dt.datetime(2026, 12, 19, 19, 30, tzinfo=dt.timezone.utc)
    a, b = "one", "two"
    config = {a: ("JUP", Decimal("1")), b: ("SOL", Decimal(".25"))}
    def sample(address, symbol, rate, volume):
        return {"address": address, "symbol": symbol, "mint": address, "rate": Decimal(rate),
                "volume": Decimal(volume), "liquidity": Decimal(1000), "fees": Decimal(rate)*Decimal(volume)/100}
    items = {a: sample(a, "JUP", "1", "2000"), b: sample(b, "SOL", ".25", "3000")}
    symbols = {a: "JUP", b: "SOL"}
    winner = select(config, items, symbols)
    assert winner["symbol"] == "JUP" and winner["fees"] == 20
    post = render(winner, stamp)
    assert "$ASTY / $JUP (1% pool fee)" in post and "Leading by estimated pool fees" in post
    assert "$20.00" not in post
    advance = dated_report(post)
    assert is_report(advance) and "Led by estimated pool fees (24h)." in advance
    assert "Today's Top Pool" not in advance
    assert repeated(winner, stamp, [advance])
    assert repeated(winner, stamp, [post])
    assert repeated(winner, stamp+dt.timedelta(days=1), [post])
    changed = dict(winner, fees=Decimal("27"))
    assert repeated(changed, stamp+dt.timedelta(days=1), [post])
    assert not repeated(changed, stamp+dt.timedelta(days=4), [post])
    unknown_reserve = dict(items[b], liquidity=None)
    assert select(config, {a:items[a], b:unknown_reserve}, symbols)["symbol"] == "JUP"
    assert not select(config, {a:items[a], b:dict(unknown_reserve, fees=None)}, symbols)
    assert not select(config, {a:items[a], b:dict(unknown_reserve, fees=Decimal("25"))}, symbols)
    assert select(config, {a:items[a], b:dict(items[b], liquidity=Decimal(0), fees=None)}, symbols)["symbol"] == "JUP"
    fallback = select(config, {a:items[a], b:dict(items[b], liquidity=Decimal("2000"), fees=None)}, symbols)
    assert fallback["symbol"] == "SOL" and fallback["metric"] == "liquidity"
    assert "Leading by current USD pool liquidity." in render(fallback, stamp)
    assert not select(config, {a:items[a], b:dict(items[b], fees=None)}, symbols)
    assert optional_decimal(None) is None and optional_decimal("") is None and optional_decimal("0") == 0
    assert not select(config, {a:items[a]}, symbols)
    assert not select(config, items, {a:"OTHER",b:"SOL"})
    assert len(registry()) > 0
    print("Top-pool tests passed.")
