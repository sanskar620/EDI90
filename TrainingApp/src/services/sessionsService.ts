/**
 * Training Sessions Service
 * 
 * Handles all training session management operations.
 * CRUD operations for training sessions with role-based access.
 */

import { supabase, TABLES, SessionStatus, UserRole } from '../config/supabase';

export interface TrainingSession {
  id: number;
  title: string;
  description?: string;
  topic: string;
  module_code: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  venue_name: string;
  campus_id?: number;
  trainer_id: number;
  status: SessionStatus;
  max_capacity: number;
  is_materials_released: boolean;
  pre_test_enabled: boolean;
  post_test_enabled: boolean;
  passing_threshold: number;
  created_at: string;
  updated_at?: string;
}

export interface SessionWithTrainer extends TrainingSession {
  trainer_name?: string;
  enrolled_count?: number;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class SessionsService {
  /**
   * Get all sessions with optional filters
   */
  async getSessions(filters?: {
    status?: SessionStatus;
    trainerId?: number;
    topic?: string;
    role?: UserRole;
    currentUserId?: number;
  }): Promise<ServiceResponse> {
    try {
      let query = supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select(`
          *,
          trainer:users!training_sessions_trainer_id_fkey(
            id,
            full_name,
            email
          )
        `);

      // Role-based filtering
      if (filters?.role === UserRole.TRAINER && filters?.currentUserId) {
        query = query.eq('trainer_id', filters.currentUserId);
      } else if (filters?.role === UserRole.TRAINEE) {
        query = query.eq('status', SessionStatus.PUBLISHED);
      }

      // Apply additional filters
      if (filters?.status) {
        query = query.eq('status', filters.status);
      }

      if (filters?.trainerId) {
        query = query.eq('trainer_id', filters.trainerId);
      }

      if (filters?.topic) {
        query = query.ilike('topic', `%${filters.topic}%`);
      }

      const { data, error } = await query.order('scheduled_date', { ascending: true });

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      // Enrich with enrollment counts
      const sessionsWithCounts = await Promise.all(
        data.map(async (session: any) => {
          const { count } = await supabase
            .from(TABLES.SESSION_ENROLLMENTS)
            .select('*', { count: 'exact', head: true })
            .eq('session_id', session.id);

          return {
            ...session,
            trainer_name: session.trainer?.full_name,
            enrolled_count: count || 0,
          };
        })
      );

      return {
        success: true,
        data: sessionsWithCounts,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch sessions',
      };
    }
  }

  /**
   * Get session by ID
   */
  async getSessionById(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select(`
          *,
          trainer:users!training_sessions_trainer_id_fkey(
            id,
            full_name,
            email,
            mobile_number
          )
        `)
        .eq('id', sessionId)
        .single();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      // Get enrollment count
      const { count } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*', { count: 'exact', head: true })
        .eq('session_id', sessionId);

      return {
        success: true,
        data: {
          ...data,
          trainer_name: data.trainer?.full_name,
          enrolled_count: count || 0,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch session',
      };
    }
  }

  /**
   * Create new training session (Trainer only)
   */
  async createSession(sessionData: Partial<TrainingSession>): Promise<ServiceResponse> {
    try {
      console.log('[SessionsService] Creating session with data:', JSON.stringify(sessionData, null, 2));
      
      const insertData: Record<string, any> = {
        ...sessionData,
        status: SessionStatus.DRAFT,
        is_materials_released: false,
        max_retakes: (sessionData as any).max_retakes ?? 2,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      
      // Strip undefined values — PostgREST can reject them
      Object.keys(insertData).forEach(key => {
        if (insertData[key] === undefined) {
          delete insertData[key];
        }
      });
      
      console.log('[SessionsService] Insert data:', JSON.stringify(insertData, null, 2));
      
      const { data, error } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .insert(insertData)
        .select()
        .single();

      if (error) {
        console.error('[SessionsService] Create session error:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      console.log('[SessionsService] Session created successfully:', data);
      return {
        success: true,
        data,
      };
    } catch (error: any) {
      console.error('[SessionsService] Create session exception:', error);
      return {
        success: false,
        error: error.message || 'Failed to create session',
      };
    }
  }

  /**
   * Update training session (Trainer/owner only)
   */
  async updateSession(
    sessionId: number,
    updates: Partial<TrainingSession>
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .update({
          ...updates,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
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
        error: error.message || 'Failed to update session',
      };
    }
  }

  /**
   * Publish a session — makes it visible to trainees for enrollment
   */
  async publishSession(sessionId: number): Promise<ServiceResponse> {
    return this.updateSession(sessionId, { status: SessionStatus.PUBLISHED });
  }

  /**
   * Delete/Cancel session (soft delete)
   */
  async deleteSession(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .update({
          status: SessionStatus.CANCELLED,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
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
        error: error.message || 'Failed to delete session',
      };
    }
  }

  /**
   * Publish session (make available for enrollment)
   */
  async publishSession(sessionId: number): Promise<ServiceResponse> {
    return this.updateSession(sessionId, { status: SessionStatus.PUBLISHED });
  }

  /**
   * Get enrolled users for a session
   */
  async getSessionEnrollments(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select(`
          *,
          user:users!session_enrollments_user_id_fkey(
            id,
            employee_id,
            full_name,
            email,
            mobile_number,
            department,
            designation
          )
        `)
        .eq('session_id', sessionId);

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
   * Get sessions for a specific user (as trainee)
   */
  async getUserSessions(userId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select(`
          *,
          session:training_sessions!session_enrollments_session_id_fkey(
            *,
            trainer:users!training_sessions_trainer_id_fkey(
              id,
              full_name
            )
          )
        `)
        .eq('user_id', userId);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: data.map((enrollment: any) => ({
          ...enrollment.session,
          enrollment_status: enrollment.status,
          enrollment_id: enrollment.id,
          trainer_name: enrollment.session?.trainer?.full_name,
        })),
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch user sessions',
      };
    }
  }

  /**
   * Get upcoming/available sessions (all published sessions from today onward)
   */
  async getUpcomingSessions(limit = 50): Promise<ServiceResponse> {
    try {
      // Use start of today (midnight) so all of today's sessions are included
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { data, error } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select(`
          *,
          trainer:users!training_sessions_trainer_id_fkey(
            id,
            full_name
          )
        `)
        .in('status', [SessionStatus.PUBLISHED, SessionStatus.IN_PROGRESS])
        .gte('scheduled_date', todayStart.toISOString())
        .order('scheduled_date', { ascending: true })
        .limit(limit);

      if (error) {
        console.error('[SessionsService] getUpcomingSessions error:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      console.log(`[SessionsService] Fetched ${data?.length || 0} upcoming sessions`);
      return {
        success: true,
        data: data.map((session: any) => ({
          ...session,
          trainer_name: session.trainer?.full_name,
        })),
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch upcoming sessions',
      };
    }
  }
}

export default new SessionsService();
