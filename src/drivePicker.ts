import { debug } from "./constants.js";
import { showProgressOverlay, updateProgress, hideProgressOverlay } from "./index.js";
interface DriveDocument {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  resourceKey?: string;
  relativePath?: string;
}

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const FILE_MIME_TYPES = ["application/json", "application/pdf", "image/jpeg", "image/jpg", "image/jfif", "image/gif", "image/bmp", "image/png"];

export interface DriveReference {
  googleDriveFileId: string;
  googleDriveResourceKey?: string;
}

export interface DriveFile extends DriveReference {
  file: File;
  relativePath?: string;
}

export interface DrivePickerConfig {
  clientId: string;
  appId: string;
  apiKey: string;
}

export function createDrivePickerSessionUpdater(
  button: HTMLButtonElement,
  configure: (config: DrivePickerConfig | null) => void,
  getSession: () => { signedIn: boolean; role: string; email: string },
  getBasicInfo: () => Promise<{ userRole: string; userEmail: string; googlePicker?: DrivePickerConfig } | null>,
  reportError: (message: string) => void,
): () => Promise<void> {
  let version = 0;
  return async () => {
    const currentVersion = ++version;
    configure(null);
    const session = getSession();
    button.hidden = !session.signedIn || !session.role.trim() || session.role === "ROLE_USER";
    if (button.hidden) return;
    try {
      const basicInfo = await getBasicInfo();
      if (currentVersion !== version) return;
      if (!basicInfo) {
        reportError("שגיאה בטעינת הגדרות Google Drive");
        return;
      }
      if (basicInfo.userRole !== session.role || basicInfo.userEmail !== session.email) {
        button.hidden = true;
        return;
      }
      const config = basicInfo.googlePicker;
      if (
        config &&
        typeof config.clientId === "string" &&
        config.clientId.trim() &&
        typeof config.appId === "string" &&
        config.appId.trim() &&
        typeof config.apiKey === "string" &&
        config.apiKey.trim()
      ) {
        configure(config);
      }
    } catch (error) {
      if (currentVersion === version) {
        reportError("שגיאה בטעינת הגדרות Google Drive: " + (error instanceof Error ? error.message : String(error)));
      }
    }
  };
}

export function createDriveLink(reference: Partial<DriveReference>): HTMLAnchorElement | null {
  if (!reference.googleDriveFileId) return null;
  const url = new URL(`https://drive.google.com/file/d/${encodeURIComponent(reference.googleDriveFileId)}/view`);
  if (reference.googleDriveResourceKey) {
    url.searchParams.set("resourcekey", reference.googleDriveResourceKey);
  }
  const link = document.createElement("a");
  link.href = url.toString();
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "פתיחה ב-Google Drive";
  link.className = "drive-file-link";
  link.addEventListener("click", (event) => event.stopPropagation());
  return link;
}

interface PickerResponse {
  action: string;
  docs?: DriveDocument[];
}

interface PickerBuilder {
  addView(view: unknown): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setCallback(callback: (response: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void };
}

interface GoogleApis {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback: (response: { access_token?: string; expires_in?: number; error?: string }) => void;
        error_callback: (error: { type: string }) => void;
      }): { requestAccessToken(): void };
    };
  };
  picker: {
    Action: { PICKED: string; CANCEL: string };
    ViewId: { DOCS: string };
    DocsViewMode: { LIST: string };
    Feature: { MULTISELECT_ENABLED: string };
    DocsView: new (view: string) => {
      setIncludeFolders(included: boolean): void;
      setSelectFolderEnabled(enabled: boolean): void;
      setMimeTypes(types: string): void;
      setMode(mode: string): void;
    };
    PickerBuilder: new () => PickerBuilder;
  };
}

type GoogleWindow = Window & {
  google?: GoogleApis;
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void; timeout: number; ontimeout: () => void }): void };
};

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = setTimeout(() => {
      script.remove();
      reject(new Error("טעינת שירות Google Drive נכשלה"));
    }, 15000);
    script.src = src;
    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timeout);
      reject(new Error("לא ניתן לטעון את שירות Google Drive"));
    };
    document.head.appendChild(script);
  });
}

async function loadGooglePicker(): Promise<GoogleApis> {
  await Promise.all([loadScript("https://apis.google.com/js/api.js"), loadScript("https://accounts.google.com/gsi/client")]);
  const googleWindow = window as GoogleWindow;
  if (!googleWindow.gapi || !googleWindow.google?.accounts) {
    throw new Error("לא ניתן לטעון את שירות Google Drive");
  }
  await new Promise<void>((resolve, reject) => {
    googleWindow.gapi!.load("picker", {
      callback: resolve,
      onerror: () => reject(new Error("לא ניתן לטעון את בוחר הקבצים של Google")),
      timeout: 10000,
      ontimeout: () => reject(new Error("טעינת בוחר הקבצים של Google נכשלה")),
    });
  });
  if (!googleWindow.google.picker) {
    throw new Error("לא ניתן לטעון את בוחר הקבצים של Google");
  }
  return googleWindow.google;
}

function driveHeaders(token: string, document: DriveDocument): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (document.resourceKey) {
    headers["X-Goog-Drive-Resource-Keys"] = `${document.id}/${document.resourceKey}`;
  }
  return headers;
}

class DriveAuthorizationError extends Error {}

async function expandFolders(documents: DriveDocument[], token: string, isCurrent: () => boolean): Promise<DriveDocument[]> {
  const pending = [...documents];
  const seen = new Set<string>();
  const files = new Map<string, DriveDocument>();
  while (pending.length) {
    if (!isCurrent()) throw new Error("הפעולה בוטלה");
    const doc = pending.shift()!;
    if (!doc.id || !doc.name || !doc.mimeType) {
      throw new Error("פרטי הקובץ שנבחר מ-Google Drive חסרים");
    }
    if (doc.mimeType !== FOLDER_MIME_TYPE) {
      if (FILE_MIME_TYPES.includes(doc.mimeType)) {
        const existing = files.get(doc.id);
        if (!existing) {
          files.set(doc.id, doc);
        } else if (doc.relativePath && !existing.relativePath) {
          files.set(doc.id, { ...doc, resourceKey: doc.resourceKey || existing.resourceKey });
        }
      }
      continue;
    }
    if (seen.has(doc.id)) continue;
    seen.add(doc.id);
    let pageToken: string | undefined;
    do {
      if (!isCurrent()) throw new Error("הפעולה בוטלה");
      const params = new URLSearchParams({
        q: `'${doc.id.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' in parents and trashed = false`,
        fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,size,resourceKey)",
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: driveHeaders(token, doc) });
      if (!response.ok) {
        const message = `קריאת התיקייה ${doc.name} נכשלה (${response.status})`;
        throw response.status === 401 ? new DriveAuthorizationError(message) : new Error(message);
      }
      const result: { files?: Array<{ id: string; name: string; mimeType: string; size?: string; resourceKey?: string }>; nextPageToken?: string; incompleteSearch?: boolean } = await response.json();
      if (!Array.isArray(result.files) || result.incompleteSearch) {
        throw new Error(`לא ניתן לקרוא את כל תוכן התיקייה ${doc.name}`);
      }
      for (const file of result.files) {
        pending.push({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          relativePath: `${doc.relativePath || doc.name.replace(/\//g, "_")}/${file.name.replace(/\//g, "_")}`,
          ...(file.size !== undefined ? { sizeBytes: Number(file.size) } : {}),
          ...(file.resourceKey ? { resourceKey: file.resourceKey } : {}),
        });
      }
      pageToken = result.nextPageToken;
    } while (pageToken);
  }
  if (!files.size) throw new Error("לא נמצאו קבצים נתמכים בתיקיות שנבחרו");
  return [...files.values()];
}

async function downloadFiles(documents: DriveDocument[], token: string, maxFileSize: number, isCurrent: () => boolean): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  debug("Starting download of files", documents);
  showProgressOverlay("מוריד קובצים מגוגל דרייב...", {
    showCancelButton: false,
  });
try {
  for (const doc of documents) {
    if (!isCurrent()) throw new Error("הפעולה בוטלה");
    if (!doc.id || !doc.name || !doc.mimeType) {
      throw new Error("פרטי הקובץ שנבחר מ-Google Drive חסרים");
    }
    if (doc.sizeBytes !== undefined && doc.sizeBytes > maxFileSize) {
      throw new Error(`הקובץ גדול מדי: ${doc.name}`);
    }
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media&supportsAllDrives=true`, { headers: driveHeaders(token, doc) });
    if (!response.ok) {
      const message = `הורדת הקובץ ${doc.name} נכשלה (${response.status})`;
      throw response.status === 401 ? new DriveAuthorizationError(message) : new Error(message);
    }
    const blob = await response.blob();
    if (blob.size > maxFileSize) {
      throw new Error(`הקובץ גדול מדי: ${doc.name}`);
    }
    files.push({
      file: new File([blob], doc.name, { type: doc.mimeType }),
      googleDriveFileId: doc.id,
      ...(doc.relativePath ? { relativePath: doc.relativePath } : {}),
      ...(doc.resourceKey ? { googleDriveResourceKey: doc.resourceKey } : {}),
    });
  }
} finally {
  hideProgressOverlay();
}
  debug("Downloaded files", files);
  return files;
}

export function setupDrivePicker(
  button: HTMLButtonElement,
  maxFileSize: number,
  upload: (files: DriveFile[]) => Promise<unknown>,
  reportError: (message: string) => void,
): (config: DrivePickerConfig | null) => void {
  let config: DrivePickerConfig | null = null;
  let generation = 0;
  let google: GoogleApis | undefined;
  let loadError: unknown;
  let loading: Promise<GoogleApis> | undefined;
  let cachedToken: { value: string; expiresAt: number } | undefined;

  button.addEventListener("click", () => {
    if (!config) {
      reportError("בחירה מ-Google Drive אינה מוגדרת באתר");
      return;
    }
    if (!google) {
      reportError(loadError instanceof Error ? loadError.message : "שירות Google Drive אינו זמין");
      return;
    }
    const { clientId, apiKey, appId } = config;
    const currentGeneration = generation;
    const isCurrent = () => currentGeneration === generation;
    const googleApi = google;
    const fail = (error: unknown) => {
      if (!isCurrent()) return;
      if (error instanceof DriveAuthorizationError) cachedToken = undefined;
      button.disabled = false;
      reportError(error instanceof Error ? error.message : String(error));
    };
    const openPicker = (token: string) => {
      try {
        const view = new googleApi.picker.DocsView(googleApi.picker.ViewId.DOCS);
        view.setIncludeFolders(true);
        view.setSelectFolderEnabled(true);
        view.setMimeTypes([FOLDER_MIME_TYPE, ...FILE_MIME_TYPES].join(","));
        view.setMode(googleApi.picker.DocsViewMode.LIST);
        new googleApi.picker.PickerBuilder()
          .addView(view)
          .enableFeature(googleApi.picker.Feature.MULTISELECT_ENABLED)
          .setOAuthToken(token)
          .setDeveloperKey(apiKey)
          .setAppId(appId)
          .setCallback((selection) => {
            if (!isCurrent()) return;
            if (selection.action === googleApi.picker.Action.CANCEL) {
              cachedToken = undefined;
              button.disabled = false;
            } else if (selection.action === googleApi.picker.Action.PICKED) {
              if (!selection.docs?.length) {
                fail(new Error("לא נבחרו קבצים מ-Google Drive"));
                return;
              }
              debug("Expanding folders");
              expandFolders(selection.docs, token, isCurrent)
                .then((documents) => downloadFiles(documents, token, maxFileSize, isCurrent))
                .then((files) => (isCurrent() ? upload(files) : undefined))
                .catch(fail)
                .finally(() => {
                  if (isCurrent()) button.disabled = false;
                });
              debug("Expanded folders");
            }
          })
          .build()
          .setVisible(true);
      } catch (error) {
        fail(error);
      }
    };
    button.disabled = true;
    if (cachedToken && Date.now() < cachedToken.expiresAt) {
      openPicker(cachedToken.value);
      return;
    }
    cachedToken = undefined;
    try {
      const client = googleApi.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/drive.readonly",
        include_granted_scopes: false,
        error_callback: (error) => fail(new Error(`ההתחברות ל-Google נכשלה: ${error.type}`)),
        callback: (response) => {
          if (!isCurrent()) return;
          if (response.error || !response.access_token) {
            fail(new Error(`ההרשאה ל-Google Drive נכשלה: ${response.error || "לא התקבל אסימון"}`));
            return;
          }
          if (typeof response.expires_in === "number" && Number.isFinite(response.expires_in) && response.expires_in > 0) {
            const expiresAt = Date.now() + response.expires_in * 1000;
            if (Number.isFinite(expiresAt)) cachedToken = { value: response.access_token, expiresAt };
          }
          openPicker(response.access_token);
        },
      });
      client.requestAccessToken();
    } catch (error) {
      fail(error);
    }
  });

  return (newConfig) => {
    generation++;
    const currentGeneration = generation;
    config = newConfig;
    cachedToken = undefined;
    loadError = undefined;
    button.disabled = false;
    if (!config || google) return;
    button.disabled = true;
    if (!loading) {
      loading = loadGooglePicker().catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
    }
    loading
      .then((loaded) => {
        google = loaded;
      })
      .catch((error: unknown) => {
        if (currentGeneration === generation) loadError = error;
      })
      .finally(() => {
        if (currentGeneration === generation) button.disabled = false;
      });
  };
}
