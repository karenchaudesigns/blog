# Karen Chau Designs Blog (`blog.karenchaudesigns.com`)

Static Jekyll blog hosted on GitHub Pages with a local-only browser editor.

## Local Editor Workflow
1. Open `editor/blog-editor.html` in Chrome or Edge.
2. Click **Connect Local _posts/ Folder** and choose this repo's `_posts/` folder.
3. Write or edit posts using the live preview and building blocks, then click **Save to _posts/**.
4. Commit and push to GitHub (`git add . && git commit -m "New post" && git push`) to publish live.

> `editor/` and `_templates/` are listed under `exclude:` in `_config.yml`, so they remain in the public repo without being published to the live site.
