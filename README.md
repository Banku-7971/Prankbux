# PrankBux

A light, Roblox-inspired **prank gift simulator** with a dashboard and a centered send flow. Choose a pretend package or custom amount (including unlimited), find a public Roblox username, add a note, and share a link that ends with a friendly prank reveal. **It does not send Robux, process payments, or ask for account credentials.** PrankBux is a fan-made parody and is not affiliated with Roblox.

## Live site

[prankbux.vercel.app](https://prankbux.vercel.app/) is the public production site. Gift links created there use the same domain. The production deployment was created from the GitHub commit on Vercel; Git auto-deployments are not connected yet, so future code changes need a new deployment unless Git integration is enabled in Vercel.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Run `npm run build` to check the production build, and `npm start` to serve it.

## How it works

- `POST /api/players` looks up a public username through Roblox's users API, then requests the public avatar headshot from Roblox's thumbnails API. Roblox CDN image URLs are checked before use.
- If Roblox cannot be reached from the server, the studio clearly labels an **illustrated preview avatar** instead of pretending the player was verified. Some restricted preview environments block outgoing Roblox requests; a host with access to those public APIs is needed for live avatar lookup.
- Creating a gift produces a shareable `/gift?...` URL. The recipient can open the surprise and then sees the prank reveal. The link encodes the gift details, so no database or login is needed.
- Recent links are stored only in the creator's browser using local storage. To share with friends outside your local network, deploy the Next.js app to a public host such as Vercel and create links there.

## Safety and privacy

The site never requests a Roblox password or payment information. It only uses public usernames and avatars, explicitly describes the amounts as pretend, and reveals that no Robux were transferred. Keep the prank kind.
