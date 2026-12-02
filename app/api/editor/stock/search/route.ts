import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import {
  searchStockImages,
  searchStockVideos,
  STOCK_ORIENTATIONS,
  searchStockAudio,
  searchStockStickers,
  searchStockGifs,
  StockNotConfiguredError,
  listStockAudio,
} from "@/lib/editor/stock-providers";
import { logger } from "@/lib/logger";

// GET /api/editor/stock/search?type=image|video|audio|sticker|gif&q=...&page=1
// Proxies to the relevant provider so API keys stay server-side.
async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");
  const q = (searchParams.get("q") ?? "").trim();
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const limit = Math.min(24, Math.max(1, parseInt(searchParams.get("limit") ?? "24", 10) || 24));

  // Video only: the shape to match (e.g. portrait for a 9:16 project).
  const rawOrientation = searchParams.get("orientation");
  const orientation = STOCK_ORIENTATIONS.find((o) => o === rawOrientation);

  if (!q) return NextResponse.json({ items: [] });

  try {
    let items;
    switch (type) {
      case "image":
        items = await searchStockImages(q, page);
        break;
      case "video":
        items = await searchStockVideos(q, page, orientation);
        break;
      case "audio":
        items = await searchStockAudio(q, page);
        // Jamendo's search has been returning nothing for every query; fall
        // back to its plain listing and tell the panel so it can say so.
        if (items.length === 0 && page === 1) {
          const listed = await listStockAudio(1);
          if (listed.length > 0) return NextResponse.json({ items: listed, fallback: true });
        }
        break;
      case "sticker":
        items = await searchStockStickers(q, page);
        break;
      case "gif":
        items = await searchStockGifs(q, limit);
        break;
      default:
        return NextResponse.json({ error: "type must be image, video, audio, sticker, or gif" }, { status: 400 });
    }
    return NextResponse.json({ items });
  } catch (err) {
    if (err instanceof StockNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    logger.error("stock/search", "request failed", err);
    return NextResponse.json({ error: "Stock search failed" }, { status: 500 });
  }
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "stock:search" });
