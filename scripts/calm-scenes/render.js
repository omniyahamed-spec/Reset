// Renders the calm scenes to public/calm-1.jpg … calm-5.jpg (1600×1600, JPEG q86).
// node scripts/calm-scenes/render.js
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent("<canvas id=c width=1600 height=1600></canvas>");
  await p.addScriptTag({ path: path.join(__dirname, "scenes.js") });
  const n = await p.evaluate(() => window.CALM_SCENES.length);
  for (let i = 0; i < n; i++) {
    const url = await p.evaluate((i) => {
      const c = document.getElementById("c"), ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = "none"; ctx.globalAlpha = 1; ctx.clearRect(0, 0, 1600, 1600);
      window.CALM_SCENES[i](ctx, 1600, 1600);
      return c.toDataURL("image/jpeg", 0.86);
    }, i);
    const out = path.join(__dirname, "../../public", `calm-${i + 1}.jpg`);
    fs.writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
    console.log(out, Math.round(fs.statSync(out).size / 1024) + " KB");
  }
  await b.close();
})();
