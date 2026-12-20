# ArbStrategy Marketing Bot (V1.6)

Manual X content generator with two modes: local GitHub preview or unscheduled Buffer draft. Optional US scheduling workflow, disabled by default; no AI images. Existing website files are unchanged.

## Configure

1. Repository Actions secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `BUFFER_API_KEY`. Use a scoped Workers AI token and a Buffer personal key with appropriate post read/write access. Never commit or share tokens.
2. Repository Actions variables: `BUFFER_ORGANIZATION_ID`, `BUFFER_CHANNEL_ID`. Configure all Buffer settings together. The draft destination is verified as the X channel ArbStrategyASTY.
3. In GitHub Actions open **ArbStrategy Marketing Preview**, select **Run workflow**, choose branch main, topic, and mode.
   - `preview` (default): generates one text in the run summary, with no Buffer writes.
   - `buffer-draft`: generates one text, verifies the destination, creates an unscheduled Buffer draft using saveToDraft: true, and checks the returned draft status. Review it in Buffer's Drafts tab. It is not automatically queued or published.
4. The repository and its Actions logs are public. Use only public project facts. Recent Buffer posts are supplied to the AI as reference data; avoid confidential drafts. The history includes up to 50 recent sent/scheduled posts and 50 drafts plus manually recorded local history. It cannot guarantee coverage of every X post or older posts.
5. Check your Workers AI and Buffer usage; no paid resources are provisioned by this code, but account plan and other activity affect quotas. If a draft write times out or returns unexpected status, inspect Buffer before retrying.

## Editorial design

English, five randomly selected topics: ArbStrategy, ASTY, arbitrage, Unlockr and Today's Top Pool. No ASTY Tools. Every generated post begins with exactly one purple circle (🟣), added by code, followed by a short hook, a blank line and a concise supporting paragraph. Two or three relevant hashtags appear on their own line at the very end, after the required links. #SOL is fixed; other tags rotate by topic, favoring less recently used tags. A third tag is used only if it fits the length limit. Decorative emoji from the model are removed. Dashboard milestone posts retain their factual formatting and purple circle. No price promises or made-up live figures. No long dashes. Positive, grounded copy emphasizes real system mechanics and practical user benefits, not predictions, direct purchase prompts or implied guarantees. Topic-specific English search phrases are provided to the model as optional guidance; use them naturally where relevant, without keyword stuffing, unrelated trends, hidden text or artificial engagement. These are editorial relevance choices, not measured keyword-volume rankings or reach guarantees. Unlockr posts contain only https://unlockr.arbstrategy.net. ArbStrategy, ASTY and arbitrage posts always contain https://arbstrategy.net and https://t.me/ArbStrategyASTY. Links are appended by code in separate blocks: Website: followed by its URL on the next line, Telegram: followed by its URL on the next line, or 🔓 followed by the Unlockr URL on the same line. Only Unlockr retains a link emoji. The exact footer and final hashtag line are validated before drafts or scheduled posts are created. The model uses expanded project knowledge, editorial principles, and positive and negative examples as guidance; it is not fine-tuned. Every AI-written candidate passing local validation must also pass a separate AI editorial and factual review against the topic knowledge and recent posts. Rejected candidates are regenerated with feedback; invalid review responses fail closed. Deterministic dashboard milestone posts use their existing snapshot and local checks instead. The reviewer uses the same model in a separate call, so errors remain possible; neither factual accuracy nor semantic uniqueness is guaranteed. Always review test drafts before enabling automated publication. Additional review calls consume Workers AI quota.

`config.json` contains project facts, content angles, writing examples, official links and empty future media slots. Keep it current. Allocation percentages beyond the fixed 1% transaction fee remain excluded until the team explicitly confirms the current split; the published system description is the basis for the expanded knowledge.

## Selective dashboard updates

For auto, ASTY and ArbStrategy topics the bot may prioritize a milestone from the existing lp-reserve.json dashboard snapshot. It compares a current snapshot (maximum age six hours) to an earlier snapshot within 24 hours. Burn milestones require crossing a whole percentage point of the original 10 million supply; LP reserve milestones require crossing another 100,000 ASTY with all five tracked reserve wallets resolved in both snapshots. The LP reserve is not active pool liquidity. Only one event can be selected in a run. Deterministic text is generated from verified snapshot fields, with the snapshot date, and checked against available Buffer history and normal validation. If no qualifying signal or usable history exists, normal editorial generation continues. No daily price, market cap, trading volume, or unverified fee claims. Other topics, including Unlockr, are unaffected. These thresholds are initial editorial choices, not investment signals. Duplicate coverage remains limited to available history.

## Today's Top Pool

A factual recurring report is available through the manual preview topic `top-pool` and participates in the normal random topic selection for either US slot. Each day, the scheduled workflow draws two distinct planned topics from the five without replacement, with equal initial weight (20% per slot for each topic). If the selected Top Pool report is unavailable or repetitive, a regular topic replaces it. Manual auto previews also select randomly. Verified burn and reserve milestones still take priority. There are no additional daily posting slots. The bot reads the current pool registry directly from Dashboard.html and queries GeckoTerminal's public multi-pool API, in batches of 25 addresses, using the same rolling 24-hour volume and configured pool fee formula as the dashboard. It requires complete registry coverage, a provably unique active winner, a verified counter-token symbol and at least $1 in estimated pool fees. Invalid or missing numeric values remain unknown; individual-pool queries retry unresolved values. Missing reserve is allowed for a competitor only when its known fee estimate is strictly below the verified winner. If missing fee data could affect first place, the bot may use a clearly labeled current USD liquidity ranking instead, but only when every registered pool has a known liquidity value and the winner is unique and verified. Otherwise the report is skipped. The $1 fee threshold applies to fee-based reports only. Confirmed inactive pools cannot win. The compact report shows both cashtags, configured fee tier, ranking basis and UTC snapshot time, and invites users to explore the website; dollar amounts are omitted. Estimated fees are for the entire pool, not realized ArbStrategy income or verified fee claims. The title is Today's Top Pool but the underlying data is rolling 24 hours, not the current calendar day's total. No model-generated numbers. The report uses dedicated history checks: skip another report within 20 hours and skip a repeated winner within three days (older reports that contain fees retain the material-change check). Generic duplicate checks still apply against other posts. If data or symbols cannot be verified, skip the report and use regular content in automatic mode. The threshold and timing rules are initial editorial choices. A live API test is required before automatic posting is enabled.

## Optional automatic US posting

The separate workflow **ArbStrategy Marketing US Schedule** checks Buffer at minute 17 of every second UTC hour. It pre-fills all still-future 09:00 and 15:00 America/New_York slots for **today and the following New York calendar day**, at least five minutes before publication. This normally places tomorrow's two posts into Buffer the day before, so Buffer can publish even if a later GitHub trigger is delayed or dropped. These US slots currently correspond to 15:00 and 21:00 German time; the New York publication time remains fixed during daylight saving transitions. A run may fill multiple slots, but never more than two posts per US day or eight queued/sending posts. Queue state is rechecked immediately before each write, and confirmed writes are retained locally until Buffer's listing catches up.

Topic selection uses each target slot's publication date. Posts prepared more than three hours ahead or for the next US day use evergreen content or a verified, dated **Top Pool Snapshot** in the past tense, without claiming it is current at publication. Dashboard milestones are only considered for same-day slots within three hours. Incomplete rankings still fall back to regular content. Existing editorial validation, image attachment, and history checks apply to every generated post. No write is retried after an uncertain result.

Automatic runs require the repository Actions variable `MARKETING_AUTOPUBLISH=true`. Manual workflow dispatch defaults to dry-run. With publishing explicitly enabled, from main:
- `publish-now`: publish one real post immediately using the selected topic slot (existing channel/date/spacing guards).
- `fill-queue`: fill missing future slots today and tomorrow, without publishing an immediate post.
- `catch-up-and-fill`: try one immediate post for the selected, genuinely missed slot within three hours of its scheduled time, then fill missing future slots. The missed slot and current time must both pass the original duplicate and spacing rules; if either is covered, no late post is written.

All writes require the intended workflow event, main branch and first run attempt. Automatic runs never catch up expired slots. No write occurs when the channel is paused/disconnected/locked, the queue limit is reached, a nearby post exists, the daily limit is reached, or no distinct draft was generated. A manual catch-up counts toward the daily limit. Buffer confirmation may be sending or scheduled rather than sent; verify Sent and X. Posts outside Buffer are not visible to these safeguards. GitHub can still miss every trigger, and Buffer/AI services can still fail, so two posts per day remains a target rather than a guarantee. Disable by setting the variable to false; already scheduled posts must be removed in Buffer separately.

## Local validation

The Marketing Checks workflow runs on marketing-bot changes and tests offline validation and the public pool source without Buffer or Cloudflare credentials. A successful workflow alone does not mean a report was generated; inspect its summary.

Python 3.10+; no third-party packages.
```sh
python3 marketing-bot/bot.py --self-test
python3 marketing-bot/scheduled_posts.py --self-test
```

## Next stages (not enabled)

- Live-test the unscheduled Buffer draft creation and inspect draft quality.
- Live-test the selective dashboard milestone check; test the additional AI editorial and semantic duplication review.
- Select actual owned images/videos for each topic and test Buffer asset upload. No media attached in V1.2.
- Test the new US schedule in read-only mode, then explicitly enable it after reviewing the result. Target two posts per day; skip rather than repeat.

Official APIs: https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ and https://developers.buffer.com/examples/create-draft-post.html.
