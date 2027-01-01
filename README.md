# VityaRepo

A [JinSB](https://github.com/34306/jinsb) tweak source for **iOS 27.0–27.2.1**, maintained by **VityaIG1**. Home of **Tilcayo**, the Home Screen cat.

[Browse the catalog](https://vityaig1.github.io/VityaRepo/) · [Source manifest](https://vityaig1.github.io/VityaRepo/repo/repo.json) · [Report an issue](https://github.com/VityaIG1/VityaRepo/issues)

## Install with JinSB

1. Open **JinSB → Sources**, tap **+**, and add this URL:

   ```text
   https://vityaig1.github.io/VityaRepo/repo/repo.json
   ```

2. Install **Tilcayo** from the source, then enable the tweak in **Tweaks**.
3. Tap **Inject** and return to the Home Screen.

## Tilcayo 1.0

![Tilcayo icon](repo/icons/com.vityaig1.tilcayo.png)

| Play style | What Tilcayo does |
| --- | --- |
| **Dock mode** | Runs along the Dock, does flips, jumps across different icons, then comes back for a nap. Tap the cat to wake it if tap reactions are enabled. |
| **Number of Tilcayos** | Set how many cats share your Home Screen, from one to ten. |
| **Roaming** | Choose **Patrol** for back-and-forth runs, **DVD** for edge bounces, **Wander** for spontaneous turns, or **Aisles** to weave between icons and widgets. |

Drag a cat above an app or folder icon and release it to perch there. Pick it up again to move it. If you drop it away from an icon, it resumes roaming or returns to the Dock. Toggle **Drag and perch on icons** to disable dragging.

You can tune movement speed (20–800 pt/s), stride animation (2–24 frames/s), cat size (30–350%), and the reach of shadows around nearby icon corners.

Tilcayo has a **Star VityaRepo on GitHub** shortcut at the bottom of its JinSB settings. It opens GitHub while the tweak is running; it does not star the repo automatically.

## Updating and troubleshooting

- **An update still says 1.0:** Refresh the source in JinSB. If the installed build doesn't change, remove Tilcayo, install it again from the refreshed source, and tap **Inject**.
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
