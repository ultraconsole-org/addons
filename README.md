# UltraConsole addons

Official addons for [UltraConsole](https://github.com/ultraconsole-org/ultraconsole), and the SDK to build your own.

| Addon | What it does |
| --- | --- |
| [Events](events) | Runs workflow steps when a server starts, stops, crashes, fills up, lags or prints a line. |

## Installing

Open **Marketplace** in the panel, pick an addon and run the command it shows on the panel's machine:

```sh
sudo ultraconsole addon install events
```

The command checks the signature of the catalog and the SHA-256 of the package, shows what the addon can do and asks before installing. The panel loads it a few seconds later, without restarting. `update` and `remove` work the same way.

## How an addon is made

An addon is a folder with an `addon.json` and up to three built files:

- `server.wasm` — its logic (register it with `uc.Serve` from `init`; `main` never runs), a WebAssembly module the panel runs sandboxed. It only reaches the panel through the calls in [`sdk/uc`](sdk/uc), and each call is checked against the `capabilities` in `addon.json`: `db` (its own SQLite database), `servers.read`, `console.read`, `workflows.run` and `notify`.
- `ui.js` — its pages, an ES module that exports `mount(element, ctx)`. It uses the panel's React through [`sdk/vite`](sdk/vite).
- `ui.css` — its styles (utilities only; the panel provides the base and component styles).

`permissions` in `addon.json` are added to the panel's roles as `addon.<id>.<key>`. The panel's owner has them all, and the addon's **Permissions** tab assigns them to roles. Removing the addon doesn't delete roles.

### Build

Go 1.24 or newer and Node 22:

```sh
scripts/pack.sh events
```

The package lands in `dist/events-<version>.tar.gz` with its `.sha256`.

### Release

Push a tag `<addon>-v<version>` matching `addon.json`. The release workflow builds the package, scans it, attests where it was built and publishes it. Then a pull request to [ultraconsole-org/registry](https://github.com/ultraconsole-org/registry) adds the version to the catalog.
