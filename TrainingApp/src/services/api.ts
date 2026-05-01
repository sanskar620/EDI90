/**
 * API Service - Handles all backend communication
 */

// Use your computer's local IP for mobile device testing
// Change this to your actual backend URL in production
const API_BASE_URL = 'http://192.168.0.107:8000/api/v1';

interface ApiResponse<T> {
  data?: T;
  error?: string;
}

class ApiService {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<ApiResponse<T>> {
    try {
      const url = `${this.baseUrl}${endpoint}`;
      console.log(`📡 API Request: ${options.method || 'GET'} ${url}`);

      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        console.log(`❌ API Error:`, data);
        return { error: data.detail || data.message || 'Request failed' };
      }

      console.log(`✅ API Success:`, data);
      return { data };
    } catch (error: any) {
      console.log(`❌ Network Error:`, error.message);
      return { error: error.message || 'Network error' };
    }
  }

  // ═══════════════════════════════════════════
  // AUTH ENDPOINTS
  // ═══════════════════════════════════════════

  async verifyIdentity(employeeId: string, mobileNumber: string) {
    return this.request<{
      success: boolean;
      message: string;
      user_id: number | null;
      full_name: string;
      masked_mobile: string;
    }>('/auth/verify-identity', {
      method: 'POST',
      body: JSON.stringify({
        employee_id: employeeId,
        mobile_number: mobileNumber,
      }),
    });
  }

  async sendOtp(employeeId: string, mobileNumber: string) {
    return this.request<{
      success: boolean;
      message: string;
      expires_in_seconds: number;
    }>('/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({
        employee_id: employeeId,
        mobile_number: mobileNumber,
      }),
    });
  }

  async verifyOtp(employeeId: string, otp: string) {
    return this.request<{
      success: boolean;
      message: string;
      requires_face_verification: boolean;
      requires_device_binding: boolean;
    }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        employee_id: employeeId,
        otp: otp,
      }),
    });
  }

  async login(employeeId: string, deviceId: string, deviceModel: string) {
    return this.request<{
      access_token: string;
      refresh_token: string;
      token_type: string;
      role: string;
      user_id: number;
      full_name: string;
      employee_id: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        employee_id: employeeId,
        device_id: deviceId,
        device_model: deviceModel,
      }),
    });
  }

  async bindDevice(employeeId: string, deviceId: string, deviceModel: string) {
    return this.request<{
      access_token: string;
      refresh_token: string;
      token_type: string;
      role: string;
      user_id: number;
      full_name: string;
      employee_id: string;
    }>('/auth/bind-device', {
      method: 'POST',
      body: JSON.stringify({
        employee_id: employeeId,
        device_id: deviceId,
        device_model: deviceModel,
      }),
    });
  }

  async getProfile(accessToken: string) {
    return this.request<{
      id: number;
      employee_id: string;
      full_name: string;
      email: string;
      role: string;
      department: string;
      designation: string;
    }>('/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  }

  // DEV ONLY - Get OTP for testing
  async getDevOtp(employeeId: string) {
    return this.request<{ otp: string; source: string }>(`/auth/dev/otp/${employeeId}`, {
      method: 'GET',
    });
  }
}

export const api = new ApiService(API_BASE_URL);
export default api;
