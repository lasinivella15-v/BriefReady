import { notifyAuthenticationExpired } from "./authService";
import type {
  NotificationPage,
  UserNotification,
} from "../types/notification";

const endpoint = "/api/v1/notifications";

export class NotificationRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
  ) {
    super(message);
    this.name = "NotificationRequestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNotification(value: unknown): value is UserNotification {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    (value.type === "analysis_completed" ||
      value.type === "client_answer_submitted" ||
      value.type === "collaboration_status_changed") &&
    typeof value.title === "string" &&
    typeof value.message === "string" &&
    (typeof value.analysisId === "string" || value.analysisId === null) &&
    (typeof value.responseId === "string" || value.responseId === null) &&
    (typeof value.readAt === "string" || value.readAt === null) &&
    typeof value.createdAt === "string"
  );
}

function parseNotificationPage(value: unknown): NotificationPage {
  if (!isRecord(value) || !Array.isArray(value.notifications)) {
    throw new NotificationRequestError(
      "Notifications couldn't be loaded. Please try again.",
      null,
    );
  }
  const pagination = value.pagination;
  if (
    !value.notifications.every(isNotification) ||
    typeof value.unreadCount !== "number" ||
    !Number.isInteger(value.unreadCount) ||
    value.unreadCount < 0 ||
    !isRecord(pagination) ||
    typeof pagination.limit !== "number" ||
    !Number.isInteger(pagination.limit) ||
    typeof pagination.offset !== "number" ||
    !Number.isInteger(pagination.offset) ||
    typeof pagination.total !== "number" ||
    !Number.isInteger(pagination.total) ||
    pagination.limit < 1 ||
    pagination.offset < 0 ||
    pagination.total < 0 ||
    typeof pagination.hasMore !== "boolean"
  ) {
    throw new NotificationRequestError(
      "Notifications couldn't be loaded. Please try again.",
      null,
    );
  }
  return {
    notifications: value.notifications,
    unreadCount: value.unreadCount,
    pagination: {
      limit: pagination.limit,
      offset: pagination.offset,
      total: pagination.total,
      hasMore: pagination.hasMore,
    },
  };
}

async function request(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "include",
    });
  } catch {
    throw new NotificationRequestError(
      "Notifications are temporarily unavailable. Check your connection and try again.",
      null,
    );
  }

  if (response.status === 401) {
    notifyAuthenticationExpired();
  }
  if (!response.ok) {
    throw new NotificationRequestError(
      response.status === 401
        ? "Your session has expired. Please sign in again."
        : "Notifications couldn't be updated. Please try again.",
      response.status,
    );
  }
  if (response.status === 204) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    throw new NotificationRequestError(
      "Notifications couldn't be loaded. Please try again.",
      response.status,
    );
  }
}

export async function getNotifications(
  limit: number,
  offset: number,
): Promise<NotificationPage> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return parseNotificationPage(
    await request(`${endpoint}?${query.toString()}`),
  );
}

export async function markNotificationRead(
  notificationId: string,
): Promise<{ notification: UserNotification; unreadCount: number }> {
  const result = await request(
    `${endpoint}/${encodeURIComponent(notificationId)}/read`,
    { method: "PATCH" },
  );
  if (
    !isRecord(result) ||
    !isNotification(result.notification) ||
    typeof result.unreadCount !== "number"
  ) {
    throw new NotificationRequestError(
      "Notifications couldn't be updated. Please try again.",
      null,
    );
  }
  return {
    notification: result.notification,
    unreadCount: result.unreadCount,
  };
}

export async function markAllNotificationsRead(): Promise<{
  updatedCount: number;
  unreadCount: number;
}> {
  const result = await request(`${endpoint}/read-all`, { method: "POST" });
  if (
    !isRecord(result) ||
    typeof result.updatedCount !== "number" ||
    typeof result.unreadCount !== "number"
  ) {
    throw new NotificationRequestError(
      "Notifications couldn't be updated. Please try again.",
      null,
    );
  }
  return {
    updatedCount: result.updatedCount,
    unreadCount: result.unreadCount,
  };
}

export async function deleteNotification(
  notificationId: string,
): Promise<{ deletedCount: number; unreadCount: number }> {
  const result = await request(
    `${endpoint}/${encodeURIComponent(notificationId)}`,
    { method: "DELETE" },
  );
  if (
    !isRecord(result) ||
    typeof result.deletedCount !== "number" ||
    !Number.isInteger(result.deletedCount) ||
    result.deletedCount < 0 ||
    typeof result.unreadCount !== "number" ||
    !Number.isInteger(result.unreadCount) ||
    result.unreadCount < 0
  ) {
    throw new NotificationRequestError(
      "Notifications couldn't be updated. Please try again.",
      null,
    );
  }
  return {
    deletedCount: result.deletedCount,
    unreadCount: result.unreadCount,
  };
}

export async function clearNotifications(): Promise<{
  deletedCount: number;
  unreadCount: number;
}> {
  const result = await request(`${endpoint}/clear-all`, { method: "DELETE" });
  if (
    !isRecord(result) ||
    typeof result.deletedCount !== "number" ||
    !Number.isInteger(result.deletedCount) ||
    result.deletedCount < 0 ||
    typeof result.unreadCount !== "number" ||
    !Number.isInteger(result.unreadCount) ||
    result.unreadCount < 0
  ) {
    throw new NotificationRequestError(
      "Notifications couldn't be updated. Please try again.",
      null,
    );
  }
  return {
    deletedCount: result.deletedCount,
    unreadCount: result.unreadCount,
  };
}
