# ArbStrategy Marketing Bot (V1)

Manual, preview-only X content generator. No scheduled jobs, no publishing, no AI images. Existing website files are unchanged.

## Configure

1. Create a scoped Workers AI API token in the existing Cloudflare account. Store it as the repository Actions secret `CLOUDFLARE_API_TOKEN` and store the account ID as `CLOUDFLARE_ACCOUNT_ID`. Never commit or share the token. No new Worker is needed. The configured model is Cloudflare-hosted `@cf/openai/gpt-oss-120b`. Check your Workers AI usage and plan; paid plans may charge for usage above the free allocation.
2. Merge the reviewed workflow into the default branch. In GitHub Actions, open **ArbStrategy Marketing Preview**, select **Run workflow**, then choose a topic (or auto).
3. Read the resulting draft in the run summary. The repository and its Actions logs are public; do not put confidential information in prompts or drafts.
4. Optional: connect the official X account to Buffer, create a Buffer API key, set Actions secret `BUFFER_API_KEY` and repository Actions variables `BUFFER_ORGANIZATION_ID` and `BUFFER_CHANNEL_ID`. Configure all three together. The bot then reads up to 50 recent scheduled/sent Buffer posts for duplication checks. It does not publish or change them.
5. The local `post_history.json` may contain manually recorded public posts as objects with a `text` field. It is not automatically updated in V1.

## Editorial design

English, four rotating topics: ArbStrategy, ASTY, arbitrage, Unlockr. No ASTY Tools. No price promises or made-up live figures. No long dashes. Maximum four hashtags. One optional approved link. The bot skips a draft when the local checks reject it. These checks are lexical, not a guarantee of factual accuracy or compliance with X rules; review drafts before use.

`config.json` contains public project facts and optional future media slots. Keep it current. Allocation percentages are intentionally omitted until the latest tokenomics are confirmed.

## Local validation

Python 3.10+; no third-party packages.
```sh
python3 marketing-bot/bot.py --self-test
```

## Next stages (not enabled)

- Verify Cloudflare Workers AI preview and Buffer account access.
- Add live, verified dashboard data, plus a semantic duplication check.
- Add owned images/videos and verify Buffer asset support.
- Add a separate, explicitly enabled publishing step and scheduled workflow only after reviewing draft quality. Start with one post per day, skip rather than repeat, and monitor the X account.
- Confirm free-tier limits on both accounts. No paid resources are provisioned by this branch.

Official APIs: https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ and https://developers.buffer.com/guides/introduction.html.
