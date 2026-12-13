# Maya

Maya is a private companion chat app for Android. It installs from Chrome like a normal app.

- **Free.** No accounts, no subscriptions, no server to pay for.
- **Private.** Chats, memory, settings and your PIN stay only on your phone.
- **Live voice.** Tap 🎙️ and just talk. Maya answers out loud, then listens again. Tap the orb or mic to cut her off.
- **Three brains:**
  - **On this phone.** Runs an AI model inside Chrome using your GPU if it can, otherwise the CPU. It's free and works offline after a one-time download.
  - **Online API.** Use any OpenAI-compatible endpoint if you want a bigger model.
  - **Twigg.** Uses [Twigg](https://twigg.ai) through a small proxy you deploy for free. See [twigg-proxy/README.md](twigg-proxy/README.md).
- **Memory.** Every few messages, Maya updates a short list of things she remembers about you. You can view, edit or wipe it in Settings.
- **18+ gate + PIN.** You confirm your age once and set a PIN. The app locks when you reload it, tap 🔒, or leave it in the background for more than 5 minutes.

## 1. Put it online (free, ~5 minutes, works from your phone)

1. Sign in at github.com (free account) and tap **+ → New repository**. Name it `maya`, set it to **Public**, and create it.
2. Tap **Add file → Upload files** and upload everything in this folder:
   `index.html`, `app.js`, `llm-worker.js`, `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`. Then tap **Commit**.
3. Go to the repo's **Settings → Pages**. Under *Branch*, pick `main` and `/ (root)`, then tap **Save**.
4. After about a minute, your app is live at `https://YOUR-USERNAME.github.io/maya/`.

Only the app code is public. Your chats and memory never leave your phone.

## 2. Install it on Android

1. Open that link in **Chrome**.
2. Tap **⋮ → Add to Home screen → Install**.
3. Open Maya from your home screen, confirm you're 18+, and set a PIN.

## 3. First run

- **On-device brain (default):** The first message downloads the model. Use Wi-Fi: about 0.5–0.8 GB for 0.5B, about 1.2–1.8 GB for 1.5B. After that it runs offline.
  - Works in Chrome on any recent Android. If the phone's GPU can't handle the model, Maya switches to the CPU automatically (slower, but it works).
  - If replies are too slow, stick with the 0.5B model.
- **Better voice:** Open Android **Settings → Text-to-speech → Google → Install voice data → English (US)**. Then pick a female voice in Maya → Settings → Voice.
- **Live voice:** Speech recognition comes from Chrome/Google. It needs internet unless you've downloaded the offline English speech pack (Settings → Google → Voice → Offline speech recognition).

## Online API brain (optional)

Settings → Brain → **Online API**. Fill in:

- the base URL (ending in `/v1`)
- your key
- the model name

**Note:** The app runs on https, so the endpoint must be https too. A plain `http://192.168…` address for a PC on your Wi-Fi gets blocked by the browser.

## Twigg brain (optional)

Twigg stores the conversation for you and lets you switch between many models. Your Twigg key has to live on a small proxy, not in the app. Setup takes about 10 minutes. See [twigg-proxy/README.md](twigg-proxy/README.md).

The `twigg-proxy` folder doesn't need to be uploaded to GitHub Pages.

## Want a real APK instead?

1. Go to **pwabuilder.com**.
2. Paste your GitHub Pages link and choose **Package for stores → Android**.
3. It's free and gives you an installable APK that wraps this same app.

## Personality

Maya's personality is her system prompt. Edit it in Settings → Personality, and tap "Reset to default" to go back.
