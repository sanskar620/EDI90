/**
 * Reporting & Analytics Service
 * 
 * Generates reports and analytics for training program.
 * Role-based access: Supervisors and Admins can view all, Trainers see their data only.
 */

import { supabase, TABLES } from '../config/supabase';

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class ReportingService {
  /**
   * Get attendance report for a session
   */
  async getAttendanceReport(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data: session } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*, trainer:users!training_sessions_trainer_id_fkey(full_name)')
        .eq('id', sessionId)
        .single();

      const { data: enrollments, count: totalEnrolled } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*', { count: 'exact' })
        .eq('session_id', sessionId);

      const { data: attendance, count: totalPresent } = await supabase
        .from(TABLES.ATTENDANCE)
        .select('*', { count: 'exact' })
        .eq('session_id', sessionId);

      const attendanceRate =
        totalEnrolled && totalEnrolled > 0
          ? ((totalPresent || 0) / totalEnrolled) * 100
          : 0;

      return {
        success: true,
        data: {
          session_id: sessionId,
          session_title: session?.title,
          trainer: session?.trainer?.full_name,
          scheduled_date: session?.scheduled_date,
          total_enrolled: totalEnrolled || 0,
          total_present: totalPresent || 0,
          total_absent: (totalEnrolled || 0) - (totalPresent || 0),
          attendance_rate: attendanceRate.toFixed(2),
          attendance_records: attendance,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to generate attendance report',
      };
    }
  }

  /**
   * Get session completion report
   */
  async getSessionReport(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data: session } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*')
        .eq('id', sessionId)
        .single();

      // Enrollment stats
      const { data: enrollments } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('status')
        .eq('session_id', sessionId);

      const enrollmentStats = {
        total: enrollments?.length || 0,
        accepted: enrollments?.filter((e) => e.status === 'ACCEPTED').length || 0,
        declined: enrollments?.filter((e) => e.status === 'DECLINED').length || 0,
        attended: enrollments?.filter((e) => e.status === 'ATTENDED').length || 0,
        absent: enrollments?.filter((e) => e.status === 'ABSENT').length || 0,
      };

      // Materials stats
      const { count: materialsCount } = await supabase
        .from(TABLES.MATERIALS)
        .select('*', { count: 'exact', head: true })
        .eq('topic', session?.topic)
        .eq('is_active', true);

      // Assessment stats
      const { data: assessments } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .select('*')
        .eq('session_id', sessionId);

      const avgScore =
        assessments && assessments.length > 0
          ? assessments.reduce((sum, a) => sum + a.score_percentage, 0) /
            assessments.length
          : 0;

      const passRate =
        assessments && assessments.length > 0
          ? (assessments.filter((a) => a.passed).length / assessments.length) * 100
          : 0;

      return {
        success: true,
        data: {
          session,
          enrollment_stats: enrollmentStats,
          materials_count: materialsCount || 0,
          assessment_stats: {
            total_attempts: assessments?.length || 0,
            average_score: avgScore.toFixed(2),
            pass_rate: passRate.toFixed(2),
          },
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to generate session report',
      };
    }
  }

  /**
   * Get performance report for a user
   */
  async getUserPerformanceReport(userId: number): Promise<ServiceResponse> {
    try {
      // Get user info
      const { data: user } = await supabase
        .from(TABLES.USERS)
        .select('*')
        .eq('id', userId)
        .single();

      // Attendance history
      const { data: attendance, count: attendanceCount } = await supabase
        .from(TABLES.ATTENDANCE)
        .select('*', { count: 'exact' })
        .eq('user_id', userId);

      // Assessment history
      const { data: assessments } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .select('*')
        .eq('user_id', userId);

      const avgScore =
        assessments && assessments.length > 0
          ? assessments.reduce((sum, a) => sum + a.score_percentage, 0) /
            assessments.length
          : 0;

      const passedCount = assessments?.filter((a) => a.passed).length || 0;

      // Certificates
      const { count: certificatesCount } = await supabase
        .from(TABLES.CERTIFICATES)
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId);

      // Enrollments
      const { count: enrollmentsCount } = await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId);

      return {
        success: true,
        data: {
          user: {
            id: user?.id,
            employee_id: user?.employee_id,
            full_name: user?.full_name,
            department: user?.department,
            designation: user?.designation,
          },
          summary: {
            total_sessions_enrolled: enrollmentsCount || 0,
            total_sessions_attended: attendanceCount || 0,
            attendance_rate:
              enrollmentsCount && enrollmentsCount > 0
                ? (((attendanceCount || 0) / enrollmentsCount) * 100).toFixed(2)
                : '0.00',
            total_assessments: assessments?.length || 0,
            assessments_passed: passedCount,
            average_score: avgScore.toFixed(2),
            certificates_earned: certificatesCount || 0,
          },
          attendance_history: attendance,
          assessment_history: assessments,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to generate performance report',
      };
    }
  }

  /**
   * Get trainer activity report
   */
  async getTrainerReport(trainerId: number): Promise<ServiceResponse> {
    try {
      const { data: trainer } = await supabase
        .from(TABLES.USERS)
        .select('*')
        .eq('id', trainerId)
        .single();

      // Sessions conducted
      const { data: sessions } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*')
        .eq('trainer_id', trainerId);

      const totalSessions = sessions?.length || 0;
      const completedSessions =
        sessions?.filter((s) => s.status === 'COMPLETED').length || 0;
      const ongoingSessions =
        sessions?.filter((s) => s.status === 'ONGOING').length || 0;

      // Total trainees trained
      const sessionIds = sessions?.map((s) => s.id) || [];
      let totalTraineesTrained = 0;

      if (sessionIds.length > 0) {
        const { count } = await supabase
          .from(TABLES.SESSION_ENROLLMENTS)
          .select('*', { count: 'exact', head: true })
          .in('session_id', sessionIds)
          .eq('status', 'ATTENDED');

        totalTraineesTrained = count || 0;
      }

      // Materials uploaded
      const { count: materialsCount } = await supabase
        .from(TABLES.MATERIALS)
        .select('*', { count: 'exact', head: true })
        .eq('is_active', true);

      return {
        success: true,
        data: {
          trainer: {
            id: trainer?.id,
            employee_id: trainer?.employee_id,
            full_name: trainer?.full_name,
            department: trainer?.department,
          },
          summary: {
            total_sessions: totalSessions,
            completed_sessions: completedSessions,
            ongoing_sessions: ongoingSessions,
            total_trainees_trained: totalTraineesTrained,
            materials_uploaded: materialsCount || 0,
          },
          sessions,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to generate trainer report',
      };
    }
  }

  /**
   * Get overall dashboard statistics (Supervisor/Admin)
   */
  async getDashboardStats(): Promise<ServiceResponse> {
    try {
      // Total users by role
      const { data: users } = await supabase
        .from(TABLES.USERS)
        .select('role, status');

      const userStats = {
        total: users?.length || 0,
        active: users?.filter((u) => u.status === 'ACTIVE').length || 0,
        trainees: users?.filter((u) => u.role === 'TRAINEE').length || 0,
        trainers: users?.filter((u) => u.role === 'TRAINER').length || 0,
        supervisors: users?.filter((u) => u.role === 'SUPERVISOR').length || 0,
      };

      // Sessions stats
      const { data: sessions } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('status');

      const sessionStats = {
        total: sessions?.length || 0,
        published: sessions?.filter((s) => s.status === 'PUBLISHED').length || 0,
        ongoing: sessions?.filter((s) => s.status === 'ONGOING').length || 0,
        completed: sessions?.filter((s) => s.status === 'COMPLETED').length || 0,
      };

      // Attendance today
      const today = new Date().toISOString().split('T')[0];
      const { count: attendanceToday } = await supabase
        .from(TABLES.ATTENDANCE)
        .select('*', { count: 'exact', head: true })
        .gte('check_in_time', `${today}T00:00:00`)
        .lte('check_in_time', `${today}T23:59:59`);

      // Materials count
      const { count: materialsCount } = await supabase
        .from(TABLES.MATERIALS)
        .select('*', { count: 'exact', head: true })
        .eq('is_active', true);

      // Certificates issued
      const { count: certificatesCount } = await supabase
        .from(TABLES.CERTIFICATES)
        .select('*', { count: 'exact', head: true });

      return {
        success: true,
        data: {
          user_stats: userStats,
          session_stats: sessionStats,
          attendance_today: attendanceToday || 0,
          materials_count: materialsCount || 0,
          certificates_issued: certificatesCount || 0,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to fetch dashboard stats',
      };
    }
  }

  /**
   * Get monthly training report
   */
  async getMonthlyReport(year: number, month: number): Promise<ServiceResponse> {
    try {
      const startDate = new Date(year, month - 1, 1).toISOString();
      const endDate = new Date(year, month, 0).toISOString();

      // Sessions in month
      const { data: sessions } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('*')
        .gte('scheduled_date', startDate)
        .lte('scheduled_date', endDate);

      // Attendance in month
      const { count: attendanceCount } = await supabase
        .from(TABLES.ATTENDANCE)
        .select('*', { count: 'exact', head: true })
        .gte('check_in_time', startDate)
        .lte('check_in_time', endDate);

      // Assessments completed
      const { data: assessments } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .select('*')
        .gte('created_at', startDate)
        .lte('created_at', endDate);

      return {
        success: true,
        data: {
          period: { year, month },
          sessions: {
            total: sessions?.length || 0,
            completed: sessions?.filter((s) => s.status === 'COMPLETED').length || 0,
          },
          attendance: {
            total_check_ins: attendanceCount || 0,
          },
          assessments: {
            total: assessments?.length || 0,
            average_score:
              assessments && assessments.length > 0
                ? (
                    assessments.reduce((sum, a) => sum + a.score_percentage, 0) /
                    assessments.length
                  ).toFixed(2)
                : '0.00',
          },
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to generate monthly report',
      };
    }
  }
}

export default new ReportingService();
