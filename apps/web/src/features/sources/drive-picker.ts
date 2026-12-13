/**
 * Browser-side Google Picker loader (FR-SI-01 Subset B, D11).
 * Uses the user-scoped short-lived `access_token` minted by `GET /api/connections/google-drive/:id/picker-token`
 * together with the public `api_key` and `app_id` so the Picker selects a Docs/Slides file ID cleanly.
 */

export interface DrivePickerLaunchConfig {
  accessToken: string;
  apiKey: string;
  appId: string;
}

interface GoogleDocsView {
  setMimeTypes: (mimeTypes: string) => GoogleDocsView;
}

interface GooglePickerInstance {
  setVisible: (visible: boolean) => void;
}

interface GooglePickerCallbackData {
  action: string;
  docs?: Array<{ id: string; name?: string }>;
}

interface GooglePickerBuilder {
  addView: (view: GoogleDocsView) => GooglePickerBuilder;
  setOAuthToken: (token: string) => GooglePickerBuilder;
  setDeveloperKey: (key: string) => GooglePickerBuilder;
  setAppId: (appId: string) => GooglePickerBuilder;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilder;
  build: () => GooglePickerInstance;
}

interface GooglePickerWindow {
  gapi?: {
    load: (name: string, options: (() => void) | { callback: () => void }) => void;
  };
  google?: {
    picker?: {
      ViewId: { DOCS: string };
      Action: { PICKED: string; CANCEL: string };
      DocsView: new (viewId: string) => GoogleDocsView;
      PickerBuilder: new () => GooglePickerBuilder;
    };
  };
}

const loadedScripts = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  const existing = loadedScripts.get(src);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      resolve();
    };
    script.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error("Google Picker could not be loaded"));
    };
    document.head.append(script);
  });
  loadedScripts.set(src, promise);
  return promise;
}

export async function openDrivePicker(
  config: DrivePickerLaunchConfig,
): Promise<{ id: string; name?: string } | null> {
  await loadScript("https://apis.google.com/js/api.js");
  const w = window as unknown as GooglePickerWindow;
  const gapi = w.gapi;
  if (!gapi) {
    throw new Error("Google Picker API is unavailable");
  }
  await new Promise<void>((resolve) => {
    gapi.load("picker", { callback: resolve });
  });
  const pickerApi = w.google?.picker;
  if (!pickerApi) {
    throw new Error("Google Picker API is unavailable");
  }
  return new Promise((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS).setMimeTypes(
      "application/vnd.google-apps.document,application/vnd.google-apps.presentation",
    );
    const builder = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(config.accessToken)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setCallback((data) => {
        const doc = data.docs?.[0];
        if (data.action === pickerApi.Action.PICKED && doc) {
          resolve({ id: doc.id, ...(doc.name ? { name: doc.name } : {}) });
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      });
    builder.build().setVisible(true);
  });
}
