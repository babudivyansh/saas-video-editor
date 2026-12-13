import { requireOptionalNativeModule, type NativeModule } from "expo";

/** What `take` answers (ShareIntakeModule.kt). */
export type Shared =
  | { type: "text"; text: string | null; title: string | null }
  | { type: "file"; uri: string; name: string; mimeType: string; sizeBytes: number; durationMs?: number | null; width?: number | null; height?: number | null }
  /** "space": not enough room to copy it. "unreadable": the other app's file couldn't be opened. */
  | { type: "error"; reason: "space" | "unreadable" };

declare class ShareIntakeModule extends NativeModule<{ onShared: () => void }> {
  take(maxBytes: number): Promise<Shared | null>;
}

/** The native side of src/features/share/shareIntent.tsx; null on builds without it (Expo Go, web, tests). */
export default requireOptionalNativeModule<ShareIntakeModule>("ShareIntake");
