import type { RequestHandler } from "express";
import type { AnalysisRepository } from "../repositories/analysis.repository.js";
import {
  notificationIdSchema,
  notificationListQuerySchema,
} from "../schemas/notification.schema.js";
import { ApiError } from "../utils/api-error.js";

function requireUserId(request: Parameters<RequestHandler>[0]): string {
  const userId = request.auth?.user.id;
  if (!userId) {
    throw new ApiError(401, "UNAUTHENTICATED", "A valid session is required.");
  }
  return userId;
}

export function createListNotificationsController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      const parsedQuery = notificationListQuerySchema.safeParse({
        limit: request.query.limit,
        offset: request.query.offset,
      });
      if (!parsedQuery.success) {
        next(
          new ApiError(
            400,
            "INVALID_NOTIFICATION_PAGINATION",
            "Notification pagination values are invalid.",
          ),
        );
        return;
      }

      response
        .status(200)
        .json(
          analysisRepository.listNotificationsForUser(
            userId,
            parsedQuery.data.limit,
            parsedQuery.data.offset,
          ),
        );
    } catch (error) {
      next(error);
    }
  };
}

export function createUnreadNotificationCountController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      response.status(200).json({
        unreadCount:
          analysisRepository.getUnreadNotificationCountForUser(userId),
      });
    } catch (error) {
      next(error);
    }
  };
}

export function createMarkNotificationReadController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      const parsedId = notificationIdSchema.safeParse(
        request.params.notificationId,
      );
      if (!parsedId.success) {
        next(
          new ApiError(
            400,
            "INVALID_NOTIFICATION_ID",
            "Notification identifier is invalid.",
          ),
        );
        return;
      }

      const notification = analysisRepository.markNotificationReadForUser(
        parsedId.data,
        userId,
      );
      if (!notification) {
        next(
          new ApiError(
            404,
            "NOTIFICATION_NOT_FOUND",
            "The requested notification could not be found.",
          ),
        );
        return;
      }
      response.status(200).json({
        notification,
        unreadCount:
          analysisRepository.getUnreadNotificationCountForUser(userId),
      });
    } catch (error) {
      next(error);
    }
  };
}

export function createMarkAllNotificationsReadController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      const updatedCount =
        analysisRepository.markAllNotificationsReadForUser(userId);
      response.status(200).json({ updatedCount, unreadCount: 0 });
    } catch (error) {
      next(error);
    }
  };
}

export function createDeleteNotificationController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      const parsedId = notificationIdSchema.safeParse(
        request.params.notificationId,
      );
      if (!parsedId.success) {
        next(
          new ApiError(
            400,
            "INVALID_NOTIFICATION_ID",
            "Notification identifier is invalid.",
          ),
        );
        return;
      }

      const deletedCount = analysisRepository.deleteNotificationForUser(
        parsedId.data,
        userId,
      );
      if (deletedCount === 0) {
        next(
          new ApiError(
            404,
            "NOTIFICATION_NOT_FOUND",
            "The requested notification could not be found.",
          ),
        );
        return;
      }

      response.status(200).json({
        deletedCount,
        unreadCount:
          analysisRepository.getUnreadNotificationCountForUser(userId),
      });
    } catch (error) {
      next(error);
    }
  };
}

export function createClearNotificationsController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    try {
      const userId = requireUserId(request);
      const deletedCount =
        analysisRepository.deleteAllNotificationsForUser(userId);
      response.status(200).json({ deletedCount, unreadCount: 0 });
    } catch (error) {
      next(error);
    }
  };
}
