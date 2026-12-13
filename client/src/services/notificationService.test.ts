// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationRequestError,
} from "./notificationService";

const notification = {
  id: "00000000-0000-4000-8000-000000000001",
  type: "analysis_completed",
  title: "Analysis complete",
  message: "Your project request is ready to review.",
  analysisId: "00000000-0000-4000-8000-000000000002",
  responseId: null,
  readAt: null,
  createdAt: "2026-12-10T12:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notification service", () => {
  it("requests a paginated, validated notification page with session credentials", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        notifications: [notification],
        unreadCount: 1,
        pagination: {
          limit: 10,
          offset: 0,
          total: 1,
          hasMore: false,
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getNotifications(10, 0)).resolves.toMatchObject({
      notifications: [notification],
      unreadCount: 1,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/notifications?limit=10&offset=0",
      { credentials: "include" },
    );
  });

  it("marks a notification and all notifications as read", async () => {
    const readNotification = { ...notification, readAt: "2026-12-10T12:01:00.000Z" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ notification: readNotification, unreadCount: 0 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ updatedCount: 1, unreadCount: 0 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      markNotificationRead(notification.id),
    ).resolves.toEqual({ notification: readNotification, unreadCount: 0 });
    await expect(markAllNotificationsRead()).resolves.toEqual({
      updatedCount: 1,
      unreadCount: 0,
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `/api/v1/notifications/${notification.id}/read`,
      { method: "PATCH", credentials: "include" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/notifications/read-all",
      { method: "POST", credentials: "include" },
    );
  });

  it("deletes one notification and clears all notifications", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ deletedCount: 1, unreadCount: 0 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ deletedCount: 2, unreadCount: 0 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(deleteNotification(notification.id)).resolves.toEqual({
      deletedCount: 1,
      unreadCount: 0,
    });
    await expect(clearNotifications()).resolves.toEqual({
      deletedCount: 2,
      unreadCount: 0,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `/api/v1/notifications/${notification.id}`,
      { method: "DELETE", credentials: "include" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/notifications/clear-all",
      { method: "DELETE", credentials: "include" },
    );
  });

  it("reports failed and malformed API responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 503)));
    await expect(getNotifications(10, 0)).rejects.toBeInstanceOf(
      NotificationRequestError,
    );

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ notifications: [] })));
    await expect(getNotifications(10, 0)).rejects.toThrow(
      "Notifications couldn't be loaded.",
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ deletedCount: -1, unreadCount: 0 })),
    );
    await expect(deleteNotification(notification.id)).rejects.toBeInstanceOf(
      NotificationRequestError,
    );
  });
});
