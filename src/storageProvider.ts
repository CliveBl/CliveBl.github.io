export interface StorageProviderReference {
  storageProviderID: string;
  storageProviderAdditionalInfo?: string;
}

export function createStorageProviderLink(reference: Partial<StorageProviderReference>): HTMLAnchorElement | null {
  const id = reference.storageProviderID;
  if (!id) return null;
  const separator = id.indexOf("_");
  if (separator < 1 || separator === id.length - 1) return null;
  const provider = id.slice(0, separator);
  const providerId = id.slice(separator + 1);
  let url: URL;
  let title: string;
  switch (provider) {
    case "GD":
      url = new URL(`https://drive.google.com/file/d/${encodeURIComponent(providerId)}/view`);
      if (reference.storageProviderAdditionalInfo) {
        url.searchParams.set("resourcekey", reference.storageProviderAdditionalInfo);
      }
      title = "פתיחה ב-Google Drive";
      break;
    default:
      return null;
  }
  const link = document.createElement("a");
  link.href = url.toString();
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.title = title;
  link.textContent = title;
  link.className = "storage-provider-file-link";
  link.addEventListener("click", (event) => event.stopPropagation());
  return link;
}
