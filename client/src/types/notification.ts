export type NotificationType =
  | "analysis_completed"
  | "client_answer_submitted"
  | "collaboration_status_changed";

export interface UserNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  analysisId: string | null;
  responseId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  notifications: UserNotification[];
  unreadCount: number;
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}
