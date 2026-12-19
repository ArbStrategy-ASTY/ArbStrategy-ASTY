"""Schedule at most one text post per US time slot, explicitly opt-in."""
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
MAX_LEAD = dt.timedelta(hours=3)

def time_for(now, slot):
    return now.astimezone(NY).replace(hour=HOURS[slot], minute=0, second=0, microsecond=0)

def next_eligible_slot(now):
    # UTC cron triggers are redundant; actual publication uses New York local time.
    for slot in HOURS:
        if MIN_LEAD <= time_for(now, slot) - now <= MAX_LEAD:
            return slot
    return None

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
    topics = list(bot.CONFIG["topics"]) + ["top-pool"]
    rng = random.Random("ArbStrategy-topic-v2:" + now.astimezone(NY).date().isoformat())
    rng.shuffle(topics)
    return topics

def choose(now, slot, previous):
    topics = daily_topics(now)
    topic = topics[0 if slot == "morning" else 1]
    for event_topic, body, marker in live_signals.get_events(previous):
        links = bot.required_links(event_topic)
        text = bot.with_hashtags(body, event_topic, previous, links)
        if bot.branded(text) and bot.valid(text, previous, links):
            print(f"Dashboard milestone selected: {marker}")
            return event_topic, text
    if topic == "top-pool":
        report = bot.top_pool_candidate(previous)
        if report is not None:
            return topic, report
        # The other slot's planned subject is avoided when choosing a fallback.
        topic = topics[2]
    return topic, bot.generate(topic, previous)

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
    print("Buffer confirmed scheduling for", due.isoformat())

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
    return post["status"]

def self_test():
    winter = dt.datetime(2026, 12, 19, 13, 30, tzinfo=UTC)
    summer = dt.datetime(2026, 7, 19, 12, 30, tzinfo=UTC)
    assert time_for(winter, "morning").astimezone(UTC).hour == 14
    assert time_for(summer, "morning").astimezone(UTC).hour == 13
    assert next_eligible_slot(winter.replace(hour=11, minute=17)) == "morning"
    assert next_eligible_slot(winter.replace(hour=13, minute=47)) == "morning"
    assert next_eligible_slot(summer.replace(hour=11, minute=17)) == "morning"
    assert next_eligible_slot(summer.replace(hour=13, minute=47)) is None
    assert next_eligible_slot(winter.replace(hour=17, minute=17)) == "afternoon"
    assert next_eligible_slot(summer.replace(hour=18, minute=47)) == "afternoon"
    assert next_eligible_slot(winter.replace(hour=20, minute=0)) is None
    assert next_eligible_slot(winter.replace(hour=19, minute=56)) is None
    due = time_for(winter, "afternoon")
    assert allowed([], due)[0]
    assert not allowed([{"status": "scheduled", "dueAt": due.isoformat()}], due)[0]
    assert allowed([{"status": "sent", "sentAt": time_for(winter, "morning").isoformat()}], due)[0]
    assert not allowed([{"status": "sent", "sentAt": time_for(winter, "morning").isoformat()},
                        {"status": "sent", "sentAt": time_for(winter, "morning").replace(hour=11).isoformat()}], due)[0]
    assert daily_topics(winter) == daily_topics(winter.replace(hour=19))
    assert set(daily_topics(winter)) == set(bot.CONFIG["topics"]) | {"top-pool"}
    assert daily_topics(winter)[0] != daily_topics(winter)[1]
    samples = [daily_topics(winter + dt.timedelta(days=i)) for i in range(365)]
    for i in (0, 1):
        assert 40 < sum(order[i] == "top-pool" for order in samples) < 110
    from unittest.mock import patch
    with patch(__name__ + ".api", return_value={"createPost": {"post": {"id": "test-id", "status": "sending"}}}) as mock_api:
        assert publish_now("Offline test only", "test-channel") == "sending"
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
    print("US scheduling tests passed.")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--slot", choices=[*HOURS, "auto"], default="morning")
    parser.add_argument("--self-test", action="store_true")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--live", action="store_true")
    modes.add_argument("--publish-now", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    now = dt.datetime.now(UTC)
    if args.slot == "auto":
        if not args.live:
            raise RuntimeError("Automatic slot selection requires a scheduled live run.")
        args.slot = next_eligible_slot(now)
        if args.slot is None:
            print("No future US slot inside scheduling window; no Buffer request.")
            return
    due = now.astimezone(NY) if args.publish_now else time_for(now, args.slot)
    if args.publish_now:
        if os.environ.get("MARKETING_AUTOPUBLISH") != "true" or os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch":
            raise RuntimeError("Immediate publication requires enabled publishing and manual workflow dispatch.")
        if os.environ.get("GITHUB_REF") != "refs/heads/main":
            raise RuntimeError("Immediate publication is restricted to main.")
        if os.environ.get("GITHUB_RUN_ATTEMPT", "1") != "1":
            print("Manual publication reruns skipped.")
            return
    if args.live:
        if os.environ.get("MARKETING_AUTOPUBLISH") != "true" or os.environ.get("GITHUB_EVENT_NAME") != "schedule":
            raise RuntimeError("Automatic publishing not enabled or not a scheduled workflow.")
        if os.environ.get("GITHUB_RUN_ATTEMPT", "1") != "1":
            print("Automatic reruns skipped to avoid duplicate writes.")
            return
        if not MIN_LEAD <= due-now <= MAX_LEAD:
            print("Outside safe scheduling window; skipping rather than catching up.")
            return
    org, channel = settings()
    if not check_channel(org, channel):
        return
    posts = read_posts(org, channel)
    ok, reason = allowed(posts, due)
    print("Slot check:", reason)
    if (args.live or args.publish_now) and not ok:
        print("No write needed:", reason)
        return
    previous = list(dict.fromkeys(bot.history() + [p["text"] for p in posts if p.get("text")]))
    try:
        topic, text = choose(now, args.slot, previous)
    except RuntimeError as err:
        if str(err) == "No suitable distinct draft; skipped.":
            print("No suitable post; skipping.")
            return
        raise
    print("Topic:", topic)
    print(text)
    assets, asset_id = "[]", None
    if topic in media_library.LIBRARIES:
        try:
            image = media_library.select(topic)
            if image:
                print("Selected image:", image["filename"])
                if (args.live or args.publish_now) and os.environ.get("MARKETING_MEDIA_ENABLED") == "true":
                    assets, asset_id = media_library.attachment(image, org, os.environ.get("BUFFER_API_KEY"))
        except (OSError, ValueError, RuntimeError, KeyError, TypeError, AttributeError) as err:
            print("Optional media unavailable; continuing with text only:", type(err).__name__)
        except Exception as err:
            # Optional media must not disable the validated text-only pipeline.
            print("Optional media unavailable; continuing with text only:", type(err).__name__)
    if args.live:
        if due-dt.datetime.now(UTC) < MIN_LEAD:
            print("Too late to schedule safely. Skipped.")
            return
        if not check_channel(org, channel) or not allowed(read_posts(org, channel), due)[0]:
            print("Queue or channel changed; skipping.")
            return
        schedule(text, due, channel, assets, asset_id)
    elif args.publish_now:
        if not check_channel(org, channel) or not allowed(read_posts(org, channel), dt.datetime.now(NY))[0]:
            print("Queue or channel changed; skipping immediate publication.")
            return
        status = publish_now(text, channel, assets, asset_id)
    else:
        print("DRY RUN ONLY. No post scheduled. Target slot:", due.isoformat())
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            heading = ("Scheduled by Buffer" if args.live else
                       "Immediate post accepted by Buffer (status: " + status + ")" if args.publish_now else "Dry run only")
            f.write("## " + heading + "\n\n"
                    + due.isoformat() + "\n\n" + text + "\n")
            if asset_id:
                f.write("\nImage attachment confirmed by Buffer.\n")

if __name__ == "__main__":
    main()
