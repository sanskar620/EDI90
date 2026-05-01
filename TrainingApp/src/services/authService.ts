/**
 * Authentication Service
 * 
 * Handles all authentication and user management operations.
 * Uses Supabase Auth and custom users table.
 */

import { supabase, TABLES, UserRole } from '../config/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { encode as btoa } from 'base-64';

// Twilio configuration
const TWILIO_ACCOUNT_SID = 'AC...'; // Placeholder for github
const TWILIO_AUTH_TOKEN = 'b9...';  // Placeholder for github
const TWILIO_PHONE_NUMBER = '+19802528198';

/**
 * Strip +91 prefix from Indian phone numbers for storage
 */
function stripCountryCode(phone: string): string {
  let cleaned = phone.replace(/\s+/g, '').replace(/-/g, '');
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.substring(2);
  }
  return cleaned;
}

/**
 * Add +91 prefix for Twilio SMS (Indian numbers)
 */
function formatForTwilio(phone: string): string {
  let cleaned = phone.replace(/\s+/g, '').replace(/-/g, '');
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (cleaned.startsWith('91') && cleaned.length === 12) {
    return '+' + cleaned;
  }
  if (cleaned.length === 10) {
    return '+91' + cleaned;
  }
  return '+91' + cleaned;
}

export interface User {
  id: number;
  employee_id: string;
  full_name: string;
  email?: string;
  mobile_number: string;
  department?: string;
  designation?: string;
  role: UserRole;
  status: string;
  device_id?: string;
  device_model?: string;
  face_embedding?: string;
  profile_photo_url?: string;  // Face image for AWS Rekognition
  created_at: string;
  updated_at?: string;
  last_login_at?: string;
}

export interface AuthResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class AuthService {
  private currentUser: User | null = null;

  /**
   * Verify employee identity with HR master data
   */
  async verifyIdentity(employeeId: string, mobileNumber: string): Promise<AuthResponse> {
    try {
      console.log('[AuthService] verifyIdentity called with:', employeeId, mobileNumber);
      
      // First check HR Master for basic identity verification
      const { data: hrData, error: hrError } = await supabase
        .from(TABLES.HR_MASTER)
        .select('*')
        .eq('employee_id', employeeId)
        .eq('mobile_number', mobileNumber)
        .single();

      console.log('[AuthService] HR Master query result:', { hrData, hrError });

      if (hrError || !hrData) {
        console.log('[AuthService] HR Master lookup failed:', hrError?.message);
        return {
          success: false,
          error: 'Employee not found or mobile number mismatch',
        };
      }

      // Try to get role from users table if user already exists
      const { data: userData } = await supabase
        .from(TABLES.USERS)
        .select('role')
        .eq('employee_id', employeeId)
        .single();

      console.log('[AuthService] User data:', userData);

      return {
        success: true,
        data: {
          employee_id: hrData.employee_id,
          full_name: hrData.full_name,
          role: userData?.role || 'TRAINEE', // Default to TRAINEE if not in users table yet
        },
      };
    } catch (error: any) {
      console.log('[AuthService] verifyIdentity error:', error);
      return {
        success: false,
        error: error.message || 'Identity verification failed',
      };
    }
  }

  /**
   * Send OTP to mobile number via Twilio SMS
   */
  async sendOTP(employeeId: string, mobileNumber: string): Promise<AuthResponse> {
    try {
      // Generate 6-digit OTP
      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      
      // Store OTP locally for verification
      await AsyncStorage.setItem(`otp_${employeeId}`, otp);
      await AsyncStorage.setItem(`otp_${employeeId}_timestamp`, Date.now().toString());

      console.log(`[AuthService] Sending OTP to ${formatForTwilio(mobileNumber)}`);

      // Send SMS via Twilio
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;
      
      const credentials = btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`);
      
      const body = new URLSearchParams({
        To: formatForTwilio(mobileNumber),
        From: TWILIO_PHONE_NUMBER,
        Body: `Your MediAgent Training verification code is: ${otp}. Valid for 5 minutes.`,
      });

      const response = await fetch(twilioUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      const result = await response.json();
      console.log('[AuthService] Twilio response:', JSON.stringify(result));

      if (!response.ok) {
        console.error('[AuthService] Twilio error:', result);
        return {
          success: false,
          error: result.message || 'Failed to send SMS',
        };
      }

      console.log(`[AuthService] OTP sent successfully to ${formatForTwilio(mobileNumber)}`);

      return {
        success: true,
        data: { message: 'OTP sent successfully' },
      };
    } catch (error: any) {
      console.error('[AuthService] sendOTP error:', error);
      return {
        success: false,
        error: error.message || 'Failed to send OTP',
      };
    }
  }

  /**
   * Verify OTP
   */
  async verifyOTP(employeeId: string, otp: string): Promise<AuthResponse> {
    try {
      const storedOTP = await AsyncStorage.getItem(`otp_${employeeId}`);
      const timestamp = await AsyncStorage.getItem(`otp_${employeeId}_timestamp`);

      if (!storedOTP || !timestamp) {
        return {
          success: false,
          error: 'OTP expired or not found',
        };
      }

      // Check if OTP is expired (5 minutes)
      const otpAge = Date.now() - parseInt(timestamp);
      if (otpAge > 5 * 60 * 1000) {
        await AsyncStorage.removeItem(`otp_${employeeId}`);
        await AsyncStorage.removeItem(`otp_${employeeId}_timestamp`);
        return {
          success: false,
          error: 'OTP expired',
        };
      }

      if (storedOTP !== otp) {
        return {
          success: false,
          error: 'Invalid OTP',
        };
      }

      // Clear OTP after successful verification
      await AsyncStorage.removeItem(`otp_${employeeId}`);
      await AsyncStorage.removeItem(`otp_${employeeId}_timestamp`);

      return {
        success: true,
        data: { message: 'OTP verified successfully' },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'OTP verification failed',
      };
    }
  }

  /**
   * Login or create user and bind device
   */
  async login(
    employeeId: string,
    deviceId: string,
    deviceModel?: string
  ): Promise<AuthResponse> {
    try {
      // Get HR master data
      const { data: hrData, error: hrError } = await supabase
        .from(TABLES.HR_MASTER)
        .select('*')
        .eq('employee_id', employeeId)
        .single();

      if (hrError || !hrData) {
        return {
          success: false,
          error: 'Employee not found',
        };
      }

      // Check if user exists
      let { data: user, error: userError } = await supabase
        .from(TABLES.USERS)
        .select('*')
        .eq('employee_id', employeeId)
        .single();

      if (userError && userError.code !== 'PGRST116') {
        // Error other than "not found"
        return {
          success: false,
          error: userError.message,
        };
      }

      if (!user) {
        // Clear device_id from any other user first (allows testing with same device)
        await supabase
          .from(TABLES.USERS)
          .update({ device_id: null })
          .eq('device_id', deviceId);

        // Create new user - default role to TRAINEE since hr_master doesn't have role
        const { data: newUser, error: createError } = await supabase
          .from(TABLES.USERS)
          .insert({
            employee_id: hrData.employee_id,
            mobile_number: stripCountryCode(hrData.mobile_number),
            email: hrData.email,
            full_name: hrData.full_name,
            department: hrData.department,
            designation: hrData.designation,
            role: 'TRAINEE', // Default role for new users
            status: 'ACTIVE',
            device_id: deviceId,
            device_model: deviceModel,
            created_at: new Date().toISOString(),
            last_login_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (createError) {
          return {
            success: false,
            error: createError.message,
          };
        }

        user = newUser;
      } else {
        // Clear device_id from any other user first (allows testing with same device)
        await supabase
          .from(TABLES.USERS)
          .update({ device_id: null })
          .eq('device_id', deviceId)
          .neq('id', user.id);

        // Update existing user
        const { data: updatedUser, error: updateError } = await supabase
          .from(TABLES.USERS)
          .update({
            device_id: deviceId,
            device_model: deviceModel,
            last_login_at: new Date().toISOString(),
            status: 'ACTIVE',
          })
          .eq('id', user.id)
          .select()
          .single();

        if (updateError) {
          return {
            success: false,
            error: updateError.message,
          };
        }

        user = updatedUser;
      }

      // Store user data locally
      this.currentUser = user;
      await AsyncStorage.setItem('current_user', JSON.stringify(user));

      return {
        success: true,
        data: user,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Login failed',
      };
    }
  }

  /**
   * Get current logged-in user
   */
  async getCurrentUser(): Promise<User | null> {
    if (this.currentUser) {
      return this.currentUser;
    }

    try {
      const userData = await AsyncStorage.getItem('current_user');
      if (userData) {
        this.currentUser = JSON.parse(userData);
        return this.currentUser;
      }
    } catch (error) {
      console.error('Error loading current user:', error);
    }

    return null;
  }

  /**
   * Update user profile
   */
  async updateProfile(userId: number, updates: Partial<User>): Promise<AuthResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .update({
          ...updates,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select()
        .single();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      // Update local cache
      if (this.currentUser && this.currentUser.id === userId) {
        this.currentUser = data;
        await AsyncStorage.setItem('current_user', JSON.stringify(data));
      }

      return {
        success: true,
        data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Profile update failed',
      };
    }
  }

  /**
   * Logout user
   */
  async logout(): Promise<void> {
    this.currentUser = null;
    await AsyncStorage.removeItem('current_user');
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: number): Promise<AuthResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .select('*')
        .eq('id', userId)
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
        error: error.message || 'Failed to fetch user',
      };
    }
  }

  /**
   * Get all users (Admin/Supervisor only)
   */
  async getAllUsers(filters?: {
    role?: UserRole;
    status?: string;
    search?: string;
  }): Promise<AuthResponse> {
    try {
      let query = supabase.from(TABLES.USERS).select('*');

      if (filters?.role) {
        query = query.eq('role', filters.role);
      }

      if (filters?.status) {
        query = query.eq('status', filters.status);
      }

      if (filters?.search) {
        query = query.or(`full_name.ilike.%${filters.search}%,employee_id.ilike.%${filters.search}%`);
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
        error: error.message || 'Failed to fetch users',
      };
    }
  }

  /**
   * Create new user (Admin only)
   */
  async createUser(userData: Partial<User>): Promise<AuthResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .insert({
          ...userData,
          status: 'ACTIVE',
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
        error: error.message || 'Failed to create user',
      };
    }
  }

  /**
   * Delete user (Admin only - soft delete)
   */
  async deleteUser(userId: number): Promise<AuthResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .update({
          status: 'INACTIVE',
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId)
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
        error: error.message || 'Failed to delete user',
      };
    }
  }

  /**
   * Create HR Master record (Supervisor only)
   */
  async createHrMasterRecord(hrData: {
    employee_id: string;
    full_name: string;
    mobile_number: string;
    email: string;
    department?: string;
    designation?: string;
  }): Promise<AuthResponse> {
    try {
      console.log('[AuthService] Creating HR record:', hrData);
      
      const { data, error } = await supabase
        .from(TABLES.HR_MASTER)
        .insert({
          employee_id: hrData.employee_id,
          full_name: hrData.full_name,
          mobile_number: hrData.mobile_number,
          email: hrData.email,
          department: hrData.department || 'Training',
          designation: hrData.designation || 'Trainer',
          is_active: true,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        console.error('[AuthService] Create HR record error:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      console.log('[AuthService] HR record created:', data);
      return {
        success: true,
        data,
      };
    } catch (error: any) {
      console.error('[AuthService] Create HR record exception:', error);
      return {
        success: false,
        error: error.message || 'Failed to create HR record',
      };
    }
  }

  /**
   * Create user with specific role (Supervisor only)
   */
  async createUserWithRole(userData: {
    employee_id: string;
    full_name: string;
    mobile_number: string;
    email: string;
    role: UserRole;
    department?: string;
    designation?: string;
    is_active?: boolean;
  }): Promise<AuthResponse> {
    try {
      console.log('[AuthService] Creating user with role:', userData);
      
      const { data, error } = await supabase
        .from(TABLES.USERS)
        .insert({
          employee_id: userData.employee_id,
          full_name: userData.full_name,
          mobile_number: userData.mobile_number,
          email: userData.email,
          role: userData.role,
          department: userData.department || 'Training',
          designation: userData.designation || 'Trainer',
          status: 'ACTIVE',
          language: 'en', // Required field
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        console.error('[AuthService] Create user error:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      console.log('[AuthService] User created:', data);
      return {
        success: true,
        data,
      };
    } catch (error: any) {
      console.error('[AuthService] Create user exception:', error);
      return {
        success: false,
        error: error.message || 'Failed to create user',
      };
    }
  }
}

export default new AuthService();
