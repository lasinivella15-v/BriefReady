import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CopyTextButton from "./CopyTextButton";

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("CopyTextButton", () => {
  it("copies content and announces success", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <CopyTextButton
        content="Project brief details."
        sectionLabel="Project Brief"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy Project Brief" }));

    expect((await screen.findByRole("status")).textContent).toContain(
      "Project Brief copied to clipboard.",
    );
    expect(writeText).toHaveBeenCalledWith("Project brief details.");
  });

  it("announces clipboard failures without hiding the action", async () => {
    const writeText = vi
      .fn()
      .mockRejectedValue(new Error("Browser clipboard permission denied."));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <CopyTextButton
        content="Project brief details."
        sectionLabel="Project Brief"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy Project Brief" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Clipboard access failed.",
    );
    expect(
      screen.getByRole("button", { name: "Copy Project Brief" }),
    ).toBeTruthy();
  });
});
