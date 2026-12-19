import type { DrivePickerConfigDto } from "@everlast-lm/contracts";

/**
 * Browser-side Google Picker (FR-SI-01 Subset B, D11; ported from v4.0-legacy): loads Google's Picker and Identity
 * Services scripts on demand, obtains the user's own short-lived `drive.file` token in the browser (never sent to the
 * API) and resolves the picked Docs/Slides file ID. The import itself goes through the server's stored delegation.
 */

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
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
  setOrigin?: (origin: string) => GooglePickerBuilder;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilder;
  build: () => GooglePickerInstance;
}

interface GooglePickerWindow {
  gapi?: {
    load: (name: string, options: (() => void) | { callback: () => void }) => void;
  };
  google?: {
    accounts?: {
      oauth2: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (response: GoogleTokenResponse) => void;
        }) => { requestAccessToken: () => void };
      };
    };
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

function requestBrowserToken(config: DrivePickerConfigDto, w: GooglePickerWindow): Promise<string> {
  const oauth2 = w.google?.accounts?.oauth2;
  if (!oauth2) return Promise.reject(new Error("Google Identity Services is unavailable"));
  return new Promise((resolve, reject) => {
    oauth2
      .initTokenClient({
        client_id: config.client_id,
        scope: config.scope,
        callback: (response) => {
          if (response.access_token) resolve(response.access_token);
          else reject(new Error(response.error ?? "Picker access was not granted"));
        },
      })
      .requestAccessToken();
  });
}

export async function openDrivePicker(
  config: DrivePickerConfigDto,
): Promise<{ id: string; name?: string } | null> {
  await loadScript("https://apis.google.com/js/api.js");
  await loadScript("https://accounts.google.com/gsi/client");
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
  const token = await requestBrowserToken(config, w);
  return new Promise((resolve) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS).setMimeTypes(
      "application/vnd.google-apps.document,application/vnd.google-apps.presentation",
    );
    const builder = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(config.developer_key)
      .setAppId(config.app_id)
      .setCallback((data) => {
        const doc = data.docs?.[0];
        if (data.action === pickerApi.Action.PICKED && doc) {
          resolve({ id: doc.id, ...(doc.name ? { name: doc.name } : {}) });
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      });
    builder.setOrigin?.(window.location.origin);
    builder.build().setVisible(true);
  });
}
