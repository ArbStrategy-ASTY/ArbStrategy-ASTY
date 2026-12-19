"""Conservative milestone detection using the existing dashboard snapshot."""
import datetime as dt
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parent.parent
MINT = "ASTYqeaoK83Zs1pTFEXZUB6BM8cG8YLTsN852NUkt7ZR"
INITIAL = Decimal("10000000")
RESERVE_STEP = Decimal("100000")
FILE = "lp-reserve.json"

def snapshot(data):
    if data.get("success") is not True or data.get("token") != MINT or data.get("supplyDecimals") != 9:
        return None
    try:
        stamp = dt.datetime.fromisoformat(data["updatedAtIso"].replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            return None
        supply = Decimal(str(data["currentSupply"]))
        if not supply.is_finite() or not 0 < supply <= INITIAL:
            return None
        reserve = None
        if data.get("resolved") == data.get("total") == 5:
            value = Decimal(str(data["amount"]))
            if value.is_finite() and 0 <= value <= supply:
                reserve = value
        return {"stamp": stamp, "burn": (INITIAL - supply) * 100 / INITIAL,
                "reserve": reserve}
    except (KeyError, ValueError, TypeError, AttributeError, InvalidOperation):
        return None

def detect(current, previous, now):
    if not current or not previous:
        return []
    if not dt.timedelta(0) <= now - current["stamp"] <= dt.timedelta(hours=6):
        return []
    if not dt.timedelta(0) < current["stamp"] - previous["stamp"] <= dt.timedelta(hours=24):
        return []
    date = current["stamp"].astimezone(dt.timezone.utc).strftime("%d %b %Y")
    events = []
    burn = int(current["burn"])
    if burn >= 1 and burn > int(previous["burn"]):
        events.append(("asty", f"🟣 Burn milestone: at least {burn}% of the original $ASTY supply has been burned.\n\nSnapshot: {date} UTC. #ASTY #SOL",
                       f"burn:{burn}"))
    if current["reserve"] is not None and previous["reserve"] is not None:
        level = int(current["reserve"] // RESERVE_STEP)
        old_level = int(previous["reserve"] // RESERVE_STEP)
        if level >= 1 and level > old_level:
            threshold = level * int(RESERVE_STEP)
            events.append(("arbstrategy", f"🟣 LP reserve milestone: at least {threshold:,} $ASTY in the tracked liquidity reserve.\n\nSnapshot: {date} UTC. #ASTY #SOL",
                           f"reserve:{threshold}"))
    return events

def already_reported(event, history):
    _, _, key = event
    kind, number = key.split(":")
    if kind == "burn":
        return any(re.search(r"\bburn", p, re.I) and re.search(r"(?<![\d.])" + re.escape(number) + r"\s*%", p) for p in history)
    number = int(number)
    for post in history:
        if not re.search(r"\breserve\b", post, re.I):
            continue
        compact = post.replace(",", "").replace(" ", "")
        if re.search(r"(?<![\d.])" + str(number) + r"(?![\d.])", compact):
            return True
    return False

def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args],
                                   text=True, timeout=15, stderr=subprocess.DEVNULL)

def get_events(history):
    try:
        current = snapshot(json.loads((ROOT / FILE).read_text(encoding="utf-8")))
        now = dt.datetime.now(dt.timezone.utc)
        if not current or not dt.timedelta(0) <= now - current["stamp"] <= dt.timedelta(hours=6):
            print("Dashboard milestones skipped: missing or stale current snapshot.")
            return []
        commits = git("log", "-n", "40", "--format=%H", "--", FILE).splitlines()
        previous = None
        for commit in commits:
            past = snapshot(json.loads(git("show", f"{commit}:{FILE}")))
            if past and dt.timedelta(0) < current["stamp"] - past["stamp"] <= dt.timedelta(hours=24):
                if previous is None or past["stamp"] < previous["stamp"]:
                    previous = past
        if previous is None:
            print("Dashboard milestones skipped: no usable earlier snapshot.")
            return []
        events = [e for e in detect(current, previous, now) if not already_reported(e, history)]
        print(f"Dashboard milestone check: {len(events)} eligible new signal(s).")
        return events
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        print("Dashboard milestones skipped: snapshot history unavailable.")
        return []

def self_test():
    now = dt.datetime(2026, 12, 19, 12, tzinfo=dt.timezone.utc)
    def sample(stamp, supply, reserve, resolved=5):
        return snapshot({"success": True, "token": MINT, "supplyDecimals": 9,
                         "updatedAtIso": stamp.isoformat(), "currentSupply": supply,
                         "amount": reserve, "total": 5, "resolved": resolved})
    previous = sample(now-dt.timedelta(hours=2), 9210000, 990000)
    current = sample(now, 9190000, 1000001)
    events = detect(current, previous, now)
    assert [e[2] for e in events] == ["burn:8", "reserve:1000000"]
    assert already_reported(events[0], ["Burn milestone: 8% of supply"])
    assert not already_reported(events[0], ["Burn milestone: 18% of supply"])
    assert already_reported(events[1], ["LP reserve milestone: 1,000,000 ASTY"])
    assert not detect(current, previous, now+dt.timedelta(hours=7))
    assert not detect(current, current, now)
    assert not detect(previous, current, now)
    partial = sample(now, 9190000, 1000001, resolved=4)
    assert [e[2] for e in detect(partial, previous, now)] == ["burn:8"]
    assert not detect(sample(now, 9201000, 999999), previous, now)
    print("Dashboard milestone tests passed.")
