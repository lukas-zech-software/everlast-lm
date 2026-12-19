import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const media = fileURLToPath(new URL("../", import.meta.url));
const project = join(media, "hyperframes");
const still = (name, duration, fit = "top") => ({ name, duration, fit, kind: "still" });
const video = (name, duration, fit = "contain", click, offset = 0) => ({
  name,
  duration,
  fit,
  click,
  offset,
  kind: "video",
});
const cut = (id, label, title, deck, sequence) => ({ id, label, title, deck, ...sequence });

const scenes = [
  cut("opening", "PRODUCT WALKTHROUGH", "Everlast LM", "From sources to understanding.", {
    shots: [still("workspace", 5, "side")],
    layout: "cover",
  }),
  cut(
    "research",
    "RESEARCH WORKSPACE",
    "Bring your sources together",
    "Two documents describe one fictional library pilot.",
    { shots: [video("notebook-open", 5.1, "top"), still("sources", 5.9)] },
  ),
  cut(
    "grounding",
    "GROUNDED CHAT",
    "Ask a question about your sources",
    "When can students use the evening study room?",
    {
      shots: [
        video("ask-question", 7, "composer"),
        video("grounded-answer", 3.8, "top"),
        still("answer", 6.2),
      ],
    },
  ),
  cut(
    "citation",
    "CITATION VERIFICATION",
    "Read the original passage",
    "The citation opens the opening-hours PDF beside the answer.",
    { shots: [video("citation-open", 9.5, "top"), still("citation", 4.5)] },
  ),
  cut(
    "scope",
    "CONTEXT CONTROL",
    "Ask again with one source selected",
    "The same conversation stays open. Opening hours is deselected.",
    {
      shots: [
        video("source-scope", 12.8, "contain", { t: 1.05, x: 363.3, y: 263.6 }),
        still("scope", 7.2),
      ],
    },
  ),
  cut(
    "connections",
    "VISUAL KNOWLEDGE",
    "Explore the pilot as a mind map",
    "Expand Operating Hours to see how the schedule connects.",
    { shots: [video("mind-map", 8.5), still("mind-map", 4.5, "right")], layout: "detail" },
  ),
  cut(
    "learning",
    "ACTIVE LEARNING",
    "Turn the material into practice",
    "Learning Overview combines cited material, questions and flashcards.",
    {
      shots: [video("learning-overview", 4), video("quiz", 7.5), video("flashcards", 4.5)],
      layout: "detail",
    },
  ),
  cut(
    "outro",
    "EVERLAST LM",
    "Built through agentic software engineering",
    "Explore the engineering behind Everlast LM.",
    { shots: [still("workspace", 9, "side")], layout: "cover", engineering: true },
  ),
];

const teaser = [
  cut("teaser-open", "PRODUCT WALKTHROUGH", "Everlast LM", "From sources to understanding.", {
    shots: [still("workspace", 4.2, "side")],
    layout: "cover",
  }),
  cut("teaser-cite", "GROUNDED CHAT", "Check the original passage", "", {
    shots: [video("citation-open", 4.6, "top", undefined, 0.6)],
  }),
  cut("teaser-scope", "CONTEXT CONTROL", "Change the source selection", "", {
    shots: [video("source-scope", 4.5, "contain", undefined, 1)],
  }),
  cut("teaser-map", "VISUAL KNOWLEDGE", "Explore your sources visually", "", {
    shots: [video("mind-map", 4.7, "contain", undefined, 2)],
    layout: "detail",
  }),
];

const copySources = new Map();
const esc = (s) =>
  s.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
const round = (n) => Math.round(n * 1000) / 1000;
const durationOf = (scene) => round(scene.shots.reduce((sum, shot) => sum + shot.duration, 0));
const safeCss = `#root{position:absolute;inset:0;overflow:hidden;background:#eaf1fa}`;

function shotMarkup(scene) {
  let start = 0;
  return scene.shots
    .map((shot, index) => {
      const id = `${scene.id}-shot-${index + 1}`;
      const filename = `${shot.name}.${shot.kind === "video" ? "mp4" : "png"}`;
      const folder = shot.kind === "video" ? "recordings" : "stills";
      const source = `assets/${folder}/${filename}`;
      copySources.set(
        source,
        join(media, shot.kind === "video" ? "recordings" : "screenshots/original", filename),
      );
      const marker = shot.click
        ? `<div id="${scene.id}-click" class="clip magnifier" data-layout-allow-overlap data-start="${round(start + shot.click.t - 0.13)}" data-duration="1.25" data-track-index="3" style="left:${round((1712 - 1920 * (740 / 1080)) / 2 + shot.click.x * (740 / 1080))}px;top:${round(shot.click.y * (740 / 1080))}px"><span></span></div>`
        : "";
      const common = `id="${id}" class="clip shot shot--${shot.fit}" data-layout-allow-overlap data-start="${round(start)}" data-duration="${shot.duration}" data-track-index="1" src="${source}"`;
      start += shot.duration;
      return [
        shot.kind === "video"
          ? `<video ${common} data-media-start="${shot.offset}" data-hf-media-start-basis="local" muted playsinline preload="auto"></video>`
          : `<img ${common} alt="" data-hold="reading time">`,
        marker,
      ].join("\n");
    })
    .join("\n      ");
}

function makeScene(scene) {
  const duration = durationOf(scene);
  const title = esc(scene.title);
  const stage = shotMarkup(scene);
  const button = scene.engineering
    ? '<p class="byline">Product goals and verification criteria by Lukas Zech. Implementation and tests by coding agents.</p>'
    : "";
  const firstStill = scene.shots.findIndex((shot) => shot.kind === "still");
  const camera =
    firstStill < 0
      ? ""
      : `\n    timeline.fromTo("#${scene.id}-shot-${firstStill + 1}", {scale:1}, {scale:1.027, transformOrigin:"58% 34%", duration:${scene.shots[firstStill].duration}, ease:"sine.inOut"}, ${round(scene.shots.slice(0, firstStill).reduce((sum, shot) => sum + shot.duration, 0))});`;
  const pointer = scene.shots.some((shot) => shot.click)
    ? `\n    timeline.fromTo("#${scene.id}-click span", {scale:.68, opacity:0}, {scale:1, opacity:1, duration:.28, ease:"power2.out"}, .92);\n    timeline.to("#${scene.id}-click span", {opacity:0, scale:1.24, duration:.35}, 1.64);`
    : "";
  return `<template>
  <style>${safeCss}</style>
  <div id="root" class="scene scene--${scene.layout ?? "wide"}" data-composition-id="${scene.id}" data-width="1920" data-height="1080">
    <div id="${scene.id}-copy" class="clip scene-copy" data-start="0" data-duration="${duration}" data-track-index="2">
      <div class="copy-inner">
        <p class="section-label">${esc(scene.label)}</p>
        <h1>${title}</h1>
        ${scene.deck ? `<p class="deck">${esc(scene.deck)}</p>` : ""}
        ${button}
      </div>
    </div>
    <div class="screen" data-layout-allow-overlap data-layout-allow-overflow>
      ${stage}
    </div>
  </div>
  <script>
    const timeline = gsap.timeline({ paused: true });
    timeline.fromTo("#${scene.id}-copy .copy-inner", {y:11}, {y:0, duration:.55, ease:"power2.out"}, 0);${camera}${pointer}
    window.__timelines["${scene.id}"] = timeline;
  </script>
</template>
`;
}

function makeRoot(id, list) {
  let start = 0;
  const hosts = list.map((scene) => {
    const duration = durationOf(scene);
    const host = `    <div id="${scene.id}" class="clip host" data-composition-id="${scene.id}" data-composition-src="compositions/${scene.id}.html" data-start="${round(start)}" data-duration="${duration}" data-track-index="0" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`;
    start += duration;
    return host;
  });
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=1920, height=1080">
  <title>Everlast LM • ${id === "main" ? "Product walkthrough" : "Teaser"}</title>
  <link rel="stylesheet" href="assets/editorial.css">
  <script src="assets/vendor/gsap.min.js"></script>
</head>
<body>
  <main id="root" data-composition-id="${id}" data-start="0" data-duration="${round(start)}" data-width="1920" data-height="1080" data-fps="30">
${hosts.join("\n")}
  </main>
  <script>
    window.__timelines = window.__timelines || {};
    window.__timelines["${id}"] = gsap.timeline({ paused: true });
  </script>
</body>
</html>
`;
}

const style = `*{box-sizing:border-box}
html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#eaf1fa}
body{font-family:Inter,Arial,sans-serif;color:#14263f}
h1,p{margin:0}
.host{position:absolute;inset:0;overflow:hidden}
.scene{--ink:#14263f;--sub:#3f516c;--blue:#245aa5}
.scene-copy{position:absolute;z-index:3;left:192px;top:104px;width:1536px}
.section-label{font-size:28px;font-weight:700;letter-spacing:.08em;color:var(--blue);line-height:1.1}
h1{font-size:58px;font-weight:760;letter-spacing:-.036em;line-height:1.04;margin-top:8px;color:var(--ink)}
.deck{font-size:31px;color:var(--sub);line-height:1.2;margin-top:7px}
.screen{position:absolute;left:104px;top:269px;width:1712px;height:740px;border-radius:20px;overflow:hidden;background:#f8fbff;box-shadow:0 12px 30px #1d3d6824}
.shot{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.shot--top{object-fit:cover;object-position:50% 0}
.shot--side{object-fit:contain;object-position:center}
.shot--composer{object-fit:contain;object-position:center}
.scene--detail .scene-copy{left:192px;top:305px;width:715px}
.scene--detail h1{font-size:76px;line-height:.98}
.scene--detail .deck{font-size:36px;margin-top:22px;max-width:620px}
.scene--detail .screen{left:1120px;top:114px;width:520px;height:850px}
.scene--detail .shot--right{left:-1900px;top:-120px;width:2448px;height:1377px;object-fit:fill}
.scene--cover .scene-copy{left:192px;top:318px;width:655px}
.scene--cover h1{font-size:86px;line-height:.98;letter-spacing:-.051em}
.scene--cover .deck{font-size:38px;line-height:1.15;margin-top:22px}
.scene--cover .screen{left:848px;top:246px;width:1008px;height:567px;border-radius:22px;border:1px solid #d7e3f2}
.byline{margin-top:30px;font-size:28px;line-height:1.24;color:var(--sub);max-width:575px}
.magnifier{position:absolute;z-index:5;width:52px;height:52px;margin-left:-26px;margin-top:-26px;pointer-events:none}
.magnifier span{display:block;width:52px;height:52px;border:4px solid #215eac;border-radius:50%;box-shadow:0 0 0 6px #ffffffb8;opacity:0}
`;

async function build(entry, id, list) {
  const compositions = join(entry, "compositions");
  const assets = join(entry, "assets");
  copySources.clear();
  await mkdir(compositions, { recursive: true });
  await mkdir(assets, { recursive: true });
  for (const scene of list) {
    await writeFile(
      join(compositions, `${scene.id}.html`),
      makeScene(scene).replace(/[ \t]+$/gm, ""),
    );
  }
  await writeFile(join(entry, "index.html"), makeRoot(id, list));
  await writeFile(join(assets, "editorial.css"), style);
  if (!process.argv.includes("--markup-only")) {
    for (const [asset, file] of copySources) {
      const dest = join(entry, asset);
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(file, dest);
      process.stdout.write(`${relative(media, dest)}\n`);
    }
  }
}

await build(project, "main", scenes);
const teaserProject = join(project, "teaser");
await build(teaserProject, "teaser", teaser);
await mkdir(join(teaserProject, "assets/vendor"), { recursive: true });
await copyFile(
  join(project, "assets/vendor/gsap.min.js"),
  join(teaserProject, "assets/vendor/gsap.min.js"),
);
await copyFile(join(project, "hyperframes.json"), join(teaserProject, "hyperframes.json"));
