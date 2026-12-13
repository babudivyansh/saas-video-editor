import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { copiesFor, motion, useCountUp } from "..";

const N = ({ n }: { n: number }) => <Text>{useCountUp(n)}</Text>;

afterEach(() => {
  motion.enabled = false;
  jest.useRealTimers();
});

describe("the photo wall", () => {
  it("always has photos past the bottom edge, however far a column has moved", () => {
    for (const [height, set] of [[500, 872], [900, 1032], [330, 752], [300, 496], [2000, 872]] as const)
      expect(copiesFor(height, set) * set - set).toBeGreaterThanOrEqual(height);
  });
});

describe("a counting number", () => {
  it("starts at 0, ends exactly on the value, then moves on from there", async () => {
    motion.enabled = true;
    jest.useFakeTimers();
    const view = await render(<N n={1171} />);
    expect(screen.getByText("0")).toBeOnTheScreen();
    await act(async () => void jest.advanceTimersByTime(1200));
    expect(screen.getByText("1171")).toBeOnTheScreen();
    await view.rerender(<N n={1100} />);
    await act(async () => void jest.advanceTimersByTime(1200));
    expect(screen.getByText("1100")).toBeOnTheScreen();
  });

  it("is right at once with motion off", async () => {
    await render(<N n={24} />);
    expect(screen.getByText("24")).toBeOnTheScreen();
  });
});
