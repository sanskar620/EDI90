/**
 * Notifications Service
 * 
 * Handles user notifications storage and retrieval.
 * Integrates with push notifications (FCM) for real-time alerts.
 */

import { supabase, TABLES, NotificationType } from '../config/supabase';

export interface Notification {
  id: number;
  user_id: number;
  notification_type: NotificationType;
  title: string;
  message: string;
  data?: any;
  is_read: boolean;
  created_at: string;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class NotificationsService {
  /**
   * Create a notification for a user
   */
  async createNotification(
    userId: number,
    type: NotificationType,
    title: string,
    message: string,
    data?: any
  ): Promise<ServiceResponse> {
    try {
      const { data: notification, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .insert({
          user_id: userId,
          notification_type: type,
          title,
          message,
          data,
          is_read: false,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: notification,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to create notification',
      };
    }
  }

  /**
   * Send notification to multiple users
   */
  async sendBulkNotifications(
    userIds: number[],
    type: NotificationType,
    title: string,
    message: string,
    data?: any
  ): Promise<ServiceResponse> {
    try {
      const notifications = userIds.map((userId) => ({
        user_id: userId,
        notification_type: type,
        title,
        message,
        data,
        is_read: false,
        created_at: new Date().toISOString(),
      }));

      const { data, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .insert(notifications)
        .select();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: {
          sent: data.length,
          notifications: data,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to send bulk notifications',
      };
    }
  }

  /**
   * Get notifications for a user
   */
  async getNotifications(
    userId: number,
    filters?: {
      unreadOnly?: boolean;
      type?: NotificationType;
      limit?: number;
    }
  ): Promise<ServiceResponse> {
    try {
      let query = supabase
        .from(TABLES.NOTIFICATIONS)
        .select('*')
        .eq('user_id', userId);

      if (filters?.unreadOnly) {
        query = query.eq('is_read', false);
      }

      if (filters?.type) {
        query = query.eq('notification_type', filters.type);
      }

      query = query.order('created_at', { ascending: false });

      if (filters?.limit) {
        query = query.limit(filters.limit);
      }

      const { data, error } = await query;

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch notifications',
      };
    }
  }

  /**
   * Get unread notifications count
   */
  async getUnreadCount(userId: number): Promise<ServiceResponse> {
    try {
      const { count, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: { count: count || 0 },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to get unread count',
      };
    }
  }

  /**
   * Mark notification as read
   */
  async markAsRead(notificationId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .update({ is_read: true })
        .eq('id', notificationId)
        .select()
        .single();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to mark as read',
      };
    }
  }

  /**
   * Mark all notifications as read for a user
   */
  async markAllAsRead(userId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false)
        .select();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: {
          marked: data.length,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to mark all as read',
      };
    }
  }

  /**
   * Delete notification
   */
  async deleteNotification(notificationId: number): Promise<ServiceResponse> {
    try {
      const { error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .delete()
        .eq('id', notificationId);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: { message: 'Notification deleted successfully' },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to delete notification',
      };
    }
  }

  /**
   * Delete all read notifications for a user
   */
  async deleteReadNotifications(userId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.NOTIFICATIONS)
        .delete()
        .eq('user_id', userId)
        .eq('is_read', true)
        .select();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: {
          deleted: data?.length || 0,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to delete notifications',
      };
    }
  }

  /**
   * Send session reminder notifications (24 hours before)
   */
  async sendSessionReminder(sessionId: number): Promise<ServiceResponse> {
    try {
      // Get session details
      const { data: session, error: sessionError } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*, enrollments:session_enrollments(user_id)')
        .eq('id', sessionId)
        .single();

      if (sessionError || !session) {
        return {
          success: false,
          error: 'Session not found',
        };
      }

      // Get enrolled user IDs
      const userIds = session.enrollments.map((e: any) => e.user_id);

      if (userIds.length === 0) {
        return {
          success: true,
          data: { sent: 0, message: 'No enrolled users' },
        };
      }

      // Send notifications
      return this.sendBulkNotifications(
        userIds,
        NotificationType.REMINDER_24H,
        'Training Reminder',
        `Training session "${session.title}" starts tomorrow at ${new Date(
          session.start_time
        ).toLocaleTimeString()}`,
        { session_id: sessionId }
      );
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to send session reminder',
      };
    }
  }

  /**
   * Send material release notification
   */
  async sendMaterialReleaseNotification(
    sessionId: number,
    materialTitle: string
  ): Promise<ServiceResponse> {
    try {
      // Get enrolled users
      const { data: enrollments } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('user_id, session:training_sessions(title)')
        .eq('session_id', sessionId);

      if (!enrollments || enrollments.length === 0) {
        return {
          success: true,
          data: { sent: 0 },
        };
      }

      const userIds = enrollments.map((e: any) => e.user_id);
      const sessionTitle = enrollments[0]?.session?.title || 'Training Session';

      return this.sendBulkNotifications(
        userIds,
        NotificationType.MATERIAL_RELEASED,
        'New Material Available',
        `"${materialTitle}" has been uploaded for ${sessionTitle}`,
        { session_id: sessionId }
      );
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to send material notification',
      };
    }
  }

  /**
   * Send assessment result notification
   */
  async sendAssessmentResultNotification(
    userId: number,
    sessionTitle: string,
    score: number,
    passed: boolean
  ): Promise<ServiceResponse> {
    return this.createNotification(
      userId,
      NotificationType.RESULT_PUBLISHED,
      'Assessment Results',
      `Your ${sessionTitle} assessment result: ${score}% - ${
        passed ? 'Passed' : 'Failed'
      }`,
      { score, passed }
    );
  }
}

export default new NotificationsService();
