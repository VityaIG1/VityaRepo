# VityaRepo

A [JinSB](https://github.com/34306/jinsb) tweak source for **iOS 27.0–27.2.1**, maintained by **VityaIG1**. Home of **Tilcayo**, the Home Screen cat, and **WelcomeLabel**, a customizable greeting.

[Browse the catalog](https://vityaig1.github.io/VityaRepo/) · [Source manifest](https://vityaig1.github.io/VityaRepo/repo/repo.json) · [Report an issue](https://github.com/VityaIG1/VityaRepo/issues)

## Install with JinSB

1. Open **JinSB → Sources**, tap **+**, and add this URL:

   ```text
   https://vityaig1.github.io/VityaRepo/repo/repo.json
   ```

2. Install **Tilcayo** or **WelcomeLabel** from the source, then enable the tweak in **Tweaks**.
3. Tap **Inject** and return to the Home Screen.

## WelcomeLabel 1.0

WelcomeLabel takes the place of Atria’s primary Home Screen greeting when it finds one, without changing the icon grid. Tap the greeting to open the editor. The left image button lets you pick an image from Files or paste a copied image; select **Restore Tilcayo** to go back to the default. The palette and **?** buttons sit to the right of the template. Pick a swatch, enter a hex color, or enable **RGB** to cycle one solid text color at a time. Tap **Save** to keep your changes.

Start with `%GREETING% · %IOS%`, or add `%TIME%`, `%DATE%`, `%DAY%`, `%TIMEZONE%` or `%DEVICE%`. `%GREETING%` uses your iPhone's local time zone and shows *Good Noon* in the 12 o'clock hour. The Home Screen editor needs the resident JinSB engine. In non-resident mode, set **Greeting text** in the JinSB settings instead.

The greeting and token idea is based on the supplied Atria Welcome Label example; this is a separate JinSB implementation.

## Tilcayo 1.0

![Tilcayo icon](repo/icons/com.vityaig1.tilcayo.png)

| Play style | What Tilcayo does |
| --- | --- |
| **Dock show** | Runs along the Dock, does flips, jumps across different icons, then comes back for a nap. Tap the cat to wake it if tap reactions are enabled. |
| **Icon parade** | App and folder icons follow the cat in a line. The Dock stays put, and the Home Screen layout is unchanged. |
| **Solo roaming** | Choose **Patrol** for back-and-forth runs, **DVD** for edge bounces, **Wander** for spontaneous turns, or **Aisles** to weave between icons and widgets. |

Drag the cat to pick it up. It leans as you move it and settles on release. With **Dock show** enabled, it jumps back to the Dock. Toggle **Pick up and drag the cat** to disable dragging.

**Icon parade requires Dock show to be off and travel speed to be below 700 pt/s.** You can tune travel speed (20–800 pt/s), stride animation (2–24 frames/s), cat size (30–350%), and the reach of shadows around nearby icon corners.

Both tweaks have a **Star VityaRepo on GitHub** shortcut at the bottom of their JinSB settings. It opens GitHub while the tweak is running; it does not star the repo automatically.

## Updating and troubleshooting

- **An update still says 1.0:** Refresh the source in JinSB. If the installed build doesn't change, remove Tilcayo, install it again from the refreshed source, and tap **Inject**.
- **The icons don't follow:** Turn off **Dock show**, enable **Icon parade**, and check that **Travel speed** is below 700 pt/s.
- **Reporting a bug:** Include your iOS and JinSB versions, the Tilcayo settings you used, and the relevant lines from the JinSB log.

## Build and test locally

From the repository root, with Python 3 and Node.js installed:

```sh
python3 tools/build_repo.py
node tests/tilcayo.cjs
```

- `source/tweaks/` — tweak scripts, settings manifests, and artwork.
- `repo/` — generated JinSB source: catalog, packaged tweaks, and icons served by GitHub Pages.
- `tools/` — build and artwork scripts.
- `tests/` — local checks for package integrity and tweak behavior.
