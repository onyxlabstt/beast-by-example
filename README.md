# Beast By Example app
A static web app for GitHub Pages, with a Supabase project (`beast-by-example`) behind it.
- `app.js` screens and data, `video.js` shrinks uploads, `fig.js` moving demo figures, `sw.js` offline support.
- `config.js` holds the public key only. Never add a secret or service key to this repo.
- Accounts are invite only. The `access` function handles invites, password links and deleting accounts.
- Bundled libraries: supabase-js (MIT), Mediabunny (MPL-2.0), Zilla Slab and Figtree fonts (OFL).
- Publish: Settings > Pages > Deploy from a branch > main, root.
