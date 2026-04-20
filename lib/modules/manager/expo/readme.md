Renovate supports updating dependencies in [Expo](https://expo.dev) React Native projects.

The Expo manager takes over from the `npm` and `bun` managers for any `package.json` that lists `expo` in its `dependencies` or `devDependencies`.

Expo ships a per-SDK compatibility matrix in [`bundledNativeModules.json`](https://github.com/expo/expo/blob/main/packages/expo/bundledNativeModules.json), which maps the installed SDK to the specific versions (or ranges) of Expo packages and selected third-party React Native libraries known to work with that SDK.

At extract time, Renovate fetches this matrix for the SDK version detected in `package.json` (e.g. `expo: "~52.0.0"` → `sdk-52`) and, for every dependency that appears in the matrix, constrains lookup to the matching range via `allowedVersions`.
As a result:

1. Renovate will only propose updates that stay within the SDK-compatible range.
2. Dependencies that are not listed in the matrix are updated as usual.
3. No call is made to the Expo CLI — the `bundledNativeModules.json` data is the single source of truth.

After updating `package.json`, Renovate regenerates the lockfile using the package manager detected from the sibling lockfile (`bun.lock`, `yarn.lock`, `pnpm-lock.yaml`, or `package-lock.json`).
`--ignore-scripts` is forwarded to the install command when Renovate's `allowScripts` / `ignoreScripts` settings require it.

Note that this manager does not auto-fix pre-existing drift between `package.json` and the compatibility matrix: if your lockfile currently points to versions outside the SDK range, Renovate will propose an update to bring them back inside.
