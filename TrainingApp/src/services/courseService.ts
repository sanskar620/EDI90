/**
 * Course Service
 * 
 * Handles CRUD for courses, course materials, and course enrollments.
 * Courses are separate from Sessions — they contain learning content
 * (videos, PDFs, quizzes) that trainees work through.
 */

import { supabase, TABLES } from '../config/supabase';

export interface Course {
  id: number;
  title: string;
  description?: string;
  topic: string;
  trainer_id: number;
  status: string;
  thumbnail_url?: string;
  created_at: string;
  updated_at?: string;
  // joined fields
  trainer_name?: string;
  material_count?: number;
  enrolled_count?: number;
}

export interface CourseMaterial {
  id: number;
  course_id: number;
  title: string;
  material_type: 'VIDEO' | 'PDF' | 'QUIZ' | 'DOCUMENT' | 'LINK';
  content_url?: string;
  quiz_data?: any;
  description?: string;
  duration_seconds?: number;
  order_index: number;
  created_at: string;
}

export interface CourseEnrollment {
  id: number;
  course_id: number;
  user_id: number;
  progress: number;
  status: string;
  enrolled_at: string;
  completed_at?: string;
  // joined
  course?: Course;
  user_name?: string;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class CourseService {

  // ═══════════════════════════════════════════
  // COURSE CRUD
  // ═══════════════════════════════════════════

  async createCourse(course: {
    title: string;
    description?: string;
    topic: string;
    trainer_id: number;
    status?: string;
  }): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .insert({
          ...course,
          status: course.status || 'DRAFT',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async updateCourse(courseId: number, updates: Partial<Course>): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', courseId)
        .select()
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async publishCourse(courseId: number): Promise<ServiceResponse> {
    return this.updateCourse(courseId, { status: 'PUBLISHED' } as any);
  }

  async getAllCourses(): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .select('*')
        .order('created_at', { ascending: false });

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getPublishedCourses(): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .select('*')
        .eq('status', 'PUBLISHED')
        .order('created_at', { ascending: false });

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getTrainerCourses(trainerId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .select('*')
        .eq('trainer_id', trainerId)
        .order('created_at', { ascending: false });

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getCourseById(courseId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSES)
        .select('*')
        .eq('id', courseId)
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // ═══════════════════════════════════════════
  // COURSE MATERIALS
  // ═══════════════════════════════════════════

  async addMaterial(material: {
    course_id: number;
    title: string;
    material_type: string;
    content_url?: string;
    quiz_data?: any;
    description?: string;
    duration_seconds?: number;
    order_index?: number;
  }): Promise<ServiceResponse> {
    try {
      // Auto order_index if not provided
      if (!material.order_index) {
        const { data: existing } = await supabase
          .from(TABLES.COURSE_MATERIALS)
          .select('order_index')
          .eq('course_id', material.course_id)
          .order('order_index', { ascending: false })
          .limit(1);

        material.order_index = (existing?.[0]?.order_index || 0) + 1;
      }

      const { data, error } = await supabase
        .from(TABLES.COURSE_MATERIALS)
        .insert({
          ...material,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getCourseMaterials(courseId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.COURSE_MATERIALS)
        .select('*')
        .eq('course_id', courseId)
        .order('order_index', { ascending: true });

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async deleteMaterial(materialId: number): Promise<ServiceResponse> {
    try {
      const { error } = await supabase
        .from(TABLES.COURSE_MATERIALS)
        .delete()
        .eq('id', materialId);

      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // ═══════════════════════════════════════════
  // ENROLLMENTS
  // ═══════════════════════════════════════════

  async enrollTrainees(courseId: number, userIds: number[]): Promise<ServiceResponse> {
    try {
      const records = userIds.map(uid => ({
        course_id: courseId,
        user_id: uid,
        progress: 0,
        status: 'ENROLLED',
        enrolled_at: new Date().toISOString(),
      }));

      const { data, error } = await supabase
        .from(TABLES.COURSE_ENROLLMENTS)
        .upsert(records, { onConflict: 'course_id,user_id' })
        .select();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getEnrolledCourses(userId: number): Promise<ServiceResponse> {
    try {
      // Get enrollments with course data
      const { data: enrollments, error: enrollError } = await supabase
        .from(TABLES.COURSE_ENROLLMENTS)
        .select('*')
        .eq('user_id', userId);

      if (enrollError) return { success: false, error: enrollError.message };
      if (!enrollments || enrollments.length === 0) return { success: true, data: [] };

      // Get the course IDs
      const courseIds = enrollments.map((e: any) => e.course_id);

      // Fetch the courses
      const { data: courses, error: courseError } = await supabase
        .from(TABLES.COURSES)
        .select('*')
        .in('id', courseIds);

      if (courseError) return { success: false, error: courseError.message };

      // Merge enrollment data with course data
      const merged = enrollments.map((enrollment: any) => {
        const course = courses?.find((c: any) => c.id === enrollment.course_id);
        return { ...enrollment, course };
      });

      return { success: true, data: merged };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getCourseEnrollees(courseId: number): Promise<ServiceResponse> {
    try {
      const { data: enrollments, error: enrollError } = await supabase
        .from(TABLES.COURSE_ENROLLMENTS)
        .select('*')
        .eq('course_id', courseId);

      if (enrollError) return { success: false, error: enrollError.message };
      if (!enrollments || enrollments.length === 0) return { success: true, data: [] };

      const userIds = enrollments.map((e: any) => e.user_id);
      const { data: users, error: usersError } = await supabase
        .from(TABLES.USERS)
        .select('id, full_name, employee_id, department')
        .in('id', userIds);

      if (usersError) return { success: false, error: usersError.message };

      const merged = enrollments.map((enrollment: any) => {
        const user = users?.find((u: any) => u.id === enrollment.user_id);
        return { ...enrollment, user };
      });

      return { success: true, data: merged };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async updateProgress(courseId: number, userId: number, progress: number): Promise<ServiceResponse> {
    try {
      const updates: any = {
        progress,
        status: progress >= 100 ? 'COMPLETED' : 'IN_PROGRESS',
      };
      if (progress >= 100) {
        updates.completed_at = new Date().toISOString();
      }

      const { data, error } = await supabase
        .from(TABLES.COURSE_ENROLLMENTS)
        .update(updates)
        .eq('course_id', courseId)
        .eq('user_id', userId)
        .select()
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // Helper: get all trainees for enrollment selection
  async getAllTrainees(): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .select('id, employee_id, full_name, department, designation')
        .eq('role', 'TRAINEE')
        .eq('status', 'ACTIVE')
        .order('full_name');

      if (error) return { success: false, error: error.message };
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}

export default new CourseService();
