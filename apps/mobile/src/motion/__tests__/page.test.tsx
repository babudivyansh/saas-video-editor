import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { Arrive, CountText, Enter, splitFigure } from "..";

describe("a written-out figure that counts", () => {
  it.each([
    ["1,171", 1171, "1,171"],
    ["12.4k", 12.4, "12.4k"],
    ["5.2%", 5.2, "5.2%"],
    ["87 h", 87, "87 h"],
    ["0", 0, "0"],
    ["+3.5%", 3.5, "+3.5%"],
  ])("%s", (value, n, written) => {
    const f = splitFigure(value)!;
    expect(f.n).toBe(n);
    expect(f.write(f.n)).toBe(written);
  });

  it.each(["—", "Tue 6 PM – 9 PM", "1:30", "", "2026-12-14"])("leaves %s alone", (value) => {
    expect(splitFigure(value)).toBeNull();
  });

  it("shows the exact text it was given", async () => {
    await render(
      <Text>
        <CountText value="12.4k" />
      </Text>,
    );
    expect(screen.getByText("12.4k")).toBeOnTheScreen();
  });
});

it("keeps a block's labels for screen readers, inside another block too", async () => {
  await render(
    <Enter>
      <Arrive accessible accessibilityLabel="Total views: 12.4k">
        <Text>12.4k</Text>
      </Arrive>
    </Enter>,
  );
  expect(screen.getByLabelText("Total views: 12.4k")).toBeOnTheScreen();
});
