# VeriCare pitch site

The finale talk for Cognizant BrAInstorm 2026: one page that is both the live presentation (Present mode) and a reading page judges can keep. Ten slides: Problem, VeriCare, System, Agent, Live app, Calls, Guardian, Impact, Next steps, Expansion.

Live copy: https://vericare-pitch.vercel.app

## Run it

It is a static site. Serve this folder with any static server, for example:

```powershell
npx serve pitch-site
```

Voiced lines (`media/`) and recorded fallback clips (`clips/`) are not in the repository (media files are kept out by `.gitignore`), so the voiced run-through and the F fallback only work on the presenter's machine and on the Vercel copy.

Act 5 frames the real app at `http://localhost:3100/professional/ed/showcase?stage=1` and Act 6 listens to live Twilio calls through `/professional/monitor/bridge`. Both need the app running locally (see the root README).

## Keys

| Where | Key | What it does |
| --- | --- | --- |
| Anywhere | **P** | Present: one slide fills the screen |
| Anywhere | **R** | Voiced run-through, slides advance with the voices |
| Presenting | **→ / Space / click** | Next slide (each slide plays its own steps, 1.8 s apart) |
| Presenting | **←** | Previous slide |
| Presenting | **T** | Start or pause the talk clock |
| Presenting | **S** | Speaker notes |
| Presenting | **F** | Recorded fallback for this slide |
| Presenting | **Esc** | Leave Present mode |

## Files

| File | What it is |
| --- | --- |
| `index.html` | The cover, the ten slides, the presenter bar and player |
| `css/site.css`, `css/acts.css` | Hospital Wayfinding look: sign bands, floor lines, medallions; slides are laid out in a 1920-wide frame and scale |
| `js/app.js` | Present mode, self-playing steps, clock, speaker notes, voiced run-through, the live call bridge |
| `data/pitch.json` | The spoken script (who says what, slide by slide) |
| `art/`, `assets/` | Character art, product screenshots, self-hosted fonts (Overpass and Atkinson Hyperlegible, OFL) |
