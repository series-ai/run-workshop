# Skyriver — Third-Party Notices

Skyriver generates its buildings, vehicles, and lighting in code. Building names
use font outlines from the installed three.js package. The game uses these
third-party packages and font data:

## three.js

- Package: [`three`](https://www.npmjs.com/package/three) (`~0.170.0`)
- License: MIT — © 2010-2024 three.js authors
- Used under the MIT license; this notice and the upstream license text
  (reproduced in the installed package) are retained in build output with
  legal-comment preservation enabled.

## RUN Syncplay & RUN Game SDK

- Packages: `@series-inc/rundot-syncplay` (`6.0.0-rc.74`),
  `@series-inc/rundot-game-sdk` (`5.29.1`) — Series Entertainment, Inc.
- License: RUN Repository Supplemental License v1.0
- Platform components bundled with this game remain under their original
  license; notices are preserved in the build output.

See the repository-root `LICENSE.md` and `THIRD_PARTY_NOTICES.md` for the full
license framework.

## Building name fonts

- Helvetiker Bold and Optimer Bold: Copyright (c) 2004 MAGENTA Ltd.
  The MgOpen permission notice is in
  [public/notices/mgopen-font-license.txt](public/notices/mgopen-font-license.txt).
- Droid Sans Mono: Copyright (c) 2005–2008 The Android Open Source Project.
  The upstream README and Apache License 2.0 text are in
  [public/notices/droid-font-notice.txt](public/notices/droid-font-notice.txt).

The fonts come from `three/examples/fonts`. Vite copies these notice files into
the build. The game generates solid letter geometry from the font outlines.
