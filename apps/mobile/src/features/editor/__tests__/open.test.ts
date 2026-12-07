import type { TimelineDoc } from "@clipiro/shared";

const mockCreate = jest.fn(async () => ({ projectId: "p-blank" }));
const mockRemove = jest.fn(async () => ({ ok: true }));
jest.mock("@/lib/api", () => ({ editor: { create: (...a: unknown[]) => mockCreate(...(a as [])) }, projects: { remove: (...a: unknown[]) => mockRemove(...(a as [])) } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

import { discardIfEmpty, isEmptyDoc, startEdit } from "../open";

const empty: TimelineDoc = { version: 1, aspect: "9:16", fps: 30, tracks: { video: [], text: [], audio: [], image: [], caption: [], overlay: [] } };
const withText = { ...empty, tracks: { ...empty.tracks, text: [{ id: "t1" }] } } as unknown as TimelineDoc;

beforeEach(() => {
  mockCreate.mockClear();
  mockRemove.mockClear();
});

// Sprint 1 device run: Create → Editor left an empty "Untitled edit" each time.
describe("blank edits left empty", () => {
  it("deletes a blank edit nothing was added to", async () => {
    await startEdit({ from: "blank", aspect: "9:16" });
    expect(await discardIfEmpty("p-blank", empty)).toBe(true);
    expect(mockRemove).toHaveBeenCalledWith("p-blank");
  });

  it("keeps a blank edit once something is on a track", async () => {
    await startEdit({ from: "blank", aspect: "9:16" });
    expect(await discardIfEmpty("p-blank", withText)).toBe(false);
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it("never deletes edits that didn't start blank, or the same one twice", async () => {
    mockCreate.mockResolvedValueOnce({ projectId: "p-clip" });
    await startEdit({ from: "clip", clipId: "c1" });
    expect(await discardIfEmpty("p-clip", empty)).toBe(false);
    expect(await discardIfEmpty("p-old-draft", empty)).toBe(false);
    await startEdit({ from: "blank", aspect: "9:16" });
    await discardIfEmpty("p-blank", empty);
    expect(await discardIfEmpty("p-blank", empty)).toBe(false);
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  it("does not block leaving when the delete fails", async () => {
    mockRemove.mockRejectedValueOnce(new Error("offline"));
    await startEdit({ from: "blank", aspect: "9:16" });
    expect(await discardIfEmpty("p-blank", empty)).toBe(false);
  });

  it("knows an empty timeline", () => {
    expect(isEmptyDoc(empty)).toBe(true);
    expect(isEmptyDoc(withText)).toBe(false);
  });
});
