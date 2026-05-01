/**
 * Enrollment Service
 * 
 * Handles trainee enrollment in training sessions.
 * Supports individual and bulk enrollments.
 */

import { supabase, TABLES, EnrollmentStatus } from '../config/supabase';

export interface Enrollment {
  id: number;
  session_id: number;
  user_id: number;
  status: EnrollmentStatus;
  created_at: string;
  updated_at?: string;
}

export interface EnrollmentWithDetails extends Enrollment {
  session?: any;
  user?: any;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class EnrollmentService {
  /**
   * Enroll a trainee in a session
   * Can be done by trainee (self-enroll) or supervisor/admin
   */
  async enrollUser(
    sessionId: number,
    userId: number,
    enrolledBy?: number
  ): Promise<ServiceResponse> {
    try {
      console.log('[EnrollmentService] Enrolling user:', { sessionId, userId, enrolledBy });
      
      // Check if session exists and has capacity
      const { data: session, error: sessionError } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*, enrollment_count:session_enrollments(count)')
        .eq('id', sessionId)
        .single();

      if (sessionError || !session) {
        console.error('[EnrollmentService] Session not found:', sessionError);
        return {
          success: false,
          error: 'Session not found',
        };
      }

      // Check if session is published
      if (session.status !== 'PUBLISHED') {
        console.log('[EnrollmentService] Session not published:', session.status);
        return {
          success: false,
          error: 'Session is not available for enrollment',
        };
      }

      // Check if already enrolled
      const { data: existing } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .single();

      if (existing) {
        console.log('[EnrollmentService] User already enrolled:', existing);
        return {
          success: false,
          error: 'User is already enrolled in this session',
        };
      }

      // Check capacity
      const enrolledCount = session.enrollment_count?.[0]?.count || 0;
      if (enrolledCount >= session.max_capacity) {
        return {
          success: false,
          error: 'Session is full',
        };
      }

      // Create enrollment
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .insert({
          session_id: sessionId,
          user_id: userId,
          status: EnrollmentStatus.ACCEPTED,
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
        data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to enroll user',
      };
    }
  }

  /**
   * Bulk enroll multiple users (Supervisor/Admin only)
   */
  async bulkEnroll(
    sessionId: number,
    userIds: number[]
  ): Promise<ServiceResponse> {
    try {
      console.log('[EnrollmentService] Bulk enrolling users:', { sessionId, userIds });
      
      const results = {
        successful: [] as number[],
        failed: [] as { userId: number; error: string }[],
      };

      for (const userId of userIds) {
        const result = await this.enrollUser(sessionId, userId);
        if (result.success) {
          results.successful.push(userId);
        } else {
          results.failed.push({ userId, error: result.error || 'Unknown error' });
        }
      }

      console.log('[EnrollmentService] Bulk enroll results:', results);
      
      return {
        success: true,
        data: {
          enrolled: results.successful.length,
          failed: results.failed.length,
          details: results,
        },
      };
    } catch (error: any) {
      console.error('[EnrollmentService] Bulk enroll error:', error);
      return {
        success: false,
        error: error.message || 'Bulk enrollment failed',
      };
    }
  }

  /**
   * Get enrollments with filters
   */
  async getEnrollments(filters?: {
    sessionId?: number;
    userId?: number;
    status?: EnrollmentStatus;
  }): Promise<ServiceResponse> {
    try {
      let query = supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select(`
          *,
          session:training_sessions!session_enrollments_session_id_fkey(
            id,
            title,
            topic,
            scheduled_date,
            start_time,
            end_time,
            venue_name,
            trainer:users!training_sessions_trainer_id_fkey(
              id,
              full_name
            )
          ),
          user:users!session_enrollments_user_id_fkey(
            id,
            employee_id,
            full_name,
            email,
            mobile_number,
            department,
            designation
          )
        `);

      if (filters?.sessionId) {
        query = query.eq('session_id', filters.sessionId);
      }

      if (filters?.userId) {
        query = query.eq('user_id', filters.userId);
      }

      if (filters?.status) {
        query = query.eq('status', filters.status);
      }

      const { data, error } = await query.order('created_at', { ascending: false });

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
        error: error.message || 'Failed to fetch enrollments',
      };
    }
  }

  /**
   * Get user's enrolled sessions
   */
  async getUserEnrollments(userId: number): Promise<ServiceResponse> {
    return this.getEnrollments({ userId });
  }

  /**
   * Get session's enrolled users
   */
  async getSessionEnrollments(sessionId: number): Promise<ServiceResponse> {
    return this.getEnrollments({ sessionId });
  }

  /**
   * Update enrollment status (Accept/Decline invitation)
   */
  async updateEnrollmentStatus(
    enrollmentId: number,
    status: EnrollmentStatus
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .update({
          status,
          updated_at: new Date().toISOString(),
        })
        .eq('id', enrollmentId)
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
        error: error.message || 'Failed to update enrollment',
      };
    }
  }

  /**
   * Accept enrollment invitation
   */
  async acceptEnrollment(enrollmentId: number): Promise<ServiceResponse> {
    return this.updateEnrollmentStatus(enrollmentId, EnrollmentStatus.ACCEPTED);
  }

  /**
   * Decline enrollment invitation
   */
  async declineEnrollment(enrollmentId: number): Promise<ServiceResponse> {
    return this.updateEnrollmentStatus(enrollmentId, EnrollmentStatus.DECLINED);
  }

  /**
   * Remove enrollment (unenroll)
   */
  async removeEnrollment(enrollmentId: number): Promise<ServiceResponse> {
    try {
      // Check if attendance is already marked
      const { data: enrollment } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*, attendance:attendance(count)')
        .eq('id', enrollmentId)
        .single();

      if (enrollment?.attendance?.[0]?.count > 0) {
        return {
          success: false,
          error: 'Cannot unenroll: Attendance already marked',
        };
      }

      const { error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .delete()
        .eq('id', enrollmentId);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: { message: 'Enrollment removed successfully' },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to remove enrollment',
      };
    }
  }

  /**
   * Get enrollment by session and user
   */
  async getEnrollmentBySessionAndUser(
    sessionId: number,
    userId: number
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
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
        error: error.message || 'Failed to fetch enrollment',
      };
    }
  }

  /**
   * Check if user is enrolled in a session
   */
  async isUserEnrolled(sessionId: number, userId: number): Promise<boolean> {
    const result = await this.getEnrollmentBySessionAndUser(sessionId, userId);
    return result.success && !!result.data;
  }

  /**
   * Get enrollment statistics for a session
   */
  async getEnrollmentStats(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('status')
        .eq('session_id', sessionId);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      const stats = {
        total: data.length,
        invited: data.filter((e) => e.status === EnrollmentStatus.INVITED).length,
        accepted: data.filter((e) => e.status === EnrollmentStatus.ACCEPTED).length,
        declined: data.filter((e) => e.status === EnrollmentStatus.DECLINED).length,
        attended: data.filter((e) => e.status === EnrollmentStatus.ATTENDED).length,
        absent: data.filter((e) => e.status === EnrollmentStatus.ABSENT).length,
      };

      return {
        success: true,
        data: stats,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to get enrollment stats',
      };
    }
  }
}

export default new EnrollmentService();
