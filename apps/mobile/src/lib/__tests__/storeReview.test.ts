import * as SecureStore from "expo-secure-store";
import * as StoreReview from "expo-store-review";
import { noteClipsSaved } from "../storeReview";

// ANL-T3: ask for a Play review after the 3rd saved clip, then not again for 90 days.

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await SecureStore.deleteItemAsync("clipiro.review");
  jest.clearAllMocks();
});

it("asks on the 3rd saved clip, not before", async () => {
  expect(await noteClipsSaved(1, 0)).toBe(false);
  expect(await noteClipsSaved(1, 0)).toBe(false);
  expect(await noteClipsSaved(1, 0)).toBe(true);
  expect(StoreReview.requestReview).toHaveBeenCalledTimes(1);
});

it("counts a batch save, then waits 90 days before asking again", async () => {
  expect(await noteClipsSaved(5, 0)).toBe(true);
  expect(await noteClipsSaved(1, 89 * DAY)).toBe(false);
  expect(await noteClipsSaved(1, 90 * DAY)).toBe(true);
  expect(StoreReview.requestReview).toHaveBeenCalledTimes(2);
});

it("doesn't ask (or count it as asked) where Play can't show it", async () => {
  (StoreReview.hasAction as jest.Mock).mockResolvedValueOnce(false);
  expect(await noteClipsSaved(3, 0)).toBe(false);
  expect(await noteClipsSaved(1, 1)).toBe(true);
});
