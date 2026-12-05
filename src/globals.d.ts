export {};

declare global {
  interface Window {
    player?: {
      getManifest?: () => {
        aid?: number;
        cid?: number;
        bvid?: string;
        p?: number;
      } | undefined;
    };
    __INITIAL_STATE__?: {
      bvid?: string;
      aid?: number;
      cid?: number;
      videoData?: {
        pages?: Array<{ cid?: number; page?: number; part?: string; duration?: number }>;
      };
    };
  }

  /** Minimal ambient typing for the chrome APIs we use (content-script context). */
  const chrome: {
    storage: {
      local: {
        get(keys: unknown, callback: (items: Record<string, unknown>) => void): void;
        set(items: Record<string, unknown>, callback?: () => void): void;
        remove(keys: unknown, callback?: () => void): void;
      };
    };
    runtime: {
      getURL(path: string): string;
      lastError?: { message?: string };
    };
  };
}
