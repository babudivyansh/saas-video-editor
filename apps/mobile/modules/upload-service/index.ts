import { requireOptionalNativeModule } from "expo";

/** The native side of src/lib/backgroundUpload.ts; null on builds without it (older APKs, Expo Go, tests). */
export interface UploadServiceModule {
  start(title: string, text: string): boolean;
  update(title: string, text: string, percent: number): void;
  stop(): void;
}

export default requireOptionalNativeModule<UploadServiceModule>("UploadService");
