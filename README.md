# 🏆 Ball in Cup

**Flick your phone. Catch the ball. That's it.**

The classic wooden cup-and-ball toy, on your phone. Hold the phone like the toy's handle, flick it up, and try to land the ball in the cup. It counts your streak, throws confetti, and says rude things when you miss.

**Play in your phone's browser:** https://kentlord16.github.io/Ball-in-Cup/ (once GitHub Pages is on, see below)

## How it plays

- **Flick the phone up** and stop: the ball keeps going, just like the real toy. Then move the phone to get the cup under it.
- **Tilting** the phone swings the ball, because gravity really does point a different way.
- **Arcade** (default): a bigger cup and a little help steering the ball in. **Pro**: pure physics and a smaller cup. You have to swing the ball out first, or it bonks the bottom of the cup.
- **Flick power**: if flicks barely move the ball, pick *Gentle*. If it flies everywhere, pick *Wild*.
- **Toys**: Classic Wood, Rainbow (striped cup, red ball), and Party Mode (neon and disco lights).
- **No motion sensor?** Drag anywhere to move the cup. Yank it up and stop. On a laptop, Space does a flick.
- Streaks, best score, "around the world" (loop the ball all the way round and still catch it), milestone shout-outs, sounds and haptics.

## How the physics works

`src/physics.ts` runs in the frame of the toy you are holding. The phone's accelerometer gives gravity (which tilts as you tilt) and the phone's own acceleration. The ball feels `gravity − phone acceleration`, so jerking the phone up and stopping throws the ball up for real. The string is inextensible: it pulls but never pushes. The cup, rim, bell-shaped underside and handle are solid, so the ball bounces off wood and can rattle around before it settles. A catch is the ball resting inside the bowl. Arcade mode amplifies your flick (`gain` in `src/main.ts`) and adds two small assists (`guide`, `magnet`).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN, see below)
npm test           # physics tests
npm run build      # type-check + production build into dist/
```

Motion sensors in a phone browser need **HTTPS**, so to try it on a phone use the GitHub Pages copy (or any HTTPS tunnel to the dev server). On iPhone, tap *Play: flick your phone* and allow motion access.

### iOS / Android apps

Native projects are in `ios/` and `android/` ([Capacitor](https://capacitorjs.com), needs Node 24+). The game is locked to portrait.

```bash
npm run ios        # build, sync, open Xcode (Mac only)
npm run android    # build, sync, open Android Studio
```

App id is `app.ballincup` (change it in `capacitor.config.ts` and the native projects before publishing). Icons can be generated from `resources/icon.png` with `npx @capacitor/assets generate`.

### GitHub Pages

`.github/workflows/pages.yml` builds and deploys on every push to `main` (and the current working branch). Turn it on once in **Settings → Pages → Source: GitHub Actions**.

## Code map

```
src/physics.ts   ball, string and cup simulation (pure, tested)
src/input.ts     phone motion sensors → effective gravity
src/render.ts    canvas drawing: toy, string, confetti, popups
src/skins.ts     Wood / Rainbow / Party looks
src/audio.ts     synthesized sound effects (no audio files)
src/main.ts      game loop, scoring, menu, touch controls
```
