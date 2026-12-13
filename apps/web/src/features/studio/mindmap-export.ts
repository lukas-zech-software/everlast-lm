import type {
  StudioInfographicExportScene,
  StudioMindmapExportScene,
} from "@everlast-lm/contracts";
import { downloadBlob } from "../../lib/download.ts";

/**
 * SVG download and `2x` Canvas PNG conversion of a server-built mindmap or infographic scene (FR-ST-09,
 * FR-ST-17, NFR-SEC-02; [019-multimodal-analytics] T044).
 */

type SvgScene = StudioMindmapExportScene | StudioInfographicExportScene;

async function rasterizeSvgToPng(scene: SvgScene): Promise<Blob> {
  const width = Math.round(scene.width * scene.scale);
  const height = Math.round(scene.height * scene.scale);
  const url = URL.createObjectURL(new Blob([scene.svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.addEventListener("load", () => resolve());
      image.addEventListener("error", () => reject(new Error("The PNG could not be created.")));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The PNG could not be created.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The PNG could not be created."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadSvgScene(scene: SvgScene): Promise<void> {
  const blob =
    scene.format === "svg"
      ? new Blob([scene.svg], { type: "image/svg+xml;charset=utf-8" })
      : await rasterizeSvgToPng(scene);
  downloadBlob(blob, scene.filename);
}
