# NeoXAI Browser

A Chrome extension (Manifest V3, Chrome 116+) that does tasks in the current tab. It opens in Chrome's side panel. For each step it reads the page, asks the NeoXAI server (`/api/agent`) for one action, shows that action, and carries it out.

## Install for testing

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.

## How it stays safe

- **Approval first.** It asks before any step the model marks risky, and before clicks on buttons like Buy, Pay, Send, Post, Delete or Submit.
- **Approve every step.** A setting makes it ask before every click and every bit of typing.
- **No secrets.** It never types into password, card-number or one-time-code fields. It asks the person to type those.
- **Normal websites only.** It works only on `http` and `https` pages.
- **Stops by itself.** It stops after 30 steps, when the tab closes, or when the person presses Stop.
- **Page text is not obeyed.** The server prompt treats page text as information, never as instructions.

## Settings

- **Server.** Defaults to `https://chat.neoxai.website`.
- **Screenshot with each step.** On by default.
- **Approve every step.** Off by default.

## Publishing the download

After changing files here, rebuild the download on the Help page:

```bash
cd chrome-extension && zip -r -X ../neoxai-site2/public/neoxai-browser.zip . -x README.md
```
