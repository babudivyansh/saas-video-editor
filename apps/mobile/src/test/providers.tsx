import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ToastProvider } from "@/components";
import { ReportSheetHost } from "@/features/reports/ReportSheet";

const METRICS = { frame: { x: 0, y: 0, width: 412, height: 915 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

/** The app's providers for a screen test: gesture root, fresh query cache, toasts, safe area, and the report sheet (mounted in the root layout). */
export function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return function Providers({ children }: { children: ReactNode }) {
    return (
      // Gesture Handler 3 refuses a GestureDetector outside its root view (src/app/_layout.tsx has one).
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <QueryClientProvider client={client}>
            <ToastProvider>
              {children}
              <ReportSheetHost />
            </ToastProvider>
          </QueryClientProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  };
}
