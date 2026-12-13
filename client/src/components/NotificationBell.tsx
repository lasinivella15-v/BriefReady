import {
  Bell,
  Check,
  CheckCheck,
  LoaderCircle,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getNotifications,
  clearNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationRequestError,
} from "../services/notificationService";
import type { UserNotification } from "../types/notification";

const pageSize = 10;

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Recently"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export default function NotificationBell() {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [deletingNotificationId, setDeletingNotificationId] = useState<
    string | null
  >(null);
  const [totalCount, setTotalCount] = useState(0);
  const [activeNotificationId, setActiveNotificationId] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const notificationsRef = useRef<UserNotification[]>([]);

  const loadNotifications = useCallback(
    async (append = false) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage("");
      try {
        const page = await getNotifications(
          pageSize,
          append ? notificationsRef.current.length : 0,
        );
        const nextNotifications = append
          ? [...notificationsRef.current, ...page.notifications]
          : page.notifications;
        notificationsRef.current = nextNotifications;
        setNotifications(nextNotifications);
        setUnreadCount(page.unreadCount);
        setTotalCount(page.pagination.total);
        setHasMore(page.pagination.hasMore);
      } catch (error) {
        setErrorMessage(
          error instanceof NotificationRequestError
            ? error.message
            : "Notifications couldn't be loaded. Please try again.",
        );
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadNotifications();
    const intervalId = window.setInterval(() => {
      void loadNotifications();
    }, 30_000);
    return () => window.clearInterval(intervalId);
  }, [loadNotifications]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handleOutsideClick(event: MouseEvent) {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isOpen]);

  async function handleMarkRead(notificationId: string) {
    setActiveNotificationId(notificationId);
    setErrorMessage("");
    try {
      const result = await markNotificationRead(notificationId);
      const updatedNotifications = notificationsRef.current.map((notification) =>
        notification.id === notificationId ? result.notification : notification,
      );
      notificationsRef.current = updatedNotifications;
      setNotifications(updatedNotifications);
      setUnreadCount(result.unreadCount);
    } catch (error) {
      setErrorMessage(
        error instanceof NotificationRequestError
          ? error.message
          : "That notification couldn't be updated. Please try again.",
      );
    } finally {
      setActiveNotificationId(null);
    }
  }

  async function handleMarkAllRead() {
    setIsMarkingAll(true);
    setErrorMessage("");
    try {
      const result = await markAllNotificationsRead();
      const readAt = new Date().toISOString();
      const updatedNotifications = notificationsRef.current.map(
        (notification) => ({
          ...notification,
          readAt: notification.readAt ?? readAt,
        }),
      );
      notificationsRef.current = updatedNotifications;
      setNotifications(updatedNotifications);
      setUnreadCount(result.unreadCount);
    } catch (error) {
      setErrorMessage(
        error instanceof NotificationRequestError
          ? error.message
          : "Notifications couldn't be updated. Please try again.",
      );
    } finally {
      setIsMarkingAll(false);
    }
  }

  async function handleDelete(notificationId: string) {
    const previousNotifications = notificationsRef.current;
    const previousUnreadCount = unreadCount;
    const previousTotalCount = totalCount;
    const notificationToDelete = previousNotifications.find(
      (notification) => notification.id === notificationId,
    );
    if (!notificationToDelete) {
      return;
    }

    setDeletingNotificationId(notificationId);
    setErrorMessage("");
    const updatedNotifications = previousNotifications.filter(
      (notification) => notification.id !== notificationId,
    );
    const nextUnreadCount =
      notificationToDelete.readAt === null
        ? Math.max(0, previousUnreadCount - 1)
        : previousUnreadCount;
    const nextTotalCount = Math.max(0, previousTotalCount - 1);
    notificationsRef.current = updatedNotifications;
    setNotifications(updatedNotifications);
    setUnreadCount(nextUnreadCount);
    setTotalCount(nextTotalCount);
    setHasMore(nextTotalCount > updatedNotifications.length);

    try {
      const result = await deleteNotification(notificationId);
      setUnreadCount(result.unreadCount);
      const confirmedTotalCount = Math.max(
        0,
        previousTotalCount - result.deletedCount,
      );
      setTotalCount(confirmedTotalCount);
      setHasMore(confirmedTotalCount > updatedNotifications.length);
    } catch (error) {
      notificationsRef.current = previousNotifications;
      setNotifications(previousNotifications);
      setUnreadCount(previousUnreadCount);
      setTotalCount(previousTotalCount);
      setHasMore(previousTotalCount > previousNotifications.length);
      setErrorMessage(
        error instanceof NotificationRequestError
          ? error.message
          : "That notification couldn't be deleted. Please try again.",
      );
    } finally {
      setDeletingNotificationId(null);
    }
  }

  async function handleClearAll() {
    if (
      !window.confirm(
        "Clear all notifications? This action cannot be undone.",
      )
    ) {
      return;
    }

    const previousNotifications = notificationsRef.current;
    const previousUnreadCount = unreadCount;
    const previousTotalCount = totalCount;
    setIsClearingAll(true);
    setErrorMessage("");
    notificationsRef.current = [];
    setNotifications([]);
    setUnreadCount(0);
    setTotalCount(0);
    setHasMore(false);

    try {
      await clearNotifications();
    } catch (error) {
      notificationsRef.current = previousNotifications;
      setNotifications(previousNotifications);
      setUnreadCount(previousUnreadCount);
      setTotalCount(previousTotalCount);
      setHasMore(previousTotalCount > previousNotifications.length);
      setErrorMessage(
        error instanceof NotificationRequestError
          ? error.message
          : "Notifications couldn't be cleared. Please try again.",
      );
    } finally {
      setIsClearingAll(false);
    }
  }

  const buttonLabel =
    unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : "Notifications";

  return (
    <div
      className="br-notification"
      ref={containerRef}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          setIsOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="br-btn br-btn-secondary br-notification-trigger"
        aria-label={buttonLabel}
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        onClick={() => setIsOpen((open) => !open)}
      >
        <Bell size={17} aria-hidden="true" />
        <span className="br-notification-trigger-label">Notifications</span>
        {unreadCount > 0 && (
          <span className="br-notification-count" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <section
          id="notification-panel"
          className="br-notification-panel"
          aria-label="Notifications"
        >
          <div className="br-notification-heading">
            <div>
              <h2>Notifications</h2>
              <p>{unreadCount} unread</p>
            </div>
            <div className="br-notification-heading-actions">
              <button
                type="button"
                className="br-notification-close"
                aria-label="Refresh notifications"
                onClick={() => void loadNotifications()}
                disabled={isLoading}
              >
                {isLoading ? (
                  <LoaderCircle
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <RotateCw size={14} aria-hidden="true" />
                )}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="br-notification-text-button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={isMarkingAll}
                >
                  {isMarkingAll ? (
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCheck size={14} aria-hidden="true" />
                  )}
                  Mark all read
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  className="br-notification-text-button br-notification-clear-all"
                  onClick={() => void handleClearAll()}
                  disabled={isClearingAll}
                >
                  {isClearingAll ? (
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={14} aria-hidden="true" />
                  )}
                  Clear all notifications
                </button>
              )}
              <button
                type="button"
                className="br-notification-close"
                aria-label="Close notifications"
                onClick={() => setIsOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          {errorMessage && (
            <div className="br-notification-error" role="alert">
              <span>{errorMessage}</span>
              <button
                type="button"
                className="br-notification-retry"
                aria-label="Retry loading notifications"
                onClick={() => void loadNotifications()}
              >
                <RotateCw size={14} aria-hidden="true" />
              </button>
            </div>
          )}

          {isLoading ? (
            <p className="br-notification-state" role="status">
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              Loading notifications...
            </p>
          ) : notifications.length === 0 ? (
            <p className="br-notification-state">You&apos;re all caught up.</p>
          ) : (
            <>
              <ul className="br-notification-list">
                {notifications.map((notification) => (
                  <li
                    className={`br-notification-item ${
                      notification.readAt ? "is-read" : "is-unread"
                    }`}
                    key={notification.id}
                  >
                    <div className="br-notification-item-copy">
                      <p className="br-notification-item-title">
                        {notification.title}
                      </p>
                      <p className="br-notification-item-message">
                        {notification.message}
                      </p>
                      <time dateTime={notification.createdAt}>
                        {formatCreatedAt(notification.createdAt)}
                      </time>
                    </div>
                    <div className="br-notification-item-actions">
                      {!notification.readAt && (
                        <button
                          type="button"
                          className="br-notification-read-button"
                          aria-label={`Mark as read: ${notification.title}`}
                          onClick={() => void handleMarkRead(notification.id)}
                          disabled={activeNotificationId === notification.id}
                        >
                          {activeNotificationId === notification.id ? (
                            <LoaderCircle
                              size={15}
                              className="animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check size={15} aria-hidden="true" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        className="br-notification-delete-button"
                        aria-label={`Delete notification: ${notification.title}`}
                        onClick={() => void handleDelete(notification.id)}
                        disabled={deletingNotificationId === notification.id}
                      >
                        {deletingNotificationId === notification.id ? (
                          <LoaderCircle
                            size={15}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 size={15} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {hasMore && (
                <button
                  type="button"
                  className="br-notification-load-more"
                  onClick={() => void loadNotifications(true)}
                  disabled={isLoadingMore}
                >
                  {isLoadingMore && (
                    <LoaderCircle
                      size={14}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Load more
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
