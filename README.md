<p align="center"><img src="docs/logo.svg" width="96" alt="Chitraqoot logo"></p>

# Chitraqoot

Chitraqoot is a clean, neutral theme for the [Woodpecker CI](https://woodpecker-ci.org) web UI, in light and dark.
It is one CSS file, loaded through Woodpecker's built-in `WOODPECKER_CUSTOM_CSS_FILE` option.
You don't need to fork or rebuild Woodpecker.

| Light | Dark |
| --- | --- |
| ![Pipelines, light](docs/screenshots/pipelines-light.png) | ![Pipelines, dark](docs/screenshots/pipelines-dark.png) |
| ![Pipeline, light](docs/screenshots/pipeline-failure-light.png) | ![Pipeline, dark](docs/screenshots/pipeline-failure-dark.png) |

What it changes:

- zinc greys with Inter and JetBrains Mono, inside a framed app shell
- pipeline and branch lists shown as one table with a header, and a coloured stripe on the left of each pipeline for its status
- quieter navbar, tabs and buttons; the "Run pipeline" button is the one primary button
- an "Active pipelines" sidebar with a header and status stripes
- follows Woodpecker's own light, dark and auto theme setting

## Install

Download the file from the latest release:

```sh
curl -fsSLo /etc/woodpecker/woodpecker-clean.css \
  https://github.com/Novosapiens/woodpecker-clean/releases/latest/download/woodpecker-clean.css
```

Then point the **server** at it.

**Docker Compose**

```yaml
services:
  woodpecker-server:
    image: woodpeckerci/woodpecker-server:v3
    environment:
      - WOODPECKER_CUSTOM_CSS_FILE=/theme/woodpecker-clean.css
    volumes:
      - ./woodpecker-clean.css:/theme/woodpecker-clean.css:ro
```

**Kubernetes (Helm chart)**: put the file in a ConfigMap, mount it into the server pod, and set
`WOODPECKER_CUSTOM_CSS_FILE` to the mounted path.

**Binary / systemd**: `WOODPECKER_CUSTOM_CSS_FILE=/etc/woodpecker/woodpecker-clean.css`.

Restart the server and reload the browser. Woodpecker serves the file at `/assets/custom.css`.
If you already use a custom CSS file, add this theme's contents to it, because Woodpecker loads only one file.

### Light, dark and auto

Woodpecker has a per-user **Theme** setting (User settings → General: light, dark or auto).
It only switches between light and dark; Woodpecker has no way to install or choose other themes.
This theme works with that setting: it gives each of light and dark its own palette, and each user's
choice still decides which one they see. The theme itself is set by the server admin and applies to
everyone on that server.

### Fonts and privacy

The first line of the file `@import`s Inter and JetBrains Mono from Google Fonts. If you don't want
browsers to contact Google, delete that line. The theme then uses the system UI and monospace fonts.
You can also host the fonts yourself and change the `@import` to point at them.

## Customise

All colours are CSS variables at the top of the file: `--ui-*` for the light and dark palettes, and
`--ui-running`, `--ui-success`, `--ui-failure` and so on for pipeline status. Change them there.
The theme maps them onto Woodpecker's own `--wp-*` variables, so the rest of the UI follows along.

## Compatibility

| Woodpecker | Status |
| --- | --- |
| 3.21.x | tested |
| latest 3.x | tested in CI, every week |
| `next` (main branch) | tested in CI, every week, as an early warning |
| 2.x and earlier | not supported |

Woodpecker has no theming API. The theme works by matching the UI's internal markup (Tailwind class
names, routes, nesting) and by overriding its `--wp-*` variables. A Woodpecker release can change
either without notice. When that happens, the affected part of the UI falls back to Woodpecker's
default look; nothing stops working. The tests below exist to catch it early.

## Tests

`npm test` runs the theme against a real Woodpecker in Docker:

1. `test/stack/up.sh` starts Forgejo and a Woodpecker server and agent, with the theme mounted.
2. `test/seed.ts` logs in, creates repositories, a branch, a pull request, a tag, secrets and a cron,
   and runs pipelines that end in every state: success, failure, killed, blocked, error, running and pending.
3. `test/theme.spec.ts` opens 38 pages in light and dark mode, plus the login page and the
   active-pipelines sidebar, and checks that:
   - **every selector in the theme matches an element** on at least one page. A selector that
     matches nothing means Woodpecker's markup changed, and the test lists the exact selector.
   - **every `--wp-*` variable the theme overrides is still defined by Woodpecker**
   - the status stripes, navbar, tabs and app frame have the computed styles the theme sets
   - no page scrolls sideways, at 1440 px and at 390 px wide
4. Screenshots of every page are saved to `test-results/screens/`.

```sh
npm ci
npx playwright install chromium
WOODPECKER_IMAGE_TAG=v3 npm run stack:up   # any woodpecker image tag: v3.21.0, v3, next, ...
npm test
npm run stack:down && rm -rf test/.auth    # reset
```

Seeding takes about three minutes the first time. Later runs reuse the seeded data for about
six hours, until the "running" pipelines finish. After that the setup tells you to reset.
Ports 3100 (Forgejo) and 8100 (Woodpecker) must be free. `npm run test:screenshots` regenerates
the images in `docs/screenshots/`.

## License

[MIT](LICENSE)
