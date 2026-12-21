# TechSfera Lab

Home page for TechSfera Lab. Plain HTML, CSS and JavaScript, with no build step. Vercel serves it as a static site.

- `index.html`: page markup, with the TECHSFERA LAB wordmark inline so it can animate.
- `styles.css`: layout and animation.
- `main.js`: the intro (wordmark → TLAB → header), the auto-cycling card stack, and the Grid/List toggle.
- `stashbar.svg`: Stashbar logo exported from Figma.

To add a product, edit the `products` list at the top of `main.js`.

To run it locally: `python3 -m http.server` in this folder.
