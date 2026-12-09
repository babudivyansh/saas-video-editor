// Tablet layout (src/navigation/frame.ts): phones keep the designed columns;
// a tablet's centred column fits more.
import { FRAME_MAX_WIDTH, gridColumns } from "../frame";

test("grids keep the phone's columns and add more on a tablet", () => {
  expect(gridColumns(412, 3, 150)).toBe(3); // phone Assets
  expect(gridColumns(412, 2, 240)).toBe(2); // phone Projects
  expect(gridColumns(FRAME_MAX_WIDTH, 3, 150)).toBe(5);
  expect(gridColumns(FRAME_MAX_WIDTH, 2, 240)).toBe(3);
  expect(gridColumns(FRAME_MAX_WIDTH, 2, 260)).toBe(3); // 16:9 clips
});
