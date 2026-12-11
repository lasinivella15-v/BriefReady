import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NotificationBell from "./NotificationBell";

const firstNotification = {
  id: "00000000-0000-4000-8000-000000000001",
  type: "analysis_completed",
  title: "Analysis complete",
  message: "Your project request is ready to review.",
  analysisId: "00000000-0000-4000-8000-000000000002",
  responseId: null,
  readAt: null,
  createdAt: "2026-12-10T12:00:00.000Z",
};

function page(unreadCount = 1) {
  return {
    notifications: [firstNotification],
    unreadCount,
    pagination: {
      limit: 10,
      offset: 0,
      total: 1,
      hasMore: false,
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NotificationBell", () => {
  it("shows owner notifications and updates the unread count after marking one read", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/v1/notifications?limit=10&offset=0") {
        return jsonResponse(page());
      }
      if (
        String(input) ===
        `/api/v1/notifications/${firstNotification.id}/read`
      ) {
        expect(init?.method).toBe("PATCH");
        return jsonResponse({
          notification: {
            ...firstNotification,
            readAt: "2026-12-10T12:01:00.000Z",
          },
          unreadCount: 0,
        });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<NotificationBell />);

    const trigger = await screen.findByRole("button", {
      name: "Notifications, 1 unread",
    });
    fireEvent.click(trigger);
    expect(await screen.findByText("Your project request is ready to review.")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Mark as read: Analysis complete",
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeTruthy();
    });
    expect(
      screen.queryByRole("button", {
        name: "Mark as read: Analysis complete",
      }),
    ).toBeNull();
  });

  it("marks all notifications read and presents retryable error states", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(page()))
      .mockResolvedValueOnce(jsonResponse({ updatedCount: 1, unreadCount: 0 }))
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce(jsonResponse(page(0)));
    vi.stubGlobal("fetch", fetchMock);
    render(<NotificationBell />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Notifications, 1 unread" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await screen.findByRole("button", { name: "Notifications" });
    expect(screen.queryByRole("button", { name: "Mark all read" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close notifications" }));
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh notifications" }),
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry loading notifications" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
    expect(screen.getByText("Analysis complete")).toBeTruthy();
  });

  it("shows a clear empty state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          notifications: [],
          unreadCount: 0,
          pagination: { limit: 10, offset: 0, total: 0, hasMore: false },
        }),
      ),
    );
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
  });
});
