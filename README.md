# Abyss

An Obsidian plugin that shows your vault as glowing particles. Every note is a star, every link a thread, and the whole cloud forms shapes — a galaxy, a brain, Saturn, your own logo, the album cover of the song you are playing — and reacts to the music coming out of your computer.

![The vault as a galaxy](docs/galaxy.png)

| | |
|---|---|
| ![Saturn](docs/saturn.png) | ![Brain](docs/brain.png) |

The screenshots show a made-up demo vault.

## What it does

- **About 50 shapes.** Clusters, galaxy, jellyfish, brain, DNA, black hole, solar system and more, with a slow, eased journey from one shape to the next.
- **Your own shapes.** Add an image or a logo, or type a word, and the notes form it.
- **Music reaction.** Listens to a sound output you choose and reacts to hits (kick, snare, hi-hat), pitch and stereo balance rather than to loudness. A calm song glows and drifts; a hard one gets pressure waves and flashes. Each effect can be switched on or off on its own.
- **Song parts.** Tells calm parts, build-ups, drops, lifts, breaks, intro and outro apart, and remembers each song it has heard: the next time, the drops land on the beat.
- **Sound shapes.** Equalizer, spectrum, waveform, piano (with the notes being played), drum kit, concert and others.
- **Album cover as a shape.** The cover of the track that is playing, drawn in particles. The song's parts shape it (a build-up lifts points off, a drop throws it apart, the outro runs down like sand), its colours fill the room, it is drawn as the song plays, the covers played before it stay beside it, and the line being sung can be shown under it. Each of these has its own switch.
- **Getting around.** Drag to pan, scroll to zoom, click a note to fly to it and click again to open it. Search by name or `#tag`.
- **Modes.** Shuffle, presentation mode (full screen), a flight from note to note, time travel through the vault's history, and recording to a video file.
- **Stand still.** Press `X` and nothing moves by itself, so you can read the notes. Speed, the shapes' own motion and the camera rotation each have a slider that goes down to off.
- **Easy on the machine.** The picture is drawn at the screen's refresh rate while the heavy work runs at 60 per second, and the view idles when another window is in use.

Everything is set in the panel that opens with `C`.

## Requirements

- Obsidian 1.4 or later, desktop only.
- **Windows** for the music reaction on a chosen output, the album cover and the song memory. They use two small PowerShell scripts (`audio.ps1`, `nowplaying.ps1`) that the plugin starts while those settings are on. Everything else works without them.

## Install

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/abyss-view/`.
3. In Obsidian, open Settings → Community plugins and enable **Abyss**.
4. Open it from the ribbon icon or with the command **Abyss: Open**.

## Keys

| Key | Does |
|---|---|
| `C` | customize panel |
| `Space`, `←`, `→` | next / previous shape |
| `A` | next animation |
| `S` | shuffle |
| `V` | presentation mode |
| `F` | flight |
| `M` | music reaction |
| `T` | time travel |
| `R` | record |
| `X` | stand still |
| `H` | home |
| `/` | search |
| `L` | training: record a song with your own marks (keys `1`–`5`) |

## As a desktop wallpaper

The same renderer runs as a [Wallpaper Engine](https://www.wallpaperengine.io/) web wallpaper: the particles fill the desktop, with the clock and date above and the track that is playing below. While music plays, its album cover is the shape. Wallpaper Engine supplies the sound and the track, so no helper scripts are involved.

1. Run `python build.py dist`.
2. In Wallpaper Engine, open the Wallpaper Editor and drag `dist/wallpaper/index.html` onto "Create Wallpaper".
3. Shape, clock, track, brightness, dust and the rest are set in the wallpaper's properties.

It shows the made-up vault unless there is a `data.js` from `export_data.py` next to `build.py` when you build.

## Folder colours

Every top folder gets a colour worked out from its name. To choose the colours yourself, put a `palette.json` next to `main.js` (see `palette.example.json`) and reload Obsidian.

## Privacy

Nothing leaves your computer unless you switch lyrics on.

- `audio.ps1` listens to one sound output through Windows loopback and hands the plugin loudness numbers per frequency band. The sound itself is never saved.
- `nowplaying.ps1` reads what Windows already shows in its media controls: title, artist, cover and position.
- **Lyrics are the one exception, and they are off by default.** With "Lyrics" switched on, the title and artist of the track are sent to [lrclib.net](https://lrclib.net) to find the words.
- What the plugin learns about a song (its quietest and fullest level, and where its drops are) is saved in the plugin's own settings file in your vault.

## Build

No build tools are needed beyond Python 3.

```
python build.py dist
```

This joins `core.js` (the renderer) and `wrapper.js` (the Obsidian part) into `dist/main.js`, and copies `styles.css` and `manifest.json`.

To try the renderer without Obsidian, open `test.html` in a browser. It shows the made-up vault in `demo-data.js`. To see your own vault there instead, run `python export_data.py <vault folder> data.js`.

## License

MIT, see [LICENSE](LICENSE).
