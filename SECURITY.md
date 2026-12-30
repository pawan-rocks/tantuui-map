# Security policy

## Reporting a problem

Please report security problems privately, not in a public issue: open a private security advisory in this repository (GitHub: Security, then "Report a vulnerability"). Include the version, what you did, what you expected and what happened. We aim to answer within 3 working days and to fix confirmed problems in the next release.

## Supported versions

Only the latest release of `@tantuui/maps` gets security fixes while the package is below 1.0.

## What the library does and does not do

- It never turns feature data, names, URLs or search results into HTML. Text is set with `textContent`; popups and tooltips take text or an element you build. ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function` and `document.write` in the library source.
- It makes network requests only to: the tile servers you choose (OpenStreetMap, OpenTopoMap and Esri for the presets), Nominatim (search) and OSRM (directions) when you use those services, and URLs you pass to it. All of them can be replaced. The check `npm run security` lists every host found in the published code and fails on a new one.
- Colors, class names and theme values you pass are checked before they are written into CSS.
- All India boundary and pincode data is inside the package. Nothing is downloaded at run time for it.

## How the supply chain is protected

| Risk | Control |
|---|---|
| A bad version of a dependency | The package has two runtime dependencies (`polygon-clipping` and its two small helpers). Every dependency is pinned to an exact version, and the lockfile pins the rest with integrity hashes. Dependabot proposes updates; the dependency review blocks known-vulnerable or disallowed-license changes. |
| Install scripts | `.npmrc` sets `ignore-scripts=true`; CI installs with `npm ci --ignore-scripts`. The published package has no scripts. |
| A tampered build | npm publishes with provenance (`--provenance`), so a release is linked to the commit and workflow that built it. Workflows use the least permissions and every action is pinned to a commit SHA. |
| A bad data download | `scripts/data-sources.json` pins each data source to a commit and a SHA-256; the build scripts refuse a file that does not match. The generated data is committed and reviewed as code. |
| Unknown contents | `npm run sbom` writes a CycloneDX software bill of materials. `npm run security` checks the lockfile, pins, workflows, licenses, audit result and package contents. |

Run the checks yourself: `npm run security`.
