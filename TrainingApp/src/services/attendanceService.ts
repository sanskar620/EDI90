/**
 * Attendance Service
 * 
 * Handles attendance marking, history, and geofencing validation.
 */

import { supabase, TABLES } from '../config/supabase';
import * as Location from 'expo-location';

export interface Attendance {
  id: number;
  session_id: number;
  user_id: number;
  check_in_time: string;
  check_out_time?: string;
  geo_verified: boolean;
  biometric_verified: boolean;
  marked_by: number;
  force_marked: boolean;
  notes?: string;
  created_at: string;
}

export interface GeofenceLocation {
  latitude: number;
  longitude: number;
  radius: number; // in meters
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class AttendanceService {
  /**
   * Calculate distance between two coordinates (Haversine formula)
   */
  private calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const R = 6371e3; // Earth radius in meters
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
  }

  /**
   * Validate user location against geofence
   */
  async validateGeofence(
    userLocation: { latitude: number; longitude: number },
    geofence: GeofenceLocation
  ): Promise<{ valid: boolean; distance: number }> {
    const distance = this.calculateDistance(
      userLocation.latitude,
      userLocation.longitude,
      geofence.latitude,
      geofence.longitude
    );

    return {
      valid: distance <= geofence.radius,
      distance,
    };
  }

  /**
   * Get current device location
   */
  async getCurrentLocation(): Promise<ServiceResponse> {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      
      if (status !== 'granted') {
        return {
          success: false,
          error: 'Location permission denied',
        };
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      return {
        success: true,
        data: {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
          accuracy: location.coords.accuracy,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to get location',
      };
    }
  }

  /**
   * Mark attendance for a user
   */
  async markAttendance(
    sessionId: number,
    userId: number,
    markedBy: number,
    options?: {
      geofence?: GeofenceLocation;
      forceMarked?: boolean;
      notes?: string;
    }
  ): Promise<ServiceResponse> {
    try {
      let geoVerified = false;

      // Check if already marked
      const { data: existing } = await supabase
        .from(TABLES.ATTENDANCE)
        .select('*')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .single();

      if (existing) {
        return {
          success: false,
          error: 'Attendance already marked',
        };
      }

      // Validate geofence if provided
      if (options?.geofence && !options?.forceMarked) {
        const locationResult = await this.getCurrentLocation();
        
        if (!locationResult.success) {
          return {
            success: false,
            error: 'Cannot verify location',
          };
        }

        const validation = await this.validateGeofence(
          locationResult.data,
          options.geofence
        );

        if (!validation.valid) {
          return {
            success: false,
            error: `You are ${Math.round(validation.distance)} meters away from the venue. Attendance can only be marked within ${options.geofence.radius} meters.`,
          };
        }

        geoVerified = true;
      }

      // Insert attendance record
      const { data, error } = await supabase
        .from(TABLES.ATTENDANCE)
        .insert({
          session_id: sessionId,
          user_id: userId,
          status: 'PRESENT',
          method: options?.forceMarked ? 'MANUAL' : 'TRAINER',
          check_in_time: new Date().toISOString(),
          geo_verified: geoVerified,
          biometric_verified: false,
          qr_verified: false,
          is_present: true,
          marked_by: markedBy,
          force_marked: options?.forceMarked || false,
          notes: options?.notes,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      // Update enrollment status to ATTENDED
      await supabase
        .from(TABLES.SESSION_ENROLLMENTS)
        .update({ status: 'ATTENDED' })
        .eq('session_id', sessionId)
        .eq('user_id', userId);

      return {
        success: true,
        data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to mark attendance',
      };
    }
  }

  /**
   * Mark checkout time
   */
  async markCheckout(attendanceId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ATTENDANCE)
        .update({
          check_out_time: new Date().toISOString(),
        })
        .eq('id', attendanceId)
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
        error: error.message || 'Failed to mark checkout',
      };
    }
  }

  /**
   * Get attendance for a session
   */
  async getSessionAttendance(sessionId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ATTENDANCE)
        .select(`
          *,
          user:users!attendance_user_id_fkey(
            id,
            employee_id,
            full_name,
            department,
            designation
          )
        `)
        .eq('session_id', sessionId)
        .order('check_in_time', { ascending: true });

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
        error: error.message || 'Failed to fetch attendance',
      };
    }
  }

  /**
   * Get attendance history for a user
   */
  async getUserAttendanceHistory(userId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ATTENDANCE)
        .select(`
          *,
          session:training_sessions!attendance_session_id_fkey(
            id,
            title,
            topic,
            scheduled_date,
            venue_name
          )
        `)
        .eq('user_id', userId)
        .order('check_in_time', { ascending: false });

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
        error: error.message || 'Failed to fetch attendance history',
      };
    }
  }

  /**
   * Update attendance record
   */
  async updateAttendance(
    attendanceId: number,
    updates: Partial<Attendance>
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.ATTENDANCE)
        .update(updates)
        .eq('id', attendanceId)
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
        error: error.message || 'Failed to update attendance',
      };
    }
  }

  /**
   * Delete attendance record
   */
  async deleteAttendance(attendanceId: number): Promise<ServiceResponse> {
    try {
      const { error } = await supabase
        .from(TABLES.ATTENDANCE)
        .delete()
        .eq('id', attendanceId);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: { message: 'Attendance deleted successfully' },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to delete attendance',
      };
    }
  }
}

export default new AttendanceService();
