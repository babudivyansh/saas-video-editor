// The keep-awake service around uploads (src/lib/backgroundUpload.ts): one
// service for any number of uploads, progress throttled, and a short delay
// before stopping so the next queued file doesn't need a new start.

import UploadService from "../../../modules/upload-service";
import { describe as describeUploads, holdForUpload } from "../backgroundUpload";

jest.mock("../../../modules/upload-service", () => ({ __esModule: true, default: { start: jest.fn(() => true), update: jest.fn(), stop: jest.fn() } }));

const native = UploadService as unknown as { start: jest.Mock; update: jest.Mock; stop: jest.Mock };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test("says what is uploading", () => {
  expect(describeUploads([{ name: "talk.mp4", fraction: 0.42 }])).toEqual({ title: "Uploading talk.mp4", text: "42% · keeps going if you leave the app", percent: 42 });
  expect(describeUploads([{ name: "a.mp4", fraction: 1 }, { name: "b.mp4", fraction: 0 }]).title).toBe("Uploading 2 files");
});

test("starts once, updates at most once a second, and stops a little after the last upload", () => {
  const a = holdForUpload("a.mp4");
  const b = holdForUpload("b.mp4");
  expect(native.start).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(1_500);
  a.progress(0.5);
  a.progress(0.6); // within the second: skipped
  expect(native.update).toHaveBeenCalledTimes(2); // b's arrival, then a at 50%
  expect(native.update).toHaveBeenLastCalledWith("Uploading 2 files", "25% · keeps going if you leave the app", 25);

  a.release();
  a.release(); // twice is fine
  b.release();
  jest.advanceTimersByTime(4_000);
  expect(native.stop).not.toHaveBeenCalled();

  // The next queued file arrives in time: the same service carries on.
  const c = holdForUpload("c.mp4");
  jest.advanceTimersByTime(10_000);
  expect(native.start).toHaveBeenCalledTimes(1);
  expect(native.stop).not.toHaveBeenCalled();
  c.release();
  jest.advanceTimersByTime(5_000);
  expect(native.stop).toHaveBeenCalledTimes(1);
});

test("tries again next time when Android refused to start it", () => {
  native.start.mockReturnValueOnce(false);
  const a = holdForUpload("a.mp4");
  a.progress(0.5);
  expect(native.update).not.toHaveBeenCalled();
  a.release();
  jest.advanceTimersByTime(5_000);
  expect(native.stop).not.toHaveBeenCalled();
  holdForUpload("b.mp4").release();
  expect(native.start).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(5_000);
  expect(native.stop).toHaveBeenCalledTimes(1);
});
