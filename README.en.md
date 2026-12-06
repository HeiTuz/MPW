<div align="center">

[한국어](README.md) · English

<img src="https://raw.githubusercontent.com/HeiTuz/MPW/main/assets/hero.jpg" alt="MPW — compiles words into results" width="100%">

# MPW

### Compiles image and video requests into **prompts you can actually run.**

MPW turns "make it look nice" into a production brief with composition, lighting, medium, what to preserve, and the target engine's syntax spelled out.

[![Release](https://img.shields.io/github/v/release/HeiTuz/MPW?style=for-the-badge&color=00d8ff&labelColor=0d1117)](https://github.com/HeiTuz/MPW/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/HeiTuz/MPW/ci.yml?branch=main&style=for-the-badge&label=CI&color=00d8ff&labelColor=0d1117)](https://github.com/HeiTuz/MPW/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-00d8ff?style=for-the-badge&labelColor=0d1117)](LICENSE)

</div>

---

## What it is

MPW is a prompt-writing skill for coding agents. Install it as a plugin in Claude Code or Codex (or a ChatGPT workspace), describe the image or video you want in plain words, and it writes a complete, self-contained prompt for the model you are targeting.

- **New images** are written layer by layer: subject, composition, light, material, palette.
- **Edits** state what changes and draw a hard line around what must stay: the original subject, the logo, the lighting match.
- **Video** is written as shots: subject, action, camera and the order things happen in.
- **Conversions** move a prompt from one engine to another while keeping its content and exact copy.

It knows the surfaces and syntax of GPT Image, Seedream, Soul, Midjourney, Nano Banana, Flux, Seedance, Grok Imagine and Genjutsu, and applies engine rules only when they matter. It writes prompts; asking for a prompt never triggers a generation. Coding, business and research prompts are out of scope.

| You say | MPW gives you |
|---|---|
| "Make it look nice" | A scene-level brief with medium, composition, light, material and preservation rules |
| "Just change the background" | A preservation contract: what changes, the target background, and the subject, logo and light match that must not move |
| "Turn it into a video" | A shot brief with subject, action, camera, timing and sound |
| "Port this to Seedream" | The same content in the target engine's syntax, reference slots and parameter limits |

### Fix the axis that is wrong, keep the rest

Want a different tone? Only the tone changes. A different composition? Only the composition. MPW edits the one axis you point at and keeps everything that already worked, instead of rewriting the whole prompt.

### Variations at scale

Repeating one sentence a hundred times is not ideation. For large requests such as "100 reference images in an indie-zine style", the built-in variation compiler combines different compositions, viewpoints, lighting, palettes, materials and spatial rhythms into self-contained prompts, written out as JSONL.

```sh
python3 scripts/compile_image_variations.py --request request.json --count 100 --output variations.jsonl --seed 42
```

Axes listed under `locks` (`composition`, `camera`, `lighting`, `palette`, `surface`, `rhythm`) stay fixed and only the rest vary. Asking for more than the number of unique combinations is reported as an error. This step makes no network calls and does not check image quality.

---

## Examples

```text
Write a Seedream 5.5 portrait prompt: someone holding a coffee cup by the window of a Seoul alley café.
Image 1 is the master reference for face and body.
```

```text
Write a 5-second, locked-camera video prompt: a paper boat on a desk drifting slowly in the wind on a rainy evening.
No dialogue, no music.
```

```text
Write an image edit prompt that keeps this product photo as is and only changes the background to a Seoul alley at dawn.
```

```text
Port this GPT Image prompt to Midjourney V7 syntax.
Keep the aspect ratio and the exact copy.
```

---

## Install

MPW ships as the `mpw@heituz` plugin from the HeiTuz marketplace. Add the marketplace once and future HeiTuz skills install from the same place.

**Claude Code**

```sh
claude plugin marketplace add HeiTuz/heituz-plugins
claude plugin install mpw@heituz
```

**Codex**

```sh
codex plugin marketplace add HeiTuz/heituz-plugins
codex plugin add mpw@heituz
```

**ChatGPT (workspace)**: an admin adds `https://github.com/HeiTuz/heituz-plugins` under Workspace settings → Plugins → Add → Import marketplace.

Open a new session after installing. MPW activates on requests like "write me a prompt"; to call it directly use `/mpw:mpw` in Claude Code, `$mpw:mpw` in Codex, or `@mpw` in ChatGPT.

**Update** with one command. It finds your Claude Code and Codex installs, refreshes the heituz marketplace, pulls the latest `mpw@heituz` and prints the version before and after. Add `--claude` or `--codex` to update one host, `--dry-run` to print the commands only, and use `mpw version` to see what is installed.

```sh
npm install -g --allow-git=all github:HeiTuz/MPW   # installs the mpw command, once
mpw update
```

npm 12 and later block installs from GitHub by default, hence `--allow-git=all`. You can also run it without a global install: `bunx --package github:HeiTuz/MPW mpw update`.

<details>
<summary><b>Other agents: copy the skill into a folder</b></summary>

<br>

For agents without plugin support, copy the same skill payload into any folder:

```sh
bunx --package github:HeiTuz/MPW heituzmpw -- --dest /custom/skills/MPW
```

`--force` reinstalls, `--quiet` installs silently. From a source checkout use `node scripts/install.mjs --dest <path>`, or build the plugin folder itself with `node scripts/build_plugin.mjs --out <dir>`.

</details>

To run the prompts as well, pair MPW with the [HeiTuz app](https://github.com/HeiTuz/heituz-app), which runs them on Grok Imagine, GPT Image and fal nodes.

---

## Tests and evaluation

`npm test` runs the regression suite: the compilers, prompt format checks, install parity and examples. It does not call a writing model, and passing it says nothing about image or video quality. Behavioral evaluation against real writing models is a separate, manual step, described in [docs/evaluation.md](docs/evaluation.md) (in Korean).

## More (in Korean)

- [Writing-model evaluation](docs/evaluation.md)
- [Maintenance notes](docs/maintenance.md): scope changes, validator migration, reference routing
- [Grok Bot text handoff](docs/grok-bot.md)

---

<div align="center">

**A prompt proves its worth in the result.**

MIT License · [HeiTuz](https://github.com/HeiTuz)

</div>
