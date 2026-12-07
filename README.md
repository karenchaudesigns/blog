# Karen Chau Designs Blog (`blog.karenchaudesigns.com`)

Static Jekyll blog hosted on GitHub Pages with a local-only browser editor.

## Local Editor Workflow (with Direct Push to GitHub)
1. Run `node editor/server.js` from the repo root (no `npm install` needed).
2. Open `http://127.0.0.1:3001` in your browser.
3. Write or edit posts using the live preview and building blocks.
4. Click **Save & Push** to save directly to `_posts/`, commit, and push to GitHub (or **Save to `_posts/`** to save locally without pushing).

> `editor/` and `_templates/` are listed under `exclude:` in `_config.yml`, so they remain in the public repo without being published to the live site.
