# panysaurusrex — RUN Creator Hub & Blog

A public, self-contained RUN-hosted example app showing how a RUN creator can publish a game catalog and studio blog for a shared **RUN Player Subscription** across multiple participating games.

- **Games (`#/games`)**: Lists participating games, each title's subscriber perk, and a **Play** button wired to `RundotGameAPI.navigateToGame(gameId)`.
- **Creator Profile**: Header and empty-state buttons wired to `RundotGameAPI.navigateToRunPage({ page: 'profile', username })`.
- **Blog (`#/blog`, `#/blog/<slug>`)**: Static, dated studio updates with direct URL reload, browser Back navigation, and missing-post recovery.
- **No billing or account state**: Subscription checkout and management stay inside RUN. This hub reads only static `public/content.json` and makes zero external network requests.

## Quick start

```bash
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run check:public
```

For local interactive development:

```bash
npm run dev
```

## Adapting for your own creator hub

1. **Set your creator name, username, and intro** in `public/content.json`:
   - `creator`: Your display name.
   - `username`: Your RUN creator username **without** a leading `@` (validated against `^[A-Za-z0-9_-]{1,38}$` and non-reserved RUN profile routes).
   - `intro`: One or two sentences describing your games and creator subscription.
2. **Add a participating game** to the `games` array in `public/content.json`:
   ```json
   {
     "slug": "my-game-slug",
     "name": "My Game",
     "benefit": "Short description of the in-game perk while subscribed",
     "gameId": "YOUR_PUBLIC_RUN_GAME_ID"
   }
   ```
   - `slug` must be unique lowercase kebab-case.
   - `gameId` must be a valid public RUN game ID (`^[A-Za-z0-9_-]{6,64}$`).
   - **Verify the destination in RUN** before publishing: launch this app inside RUN, click **Play**, and confirm it opens the intended listed game and that the described perk matches the live game's `subscriptions.config.json`.
3. **Add a dated blog post** to the `posts` array in `public/content.json`:
   ```json
   {
     "slug": "launch-notes",
     "date": "2026-12-21",
     "title": "Launch notes",
     "summary": "One-sentence summary shown on the blog index.",
     "paragraphs": [
       "First paragraph.",
       "Second paragraph."
     ]
   }
   ```
   - Posts are sorted newest-first automatically by `date` (`YYYY-MM-DD`).
4. **Remove a listing**: Delete the game object from `games` (or post from `posts`) in `public/content.json` and re-run the checks below. When `games` is empty, the hub displays a clean empty state pointing players to your RUN profile and blog.
5. **Verify before publishing**:
   ```bash
   npm run typecheck && npm run build && npm test && npm run test:e2e && npm run check:public
   ```

## License & Notices

This project is public source for RUN under the **RUN Supplemental License** (`SEE LICENSE IN ../../LICENSE.md`). Covered Series and contributor materials convert to MIT on **January 1, 2028**. Prior to that date, Section 4 of [`../../LICENSE.md`](../../LICENSE.md) restricts using covered materials in a non-RUN version without written permission from the relevant rights holders. See [`NOTICES.md`](./NOTICES.md) for asset and dependency credits.
