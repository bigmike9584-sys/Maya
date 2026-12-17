# Twigg proxy for Maya

[Twigg](https://twigg.ai) is a hosted API that stores the conversation for you and works with many models.
Maya can't call Twigg directly from your phone, for two reasons:

- Twigg's API only accepts browser calls from twigg.ai itself.
- Your Twigg key must never be stored in a browser app.

This folder is a tiny Cloudflare Worker (free plan is plenty). It holds your Twigg key and passes only Maya's chat calls through to Twigg.

## 1. Get a Twigg key

Create one at https://twigg.ai/dashboard/api-keys. It starts with `tw_live_`. Top up credit in the Twigg console. Without credit, calls fail with `402 payment_required`.

## 2. Deploy the Worker

You need a free Cloudflare account and a computer with Node 18+:

```bash
cd twigg-proxy
npx wrangler login
npx wrangler deploy
npx wrangler secret put TWIGG_API_KEY   # paste your tw_live_… key
npx wrangler secret put APP_TOKEN       # make up a long random password
```

`wrangler deploy` prints your Worker's address, something like `https://maya-twigg-proxy.YOU.workers.dev`.

**No computer?** In the Cloudflare dashboard, go to **Workers & Pages → Create → Create Worker** and replace the code with `worker.js`. Then add `TWIGG_API_KEY` and `APP_TOKEN` under **Settings → Variables and Secrets**, both as type *Secret*.

Set the variable `ALLOWED_ORIGIN` to your app's address, for example `https://YOUR-USERNAME.github.io`. The proxy refuses to run without it, so your token can't be used from other websites.

## 3. Point Maya at it

In Maya, open **Settings → Brain → Twigg**, fill in these fields, and tap **Save**:

| Field | Value |
| --- | --- |
| Twigg proxy URL | The Worker address from step 2 |
| App token | The same `APP_TOKEN` you set on the Worker |
| Model | A model `name` from Twigg's catalogue, such as `claude-opus-5` |
| Namespace | `maya`. Use lowercase letters, digits, `_` and `-`. |

## How it works

- Twigg keeps the conversation history on its side. Maya sends only your newest message, with her personality and memory attached as that turn's system prompt.
- **Clear chat** in Maya starts a fresh Twigg conversation. So does changing the namespace.
- Memory updates use a separate Twigg chat, so they don't show up in your conversation.
- When you cut Maya off mid-reply, the app tells Twigg to stop that reply.
- The proxy only lets three calls through: sending a turn, stopping a turn, and listing models. Every call needs the app token.

**Privacy:** In Twigg mode, your messages are stored on Twigg's servers. They don't stay only on your phone, as they do in on-device mode.
