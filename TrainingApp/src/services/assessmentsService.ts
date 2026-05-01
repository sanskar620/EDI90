/**
 * Assessments Service
 * 
 * Handles quiz/assessment creation, attempts, and scoring.
 * Supports pre-tests, post-tests, and retakes.
 */

import { supabase, TABLES, AssessmentType } from '../config/supabase';

export interface Question {
  id: number;
  topic: string;
  module_code?: string;
  question_text: string;
  question_type: string;
  options?: string[];
  correct_answer: string;
  difficulty: number;
  points: number;
  is_active: boolean;
  created_at: string;
}

export interface AssessmentSession {
  id: number;
  session_id: number;
  user_id: number;
  assessment_type: AssessmentType;
  question_ids?: number[];
  total_questions: number;
  time_limit_seconds: number;
  started_at?: string;
  submitted_at?: string;
  is_submitted: boolean;
  is_auto_submitted: boolean;
  integrity_flags: number;
  app_switch_count: number;
  created_at: string;
}

export interface AssessmentAttempt {
  id: number;
  assessment_session_id: number;
  user_id: number;
  question_id: number;
  selected_answer?: string;
  is_correct?: boolean;
  time_spent_seconds?: number;
  answered_at?: string;
}

export interface AssessmentResult {
  id: number;
  assessment_session_id: number;
  session_id: number;
  user_id: number;
  assessment_type: AssessmentType;
  total_questions: number;
  correct_answers: number;
  score_percentage: number;
  passed: boolean;
  attempt_number: number;
  created_at: string;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class AssessmentsService {
  /**
   * Create a question (Trainer only)
   */
  async createQuestion(questionData: Partial<Question>): Promise<ServiceResponse> {
    try {
      console.log('[AssessmentsService] Creating question with data:', JSON.stringify(questionData, null, 2));
      
      // Map UI field names to database column names
      // UI sends: { marks, difficulty: 'MEDIUM'|'EASY'|'HARD' }
      // DB expects: { points: Float, difficulty: Integer(1-5), question_type: Enum }
      const difficultyMap: Record<string, number> = {
        'EASY': 1,
        'MEDIUM': 3,
        'HARD': 5,
      };
      
      const { marks, difficulty, ...restData } = questionData as any;
      
      const insertData = {
        ...restData,
        question_type: (questionData as any).question_type || 'MCQ',
        difficulty: typeof difficulty === 'string' ? (difficultyMap[difficulty] || 3) : (difficulty || 3),
        points: marks ?? (questionData as any).points ?? 1.0,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      
      console.log('[AssessmentsService] Insert data:', JSON.stringify(insertData, null, 2));
      
      const { data, error } = await supabase
        .from(TABLES.QUESTION_BANK)
        .insert(insertData)
        .select()
        .single();

      if (error) {
        console.error('[AssessmentsService] Create question error:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      console.log('[AssessmentsService] Question created successfully:', data);
      return {
        success: true,
        data,
      };
    } catch (error: any) {
      console.error('[AssessmentsService] Create question exception:', error);
      return {
        success: false,
        error: error.message || 'Failed to create question',
      };
    }
  }

  /**
   * Get questions by topic/module
   */
  async getQuestions(filters?: {
    topic?: string;
    module_code?: string;
    difficulty?: number;
    is_active?: boolean;
  }): Promise<ServiceResponse> {
    try {
      let query = supabase.from(TABLES.QUESTION_BANK).select('*');

      if (filters?.topic) {
        query = query.eq('topic', filters.topic);
      }

      if (filters?.module_code) {
        query = query.eq('module_code', filters.module_code);
      }

      if (filters?.difficulty) {
        query = query.eq('difficulty', filters.difficulty);
      }

      if (filters?.is_active !== undefined) {
        query = query.eq('is_active', filters.is_active);
      } else {
        query = query.eq('is_active', true);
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
        error: error.message || 'Failed to fetch questions',
      };
    }
  }

  /**
   * Start an assessment for a user
   */
  async startAssessment(
    sessionId: number,
    userId: number,
    assessmentType: AssessmentType,
    options?: {
      topic?: string;
      questionCount?: number;
      timeLimitSeconds?: number;
    }
  ): Promise<ServiceResponse> {
    try {
      // Check if already has active assessment
      const { data: existing } = await supabase
        .from(TABLES.ASSESSMENT_SESSIONS)
        .select('*')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .eq('assessment_type', assessmentType)
        .eq('is_submitted', false)
        .single();

      if (existing) {
        return {
          success: false,
          error: 'Assessment already in progress',
        };
      }

      // Get questions
      const questionsResult = await this.getQuestions({
        topic: options?.topic,
        is_active: true,
      });

      if (!questionsResult.success || !questionsResult.data) {
        return {
          success: false,
          error: 'No questions available for assessment',
        };
      }

      // Randomly select questions
      const allQuestions = questionsResult.data;
      const questionCount = options?.questionCount || Math.min(10, allQuestions.length);
      const selectedQuestions = this.shuffleArray(allQuestions).slice(0, questionCount);
      const questionIds = selectedQuestions.map((q: Question) => q.id);

      // Create assessment session
      const { data, error } = await supabase
        .from(TABLES.ASSESSMENT_SESSIONS)
        .insert({
          session_id: sessionId,
          user_id: userId,
          assessment_type: assessmentType,
          question_ids: questionIds,
          total_questions: questionCount,
          time_limit_seconds: options?.timeLimitSeconds || 1800,
          started_at: new Date().toISOString(),
          is_submitted: false,
          is_auto_submitted: false,
          integrity_flags: 0,
          app_switch_count: 0,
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
        data: {
          assessment: data,
          questions: selectedQuestions,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to start assessment',
      };
    }
  }

  /**
   * Submit an answer
   */
  async submitAnswer(
    assessmentSessionId: number,
    userId: number,
    questionId: number,
    selectedAnswer: string
  ): Promise<ServiceResponse> {
    try {
      // Get the question to check correctness
      const { data: question } = await supabase
        .from(TABLES.QUESTION_BANK)
        .select('*')
        .eq('id', questionId)
        .single();

      const isCorrect = question?.correct_answer === selectedAnswer;

      // Check if answer already exists
      const { data: existing } = await supabase
        .from(TABLES.ASSESSMENT_ATTEMPTS)
        .select('*')
        .eq('assessment_session_id', assessmentSessionId)
        .eq('question_id', questionId)
        .single();

      let data;
      let error;

      if (existing) {
        // Update existing answer
        const result = await supabase
          .from(TABLES.ASSESSMENT_ATTEMPTS)
          .update({
            selected_answer: selectedAnswer,
            is_correct: isCorrect,
            answered_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
          .select()
          .single();

        data = result.data;
        error = result.error;
      } else {
        // Create new answer
        const result = await supabase
          .from(TABLES.ASSESSMENT_ATTEMPTS)
          .insert({
            assessment_session_id: assessmentSessionId,
            user_id: userId,
            question_id: questionId,
            selected_answer: selectedAnswer,
            is_correct: isCorrect,
            answered_at: new Date().toISOString(),
          })
          .select()
          .single();

        data = result.data;
        error = result.error;
      }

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
        error: error.message || 'Failed to submit answer',
      };
    }
  }

  /**
   * Submit assessment and calculate results
   */
  async submitAssessment(
    assessmentSessionId: number,
    userId: number
  ): Promise<ServiceResponse> {
    try {
      // Get assessment session
      const { data: session, error: sessionError } = await supabase
        .from(TABLES.ASSESSMENT_SESSIONS)
        .select('*')
        .eq('id', assessmentSessionId)
        .single();

      if (sessionError || !session) {
        return {
          success: false,
          error: 'Assessment session not found',
        };
      }

      // Get all attempts
      const { data: attempts } = await supabase
        .from(TABLES.ASSESSMENT_ATTEMPTS)
        .select('*')
        .eq('assessment_session_id', assessmentSessionId);

      const totalQuestions = session.total_questions;
      const correctAnswers = attempts?.filter((a) => a.is_correct).length || 0;
      const scorePercentage = (correctAnswers / totalQuestions) * 100;

      // Get session to check passing threshold
      const { data: trainingSession } = await supabase
        .from(TABLES.TRAINING_SESSIONS)
        .select('passing_threshold')
        .eq('id', session.session_id)
        .single();

      const passingThreshold = trainingSession?.passing_threshold || 70;
      const passed = scorePercentage >= passingThreshold;

      // Update assessment session
      await supabase
        .from(TABLES.ASSESSMENT_SESSIONS)
        .update({
          submitted_at: new Date().toISOString(),
          is_submitted: true,
        })
        .eq('id', assessmentSessionId);

      // Create result record
      const { data: result, error: resultError } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .insert({
          assessment_session_id: assessmentSessionId,
          session_id: session.session_id,
          user_id: userId,
          assessment_type: session.assessment_type,
          total_questions: totalQuestions,
          correct_answers: correctAnswers,
          score_percentage: scorePercentage,
          passed,
          attempt_number: 1,
          integrity_flags: session.integrity_flags,
          proctoring_alerts: session.app_switch_count,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (resultError) {
        return {
          success: false,
          error: resultError.message,
        };
      }

      return {
        success: true,
        data: result,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to submit assessment',
      };
    }
  }

  /**
   * Get assessment results
   */
  async getAssessmentResults(assessmentSessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .select('*')
        .eq('assessment_session_id', assessmentSessionId)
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
        error: error.message || 'Failed to fetch results',
      };
    }
  }

  /**
   * Get user's assessment history
   */
  async getUserAssessmentHistory(userId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ASSESSMENT_RESULTS)
        .select(`
          *,
          session:training_sessions(
            id,
            title,
            topic
          )
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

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
        error: error.message || 'Failed to fetch assessment history',
      };
    }
  }

  /**
   * Helper: Shuffle array (Fisher-Yates)
   */
  private shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  /**
   * Update question (Trainer only)
   */
  async updateQuestion(
    questionId: number,
    updates: Partial<Question>
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.QUESTION_BANK)
        .update(updates)
        .eq('id', questionId)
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
        error: error.message || 'Failed to update question',
      };
    }
  }

  /**
   * Delete question (soft delete)
   */
  async deleteQuestion(questionId: number): Promise<ServiceResponse> {
    return this.updateQuestion(questionId, { is_active: false });
  }
}

export default new AssessmentsService();
