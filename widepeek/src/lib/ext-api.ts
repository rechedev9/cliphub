export interface StorageChangeItem {
  oldValue?: unknown;
  newValue?: unknown;
}

export interface StorageAreaLike {
  get(keys: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface RuntimeLike {
  sendMessage(message: unknown): Promise<unknown>;
  getManifest?(): { version?: string };
  onMessage: {
    addListener(
      listener: (
        message: unknown,
        sender: unknown,
        sendResponse: (response?: unknown) => void,
      ) => boolean | void,
    ): void;
  };
}

export interface ExtensionApiLike {
  runtime?: RuntimeLike;
  storage?: {
    sync?: StorageAreaLike;
    local?: StorageAreaLike;
    onChanged?: {
      addListener(
        listener: (changes: Record<string, StorageChangeItem>, areaName: string) => void,
      ): void;
      removeListener(
        listener: (changes: Record<string, StorageChangeItem>, areaName: string) => void,
      ): void;
    };
  };
}

export function getExtensionApi(): ExtensionApiLike | null {
  const scope = globalThis as {
    browser?: ExtensionApiLike;
    chrome?: ExtensionApiLike;
  };
  return scope.browser ?? scope.chrome ?? null;
}

export function getExtensionVersion(): string {
  return getExtensionApi()?.runtime?.getManifest?.().version ?? '0.1.1';
}
