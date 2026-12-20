"""Prefill Buffer for today and tomorrow, at most one post per US time slot."""
import argparse
import datetime as dt
import json
import os
import random
from zoneinfo import ZoneInfo
import bot
import live_signals
import media_library

NY = ZoneInfo("America/New_York")
UTC = dt.timezone.utc
HOURS = {"morning": 9, "afternoon": 15}
MIN_LEAD = dt.timedelta(minutes=5)
FRESH_LEAD = dt.timedelta(hours=3)
CATCHUP_LIMIT = dt.timedelta(hours=3)

def time_for(now, slot, days=0):
    date = now.astimezone(NY).date() + dt.timedelta(days=days)
    return dt.datetime.combine(date, dt.time(HOURS[slot]), tzinfo=NY)

def lead_time(now, due):
    # Compare instants, not wall-clock hours across a DST transition.
    return due.astimezone(UTC) - now.astimezone(UTC)

def future_slots(now):
    """Today and the following New York day, excluding expired/too-close slots."""
    return [(slot, due) for days in (0, 1) for slot in HOURS
            if lead_time(now, due := time_for(now, slot, days)) >= MIN_LEAD]

def parse_time(value):
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(NY)

def api(query):
    response = bot.request("https://api.buffer.com", os.environ.get("BUFFER_API_KEY"), {"query": query})
    if response.get("errors") or not response.get("data"):
        raise RuntimeError("Buffer GraphQL request failed; inspect Buffer before retrying.")
    return response["data"]

def settings():
    org, channel = (os.environ.get(k) for k in ("BUFFER_ORGANIZATION_ID", "BUFFER_CHANNEL_ID"))
    if not org or not channel or not os.environ.get("BUFFER_API_KEY"):
        raise RuntimeError("Buffer configuration incomplete.")
    return org, channel

def check_channel(org, channel):
    query = """query { channels(input: {organizationId: %s}) {
        id name service isQueuePaused isDisconnected isLocked } }""" % json.dumps(org)
    targets = [c for c in api(query)["channels"] if c.get("id") == channel
               and c.get("service") == "twitter"
               and str(c.get("name", "")).lstrip("@").lower() == "arbstrategyasty"]
    if len(targets) != 1:
        raise RuntimeError("Unexpected Buffer destination.")
    if any(targets[0].get(k) is not False for k in ("isQueuePaused", "isDisconnected", "isLocked")):
        print("Channel paused, disconnected or locked. No scheduling.")
        return False
    return True

def read_posts(org, channel):
    posts = []
    for statuses in ("scheduled, sending", "sent, error"):
        query = """query { posts(first: 50, input: {organizationId: %s,
           filter: {status: [%s], channelIds: [%s]},
           sort: [{field: createdAt, direction: desc}]}) {
           edges { node { id status text dueAt sentAt } } } }""" % (
               json.dumps(org), statuses, json.dumps(channel))
        posts.extend(edge["node"] for edge in api(query)["posts"]["edges"])
    return list({p["id"]: p for p in posts}.values())

def allowed(posts, due):
    if sum(p["status"] in ("scheduled", "sending") for p in posts) >= 8:
        return False, "queue safety limit"
    today = 0
    for p in posts:
        times = [parse_time(p[k]) for k in ("dueAt", "sentAt") if p.get(k)]
        if any(abs(t-due) < dt.timedelta(hours=2) for t in times):
            return False, "another post near this slot"
        if any(t.date() == due.date() for t in times):
            today += 1
    if today >= 2:
        return False, "daily limit already reached"
    return True, "available"

def daily_topics(now):
    # A stable random draw without replacement for the two slots on each US date.
    # Both independent runs obtain the same ordering, avoiding duplicate planned topics.
    topics = list(bot.CONFIG["topics"])
    rng = random.Random("ArbStrategy-topic-v2:" + now.astimezone(NY).date().isoformat())
    rng.shuffle(topics)
    return topics

def choose(now, slot, previous, due=None):
    due = due or now
    advance = lead_time(now, due) > FRESH_LEAD or due.astimezone(NY).date() != now.astimezone(NY).date()
    topics = daily_topics(due)
    index = 0 if slot == "morning" else 1
    topic, other_topic = topics[index], topics[1-index]
    for event_topic, body, marker in ([] if advance else live_signals.get_events(previous)):
        links = bot.required_links(event_topic)
        text = bot.with_hashtags(body, event_topic, previous, links)
        if bot.branded(text) and bot.valid(text, previous, links):
            print(f"Dashboard milestone selected: {marker}")
            return event_topic, text
    try:
        return topic, bot.generate(topic, previous)
    except RuntimeError as err:
        if str(err) != "No suitable distinct draft; skipped.":
            raise
        # A reviewed batch can fail on any topic. Try one other evergreen
        # topic, avoiding the other slot's planned topic and keeping every
        # formatting, duplication and editorial check intact.
        fallback = next((t for t in topics if t not in (topic, other_topic)), None)
        if fallback is None:
            raise
        print("No suitable post for", topic, "- trying alternate topic:", fallback)
        return fallback, bot.generate(fallback, previous)

def schedule(text, due, channel, assets="[]", asset_id=None):
    stamp = due.astimezone(UTC).isoformat().replace("+00:00", "Z")
    mutation = """mutation CreateScheduledPost { createPost(input: {
        text: %s, channelId: %s, schedulingType: automatic,
        mode: customScheduled, dueAt: %s, saveToDraft: false, aiAssisted: true,
        assets: %s, needsApproval: false
      }) {
        ... on PostActionSuccess { post { id status dueAt assets { id } } }
        ... on MutationError { message }
      } }""" % (json.dumps(text, ensure_ascii=False), json.dumps(channel), json.dumps(stamp), assets)
    action = api(mutation).get("createPost") or {}
    post = action.get("post") or {}
    if post.get("status") != "scheduled" or not post.get("id") or not post.get("dueAt"):
        raise RuntimeError("Buffer did not confirm scheduling; inspect Buffer before retrying.")
    if parse_time(post["dueAt"]) != due:
        raise RuntimeError("Buffer returned unexpected time; inspect and correct the queued post manually.")
    if not media_library.confirmed(post, asset_id):
        raise RuntimeError("Scheduled post image unconfirmed; inspect Buffer before retrying.")
    print("Buffer confirmed scheduling for", due.isoformat(), "post:", post["id"])
    return post

def publish_now(text, channel, assets="[]", asset_id=None):
    # Explicit manual action only. Never retry a write with an uncertain result.
    mutation = """mutation CreateImmediatePost { createPost(input: {
        text: %s, channelId: %s, schedulingType: automatic,
        mode: shareNow, saveToDraft: false, aiAssisted: true,
        assets: %s, needsApproval: false
      }) {
        ... on PostActionSuccess { post { id status dueAt assets { id } } }
        ... on MutationError { message }
      } }""" % (json.dumps(text, ensure_ascii=False), json.dumps(channel), assets)
    action = api(mutation).get("createPost") or {}
    post = action.get("post") or {}
    if not post.get("id") or post.get("status") not in ("scheduled", "sending", "sent"):
        raise RuntimeError("Immediate post not confirmed; inspect Buffer before retrying.")
    if not media_library.confirmed(post, asset_id):
        raise RuntimeError("Immediate post image unconfirmed; inspect Buffer before retrying.")
    print("Buffer accepted immediate post:", post["id"], "status:", post["status"])
    return post

def self_test():
    winter = dt.datetime(2026, 12, 19, 13, 30, tzinfo=UTC)
    summer = dt.datetime(2026, 7, 19, 12, 30, tzinfo=UTC)
    assert time_for(winter, "morning").astimezone(UTC).hour == 14
    assert time_for(summer, "morning").astimezone(UTC).hour == 13
    assert [slot for slot, _ in future_slots(winter)] == ["morning", "afternoon", "morning", "afternoon"]
    assert [slot for slot, _ in future_slots(winter.replace(hour=14))] == ["afternoon", "morning", "afternoon"]
    assert [slot for slot, _ in future_slots(winter.replace(hour=20))] == ["morning", "afternoon"]
    assert [slot for slot, _ in future_slots(winter.replace(hour=13, minute=56))] == ["afternoon", "morning", "afternoon"]
    assert [due.astimezone(UTC).hour for _, due in future_slots(summer)] == [13, 19, 13, 19]
    spring = dt.datetime(2026, 3, 7, 23, tzinfo=UTC)
    assert [due.astimezone(UTC).hour for _, due in future_slots(spring)] == [13, 19]
    assert all(due.date() == spring.astimezone(NY).date() + dt.timedelta(days=1)
               for _, due in future_slots(spring))
    due = time_for(winter, "afternoon")
    assert allowed([], due)[0]
    assert not allowed([{"status": "scheduled", "dueAt": due.isoformat()}], due)[0]
    assert allowed([{"status": "sent", "sentAt": time_for(winter, "morning").isoformat()}], due)[0]
    assert not allowed([{"status": "sent", "sentAt": time_for(winter, "morning").isoformat()},
                        {"status": "sent", "sentAt": time_for(winter, "morning").replace(hour=11).isoformat()}], due)[0]
    assert daily_topics(winter) == daily_topics(winter.replace(hour=19))
    expected_topics = {"arbstrategy", "asty", "arbitrage", "unlockr"}
    assert set(bot.CONFIG["topics"]) == expected_topics
    samples = [daily_topics(winter + dt.timedelta(days=i)) for i in range(365)]
    assert all(len(order) == 4 and set(order) == expected_topics and order[0] != order[1] for order in samples)
    for i in (0, 1):
        for topic in expected_topics:
            assert 60 < sum(order[i] == topic for order in samples) < 130
    from unittest.mock import patch
    with patch(__name__ + ".api", return_value={"createPost": {"post": {"id": "test-id", "status": "sending"}}}) as mock_api:
        assert publish_now("Offline test only", "test-channel")["status"] == "sending"
        query = mock_api.call_args.args[0]
        assert "mode: shareNow" in query and "saveToDraft: false" in query
        assert mock_api.call_count == 1
    with patch(__name__ + ".api", return_value={"createPost": {"post": {"id": "test-id", "status": "draft"}}}):
        try:
            publish_now("Offline test only", "test-channel")
        except RuntimeError:
            pass
        else:
            raise AssertionError("Unexpected draft status must fail")
    # Simulate one prefill run when today is partly booked, then another when
    # Buffer has not yet exposed confirmed writes. Both must avoid duplicates.
    booked = [{"id": "existing", "status": "scheduled", "dueAt": due.isoformat(), "text": "old"}]
    accepted = []
    def simulated_prepare(now, slot, target, org, channel, mode, known, missed=None):
        assert mode == "schedule"
        assert allowed(merged_posts(booked, known), target)[0]
        post = {"id": target.isoformat(), "status": "scheduled", "dueAt": target.isoformat(), "text": slot}
        accepted.append(post)
        return post
    with patch(__name__ + ".check_channel", return_value=True), \
         patch(__name__ + ".read_posts", return_value=booked), \
         patch(__name__ + ".prepare_slot", side_effect=simulated_prepare), \
         patch(__name__ + ".utc_now", return_value=winter):
        known = fill_queue(winter, "org", "channel")
        assert len(known) == len(accepted) == 3
        assert {parse_time(p["dueAt"]).date() for p in known} == {due.date(), due.date() + dt.timedelta(days=1)}
        assert len(fill_queue(winter, "org", "channel", known)) == 3
        assert len(accepted) == 3
    with patch(__name__ + ".daily_topics", return_value=["arbitrage", "asty", "unlockr", "arbstrategy"]), \
         patch("live_signals.get_events") as milestones, \
         patch("bot.top_pool_candidate") as report, \
         patch("bot.generate", return_value="evergreen post") as generate:
        assert choose(winter, "morning", [], time_for(winter, "morning", 1)) == ("arbitrage", "evergreen post")
        milestones.assert_not_called()
        report.assert_not_called()
        generate.assert_called_once_with("arbitrage", [])
    with patch("live_signals.get_events", return_value=[("asty", "🟣 Verified milestone", "test-marker")]), \
         patch("bot.with_hashtags", return_value="verified milestone"), \
         patch("bot.branded", return_value=True), patch("bot.valid", return_value=True), \
         patch("bot.generate") as generate:
        assert choose(winter, "morning", [], time_for(winter, "morning")) == ("asty", "verified milestone")
        generate.assert_not_called()
    with patch(__name__ + ".daily_topics", return_value=["asty", "arbitrage", "unlockr", "arbstrategy"]), \
         patch("bot.generate", side_effect=[RuntimeError("No suitable distinct draft; skipped."), "new draft"]) as generate:
        assert choose(winter, "morning", [], time_for(winter, "morning", 1)) == ("unlockr", "new draft")
        assert [call.args[0] for call in generate.call_args_list] == ["asty", "unlockr"]
    with patch(__name__ + ".daily_topics", return_value=["asty", "arbitrage", "unlockr", "arbstrategy"]), \
         patch("bot.generate", side_effect=RuntimeError("Service unavailable")) as generate:
        try:
            choose(winter, "morning", [], time_for(winter, "morning", 1))
        except RuntimeError as err:
            assert str(err) == "Service unavailable"
        else:
            raise AssertionError("Unexpected service errors must not be retried")
        assert generate.call_count == 1
    # Manual catch-up is restricted to the missed slot and hands confirmed
    # immediate posts to the queue fill so they count against today's limit.
    import sys
    catch_now = winter.replace(hour=14, minute=20)
    missed_due = time_for(catch_now, "morning")
    immediate = {"id": "late", "status": "sent", "dueAt": catch_now.isoformat(), "text": "catch-up"}
    env = {"MARKETING_AUTOPUBLISH": "true", "GITHUB_EVENT_NAME": "workflow_dispatch",
           "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1"}
    with patch.object(sys, "argv", ["scheduled_posts.py", "--slot", "morning", "--catch-up-and-fill"]), \
         patch.dict(os.environ, env), patch(__name__ + ".utc_now", return_value=catch_now), \
         patch(__name__ + ".settings", return_value=("org", "channel")), \
         patch(__name__ + ".prepare_slot", return_value=immediate) as prepare, \
         patch(__name__ + ".fill_queue") as fill:
        main()
        assert prepare.call_args.kwargs["missed"] == missed_due
        assert fill.call_args.args[-1] == [immediate]
    occupied = [{"id": "old", "status": "sent", "dueAt": missed_due.isoformat(), "text": "old"}]
    with patch(__name__ + ".check_channel", return_value=True), \
         patch(__name__ + ".read_posts", return_value=occupied), \
         patch(__name__ + ".choose") as generate:
        assert prepare_slot(catch_now, "morning", catch_now.astimezone(NY),
                            "org", "channel", "publish-now", [], missed=missed_due) is None
        generate.assert_not_called()
    with patch(__name__ + ".api", return_value={"createPost": {"post": {
            "id": "scheduled-test", "status": "scheduled", "dueAt": due.astimezone(UTC).isoformat()}}}) as mocked:
        assert schedule("Offline test only", due, "test-channel")["id"] == "scheduled-test"
        assert "mode: customScheduled" in mocked.call_args.args[0]
        assert mocked.call_count == 1
    print("US scheduling tests passed.")

def utc_now():
    return dt.datetime.now(UTC)

def merged_posts(posts, known):
    # Retain this run's confirmed writes even if the Buffer listing lags.
    merged = {p["id"]: p for p in known}
    for post in posts:
        earlier = merged.get(post["id"], {})
        merged[post["id"]] = {**earlier, **post,
                              "dueAt": post.get("dueAt") or earlier.get("dueAt")}
    return list(merged.values())

def prepare_slot(now, slot, due, org, channel, mode, known, missed=None):
    if not check_channel(org, channel):
        return None
    posts = merged_posts(read_posts(org, channel), known)
    ok, reason = allowed(posts, due)
    print("Slot check:", due.isoformat(), reason)
    if mode != "preview" and (not ok or (missed is not None and not allowed(posts, missed)[0])):
        print("No write needed: target or missed slot already covered, or safety limit.")
        return None
    previous = list(dict.fromkeys(bot.history() + [p["text"] for p in posts if p.get("text")]))
    try:
        topic, text = choose(now, slot, previous, due)
    except RuntimeError as err:
        if str(err) == "No suitable distinct draft; skipped.":
            print("No suitable post; skipping.")
            return None
        raise
    print("Topic:", topic)
    print(text)
    assets, asset_id = "[]", None
    if topic in media_library.LIBRARIES:
        try:
            image = media_library.select(topic)
            if image:
                print("Selected image:", image["filename"])
                if mode != "preview" and os.environ.get("MARKETING_MEDIA_ENABLED") == "true":
                    assets, asset_id = media_library.attachment(image, org, os.environ.get("BUFFER_API_KEY"))
        except Exception as err:
            # Optional media must not disable the validated text-only pipeline.
            print("Optional media unavailable; continuing with text only:", type(err).__name__)
    post = None
    if mode != "preview":
        current = utc_now()
        target = current.astimezone(NY) if mode == "publish-now" else due
        if mode == "schedule" and lead_time(current, due) < MIN_LEAD:
            print("Too late to schedule safely. Skipped.")
            return None
        if missed is not None and not dt.timedelta(0) <= -lead_time(current, missed) <= CATCHUP_LIMIT:
            print("Missed slot outside manual catch-up window. Skipped.")
            return None
        if not check_channel(org, channel):
            return None
        posts = merged_posts(read_posts(org, channel), known)
        if not allowed(posts, target)[0] or (missed is not None and not allowed(posts, missed)[0]):
            print("Queue or channel changed; skipping.")
            return None
        post = (schedule(text, due, channel, assets, asset_id) if mode == "schedule"
                else publish_now(text, channel, assets, asset_id))
        # Keep a confirmed timestamp for this run even if an immediate post
        # has no dueAt/sentAt in its mutation response.
        post = {**post, "text": text, "dueAt": post.get("dueAt") or target.isoformat()}
        heading = ("Scheduled by Buffer" if mode == "schedule" else
                   "Immediate post accepted by Buffer (status: " + post["status"] + ")")
    else:
        print("DRY RUN ONLY. No post scheduled. Target slot:", due.isoformat())
        heading = "Dry run only"
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("## " + heading + "\n\n" + due.isoformat() + "\n\n" + text + "\n\n")
            if asset_id:
                f.write("Image attachment confirmed by Buffer.\n\n")
    return post

def fill_queue(now, org, channel, known=None):
    known = list(known or [])
    if not check_channel(org, channel):
        return known
    for slot, due in future_slots(now):
        current = utc_now()
        if lead_time(current, due) < MIN_LEAD:
            continue
        posts = merged_posts(read_posts(org, channel), known)
        ok, reason = allowed(posts, due)
        print("Prefill:", due.isoformat(), reason)
        if not ok:
            continue
        post = prepare_slot(current, slot, due, org, channel, "schedule", known)
        if post:
            known.append(post)
    print("Prefill complete; confirmed new writes in this run:", len(known))
    return known

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--slot", choices=[*HOURS, "auto"], default="morning")
    parser.add_argument("--self-test", action="store_true")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--live", action="store_true")
    modes.add_argument("--publish-now", action="store_true")
    modes.add_argument("--fill-queue", action="store_true")
    modes.add_argument("--catch-up-and-fill", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    now = utc_now()
    if args.live or args.publish_now or args.fill_queue or args.catch_up_and_fill:
        expected = "schedule" if args.live else "workflow_dispatch"
        if os.environ.get("MARKETING_AUTOPUBLISH") != "true" or os.environ.get("GITHUB_EVENT_NAME") != expected:
            raise RuntimeError("Publishing requires explicit opt-in and the expected workflow event.")
        if os.environ.get("GITHUB_REF") != "refs/heads/main":
            raise RuntimeError("Publishing is restricted to main.")
        if os.environ.get("GITHUB_RUN_ATTEMPT", "1") != "1":
            print("Publishing reruns skipped to avoid duplicate writes.")
            return
    if args.slot == "auto" and not (args.live or args.fill_queue):
        raise RuntimeError("Automatic slot selection requires queue prefill.")
    org, channel = settings()
    if args.live or args.fill_queue:
        fill_queue(now, org, channel)
    elif args.catch_up_and_fill:
        # Manual catch-up only; never let a scheduled run publish late.
        missed = time_for(now, args.slot)
        known = []
        if dt.timedelta(0) <= -lead_time(now, missed) <= CATCHUP_LIMIT:
            post = prepare_slot(now, args.slot, now.astimezone(NY), org, channel,
                                "publish-now", known, missed=missed)
            if post:
                known.append(post)
        else:
            print("No eligible missed slot for manual catch-up.")
        fill_queue(utc_now(), org, channel, known)
    elif args.publish_now:
        prepare_slot(now, args.slot, now.astimezone(NY), org, channel, "publish-now", [])
    else:
        prepare_slot(now, args.slot, time_for(now, args.slot), org, channel, "preview", [])

if __name__ == "__main__":
    main()
