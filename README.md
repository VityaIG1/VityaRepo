# VityaRepo

A [JinSB](https://github.com/34306/jinsb) tweak source for **iOS 27.0–27.2.1**, maintained by **VityaIG1**. Home of **Tilcayo**, **Backdrop** and **SnowDock**.

[Browse the catalog](https://vityaig1.github.io/VityaRepo/) · [Source manifest](https://vityaig1.github.io/VityaRepo/repo/repo.json) · [Report an issue](https://github.com/VityaIG1/VityaRepo/issues)

## Install with JinSB

1. Open **JinSB → Sources**, tap **+**, and add this URL:

   ```text
   https://vityaig1.github.io/VityaRepo/repo/repo.json
   ```

2. Install **Tilcayo** from the source, then enable the tweak in **Tweaks**.
3. Tap **Inject** and return to the Home Screen.

## Tilcayo 2.2

![Tilcayo icon](repo/icons/com.vityaig1.tilcayo.png)

| Play style | What Tilcayo does |
| --- | --- |
| **Dock mode** | Runs along the Dock, does flips, jumps across different icons, climbs the walls sideways, lands on an icon and returns for a backflip. With a single app in the Dock, the cat walks up to it and eats it. Tap the cat to wake it if tap reactions are enabled. |
| **Number of Tilcayos** | Set how many cats share your Home Screen, from one to ten. |
| **Roaming** | Choose **Patrol** for back-and-forth runs, **DVD** for edge bounces, **Wander** for spontaneous turns, or **Aisles** to weave between icons and widgets. |

Drag a cat above an app or folder icon and release it to perch there. Pick it up again to move it. If you drop it away from an icon, it resumes roaming or returns to the Dock. Toggle **Drag and perch on icons** to disable dragging.

You can tune movement speed (20–800 pt/s), stride animation (2–24 frames/s), cat size (30–350%), and the reach of shadows around nearby icon corners.

Hold any Tilcayo and tap **Star on GitHub** to open VityaRepo. This does not star the repository automatically.

## Backdrop 1.0

![Backdrop icon](repo/icons/com.vityaig1.backdrop.png)

A Material 3 Expressive back gesture. Swipe in from the left or right screen edge and a cookie with an arrow appears beside the edge; let go past the threshold to go **back** — it closes an open folder, leaves the App Switcher or returns to the previous Home Screen page. Letting go earlier springs the cookie back.

**Inside an app.** Long-press an app on the Home Screen, tap **Inject Backdrop**, then open JinSB, go to **Apps**, find the app and tap **Inject**. The gesture stays in that app until it is closed; after a respring, Inject again. The tutorial is also at the bottom of the tweak's settings in JinSB.

The settings in JinSB — **Enable back gesture**, **Gesture sensitivity**, **Swipe from edge**, **Cookie animation** and **Theme** — apply at once, without an Inject.

## SnowDock 1.0

![SnowDock icon](repo/icons/com.vityaig1.snowdock.png)

Snow on top of the Dock. A strip of thin snow columns sits on the Dock's top edge, slowly grows back and keeps catching falling flakes.

Swipe sideways through the snow to carve it away and roll up a snowball that grows while you drag. Tap a snowball to pick it up, drag it around and let go to throw it; a quick tap makes it hop. Balls bounce off the screen edges and land on the Dock and on the tops of app icons. A hard hit splatters the ball into flakes and the snow returns, and two slow balls merge into a bigger one.

The settings in JinSB — **Snowballs at once** (1–40), **Snowball size** (50–200%), **Throw power** (30–250%), **Snow regrow time** (4–180 s), **Falling flakes** (0–80), **Swipe band height** (10–40 pt), **Splat on hard hits** and **Merge slow balls** — apply at once, without an Inject.

## Updating and troubleshooting

- **An update still says an older version:** Refresh the source in JinSB. If the installed build doesn't change, remove Tilcayo, install it again from the refreshed source, and tap **Inject**.
- **Reporting a bug:** Include your iOS and JinSB versions, the Tilcayo settings you used, and the relevant lines from the JinSB log.

## Build and test locally

From the repository root, with Python 3 and Node.js installed:

```sh
python3 tools/build_repo.py
node tests/tilcayo.cjs
node tests/backdrop.cjs
node tests/snowdock.cjs
```

- `source/tweaks/` — tweak scripts, settings manifests, and artwork.
- `repo/` — generated JinSB source: catalog, packaged tweaks, and icons served by GitHub Pages.
- `tools/` — build and artwork scripts.
- `tests/` — local checks for package integrity and tweak behavior.
