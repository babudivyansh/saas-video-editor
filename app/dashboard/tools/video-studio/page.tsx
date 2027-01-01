import { ToastProvider } from "@/app/components/ui/Toast";
import VideoStudioTool from "@/app/components/VideoStudioTool";

export const metadata = { title: "Video Studio", robots: { index: false } };

export default function VideoStudioPage() {
  return <ToastProvider><VideoStudioTool /></ToastProvider>;
}
