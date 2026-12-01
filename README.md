# Robux sending visual demo

An independent, **visual-only Robux sending demo**. The light dashboard, sidebar navigation, right-aligned package buttons, and centered send dialog are inspired by the supplied screen layout. The page's bottom footer identifies it as unofficial; the send dialog and final confirmation say the transfer is simulated. **No real Robux or money is transferred, and no credentials are collected.**

## What it does

- Enter a public Roblox username for the demo profile or a recipient. The server requests their public profile and avatar thumbnail from Roblox's public APIs; if lookup is unavailable, the UI explicitly labels an illustrated, unverified preview.
- Click the displayed Robux balance to set any demo balance from 0 to 999,999,999. It is stored only in the browser; numeric demo sends subtract from it.
- Choose a demo send amount or Unlimited and step through a short sending animation to a **Sent** screen that clearly identifies the result as simulated. Unlimited has no numeric balance deduction.
- Right-side dollar figures reproduce the **reference screenshot's mock prices**. They are not current prices, offers, or a way to buy Robux; clicking one opens the same visual send preview.
- Recent preview recipients, the selected demo profile, and the demo balance are stored only on this device. There is no login, payment, gift link, receipt, or actual transfer. Old `/gift` URLs redirect to the current demo.

## Robux icon

`public/robux.svg` is a Robux vector asset reproduced in [this UI asset collection](https://github.com/grim-technologies-arch/ui-figma-roblox/blob/main/assets/ui-resources/files/Icons/75-download_url2-RobuxIcon.svg); the Robux symbol belongs to Roblox Corporation. [Roblox's Robux icon usage guidelines](https://devforum.roblox.com/t/theres-a-new-robux-icon/391639) discuss flat icon sizing and color. Its inclusion here is only for an explicitly unofficial interface mockup and does not imply endorsement.

## Typography

The interface self-hosts [Montserrat](https://github.com/JulietaUla/Montserrat), an open-licensed font [Roblox recommends](https://devforum.roblox.com/t/introducing-builder-font-deprecating-gotham-and-arial/2868222) as a similar Gotham replacement. We do not redistribute Roblox's Builder Sans: [its license](https://create.roblox.com/docs/resources/builder-font-license) covers Roblox-platform UGC and related promotions, not this independent off-platform website.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Check a production build with `npm run lint && npm run build`, then serve it with `npm start`.

## Hosting

Deploy the Next.js application to a public host such as Vercel. Git integration is not enabled for the existing Vercel project, so pushes alone do not update production; create a new production deployment for each change. This repository does not contain hosting credentials.

## Safety and privacy

The page never asks for a Roblox password or payment information. Public usernames are sent to Roblox's public profile and thumbnail APIs to show public avatars. A compact footer identifies the site as an independent visual demo, while the send dialog and its confirmation make clear that no Robux were sent.
