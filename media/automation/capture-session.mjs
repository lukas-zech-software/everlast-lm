import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { start as startRepl } from "node:repl";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const origin = "https://everlast-lm.lukas-zech-software.de";
const accountBar = 96;
const frame = { width: 1920, height: 1080 };
const viewport = { width: frame.width, height: frame.height + accountBar };
const screenshotClip = { x: 0, y: accountBar, ...frame };
const videoCrop = `crop=${frame.width}:${frame.height}:0:${accountBar},fps=30`;
const waitForMs = (ms) => new Promise((done) => setTimeout(done, ms));
const ffmpeg = promisify(execFile);
const packageName = process.env.EVERLAST_MEDIA_PLAYWRIGHT ?? "playwright";
const { chromium } = await import(packageName);
const selfTest = process.argv.includes("--self-test");
const media = fileURLToPath(new URL("../", import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), "everlast-capture-"));
const browser = await chromium
  .launch({
    headless: selfTest,
    executablePath: process.env.EVERLAST_MEDIA_CHROME,
    args: [
      "--lang=en-GB",
      "--force-color-profile=srgb",
      "--disable-notifications",
      "--disable-save-password-bubble",
    ],
  })
  .catch(async (error) => {
    await rm(scratch, { recursive: true, force: true });
    throw error;
  });

const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  colorScheme: "light",
  locale: "en-GB",
  acceptDownloads: false,
});
const page = await context.newPage();

async function ready() {
  const validPage = selfTest ? page.url() === "about:blank" : new URL(page.url()).origin === origin;
  if (
    !validPage ||
    (await page.getByRole("button", { name: "Sign in", exact: true }).isVisible())
  ) {
    throw new Error("Open an authenticated Everlast LM view before starting capture.");
  }
  await page.evaluate(async () => {
    const { document, requestAnimationFrame } = globalThis;
    await document.fonts.ready;
    const active = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          Number.isFinite(animation.effect?.getComputedTiming().endTime),
      );
    await Promise.allSettled(active.map((animation) => animation.finished));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

function slug(name) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error("Use a lowercase, hyphen-separated asset name.");
  }
  return name;
}

async function still(name) {
  await page.mouse.move(viewport.width - 1, viewport.height - 1);
  await ready();
  const output = join(scratch, `${slug(name)}.png`);
  await page.screenshot({
    path: output,
    type: "png",
    clip: screenshotClip,
    animations: "allow",
    caret: "hide",
  });
  return output;
}

async function take(name, action) {
  await ready();
  const output = join(scratch, `${slug(name)}.webm`);
  const started = performance.now();
  const clicks = [];
  const click = async (target) => {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("Target is outside the visible page.");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y, { steps: 18 });
    if (y >= accountBar)
      clicks.push({ seconds: (performance.now() - started) / 1000, x, y: y - accountBar });
    await page.mouse.click(x, y);
  };
  await page.screencast.start({ path: output, size: viewport, quality: 96, fps: 30 });
  try {
    await action({ page, click, wait: waitForMs });
  } finally {
    await page.screencast.stop();
  }
  const timings = join(scratch, `${slug(name)}.clicks.json`);
  await writeFile(timings, `${JSON.stringify(clicks, null, 2)}\n`);
  return { output, timings };
}

async function acceptStill(name) {
  const filename = slug(name);
  for (const folder of ["original", "web"])
    await mkdir(join(media, "screenshots", folder), { recursive: true });
  const image = join(scratch, `${filename}.png`);
  const original = join(media, "screenshots", "original", `${filename}.png`);
  const web = join(media, "screenshots", "web", `${filename}.webp`);
  await ffmpeg("ffmpeg", [
    "-v",
    "error",
    "-n",
    "-i",
    image,
    "-map_metadata",
    "-1",
    "-frames:v",
    "1",
    original,
  ]);
  await ffmpeg("cwebp", [
    "-quiet",
    "-metadata",
    "none",
    "-lossless",
    "-z",
    "8",
    original,
    "-o",
    web,
  ]);
  return { original, web };
}

async function acceptClip(name, { start = "0", duration } = {}) {
  const filename = slug(name);
  if (!duration) throw new Error("Supply the duration of the reviewed range.");
  const output = join(media, "recordings", `${filename}.mp4`);
  await mkdir(resolve(media, "recordings"), { recursive: true });
  await ffmpeg("ffmpeg", [
    "-v",
    "error",
    "-n",
    "-ss",
    String(start),
    "-i",
    join(scratch, `${filename}.webm`),
    "-t",
    String(duration),
    "-map_metadata",
    "-1",
    "-an",
    "-vf",
    videoCrop,
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    output,
  ]);
  return output;
}

if (selfTest) {
  try {
    await page.setContent('<button style="margin:36px">Check the capture transport</button>');
    const image = await still("transport-check");
    const clip = await take("transport-check", async ({ click, wait }) => {
      await wait(600);
      await click(page.getByRole("button", { name: "Check the capture transport" }));
      await wait(750);
    });
    const cropped = join(scratch, "transport-check.mp4");
    await ffmpeg("ffmpeg", [
      "-v",
      "error",
      "-i",
      clip.output,
      "-vf",
      videoCrop,
      "-an",
      "-c:v",
      "libx264",
      cropped,
    ]);
    const dimensions = "stream=codec_name,width,height,r_frame_rate";
    for (const output of [image, cropped]) {
      const probe = await ffmpeg("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        dimensions,
        "-of",
        "csv=p=0",
        output,
      ]);
      process.stdout.write(probe.stdout);
      if (!probe.stdout.includes("1920,1080"))
        throw new Error("Capture transport did not produce Full HD.");
    }
  } finally {
    await browser.close();
    await rm(scratch, { recursive: true, force: true });
  }
} else {
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  process.stdout.write(
    "Everlast LM browser opened. Sign in manually if prompted. Capture starts only on command.\n",
  );
  process.stdout.write(
    "Commands include page, ready(), still(name), take(name, action), acceptStill(name), acceptClip(name, range).\n",
  );
  const repl = startRepl({ prompt: "everlast-media> " });
  Object.assign(repl.context, {
    page,
    ready,
    wait: waitForMs,
    still,
    take,
    acceptStill,
    acceptClip,
  });
  repl.on("exit", async () => {
    await browser.close();
    await rm(scratch, { recursive: true, force: true });
  });
}
