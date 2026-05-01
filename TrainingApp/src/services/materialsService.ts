/**
 * Materials Service
 * 
 * Handles training materials upload, download, and management.
 * Uses Supabase Storage for file storage.
 */

import { supabase, TABLES, MaterialType } from '../config/supabase';
import * as FileSystem from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';

export interface Material {
  id: number;
  title: string;
  description?: string;
  material_type: MaterialType;
  topic: string;
  s3_key: string;
  s3_key_compressed?: string;
  file_size_bytes?: number;
  duration_seconds?: number;
  version: number;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ServiceResponse {
  success: boolean;
  data?: any;
  error?: string;
}

class MaterialsService {
  private readonly STORAGE_BUCKET = 'training-materials';

  /**
   * Upload material to Supabase Storage
   * Note: Trainer/Supervisor only
   */
  async uploadMaterial(
    file: any,
    metadata: {
      title: string;
      description?: string;
      topic: string;
      material_type?: MaterialType;
    }
  ): Promise<ServiceResponse> {
    try {
      // Read file as base64
      const fileUri = file.uri;
      const fileName = file.name || `material_${Date.now()}`;
      const filePath = `materials/${Date.now()}_${fileName}`;

      // Determine material type from file extension
      let materialType = metadata.material_type;
      if (!materialType) {
        const ext = fileName.split('.').pop()?.toLowerCase();
        if (['pdf'].includes(ext || '')) materialType = MaterialType.PDF;
        else if (['ppt', 'pptx'].includes(ext || '')) materialType = MaterialType.PPT;
        else if (['mp4', 'avi', 'mov'].includes(ext || '')) materialType = MaterialType.VIDEO;
        else if (['jpg', 'jpeg', 'png'].includes(ext || '')) materialType = MaterialType.IMAGE;
        else materialType = MaterialType.DOCUMENT;
      }

      // Upload to Supabase Storage
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(this.STORAGE_BUCKET)
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) {
        return {
          success: false,
          error: uploadError.message,
        };
      }

      // Create metadata record in database
      const { data: materialData, error: dbError } = await supabase
        .from(TABLES.MATERIALS)
        .insert({
          title: metadata.title,
          description: metadata.description,
          material_type: materialType,
          topic: metadata.topic,
          s3_key: uploadData.path,
          file_size_bytes: file.size,
          version: 1,
          is_active: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (dbError) {
        // Rollback: delete uploaded file
        await supabase.storage.from(this.STORAGE_BUCKET).remove([filePath]);
        return {
          success: false,
          error: dbError.message,
        };
      }

      return {
        success: true,
        data: materialData,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to upload material',
      };
    }
  }

  /**
   * Get all materials with filters
   */
  async getMaterials(filters?: {
    topic?: string;
    material_type?: MaterialType;
    is_active?: boolean;
  }): Promise<ServiceResponse> {
    try {
      let query = supabase.from(TABLES.MATERIALS).select('*');

      if (filters?.topic) {
        query = query.ilike('topic', `%${filters.topic}%`);
      }

      if (filters?.material_type) {
        query = query.eq('material_type', filters.material_type);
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
        error: error.message || 'Failed to fetch materials',
      };
    }
  }

  /**
   * Get material by ID
   */
  async getMaterialById(materialId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.MATERIALS)
        .select('*')
        .eq('id', materialId)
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
        error: error.message || 'Failed to fetch material',
      };
    }
  }

  /**
   * Get download URL for a material
   */
  async getDownloadUrl(s3Key: string, expiresIn = 3600): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase.storage
        .from(this.STORAGE_BUCKET)
        .createSignedUrl(s3Key, expiresIn);

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
        data: { url: data.signedUrl, expiresIn },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to get download URL',
      };
    }
  }

  /**
   * Update material metadata (Trainer/Supervisor only)
   */
  async updateMaterial(
    materialId: number,
    updates: Partial<Material>
  ): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.MATERIALS)
        .update({
          ...updates,
          updated_at: new Date().toISOString(),
        })
        .eq('id', materialId)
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
        error: error.message || 'Failed to update material',
      };
    }
  }

  /**
   * Delete material (soft delete - Trainer/Supervisor only)
   */
  async deleteMaterial(materialId: number): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.MATERIALS)
        .update({
          is_active: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', materialId)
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
        error: error.message || 'Failed to delete material',
      };
    }
  }

  /**
   * Download material to device
   */
  async downloadMaterial(materialId: number): Promise<ServiceResponse> {
    try {
      // Get material metadata
      const materialResult = await this.getMaterialById(materialId);
      if (!materialResult.success) {
        return materialResult;
      }

      const material = materialResult.data;

      // Get signed download URL
      const urlResult = await this.getDownloadUrl(material.s3_key);
      if (!urlResult.success) {
        return urlResult;
      }

      // Download file to device
      const fileName = material.s3_key.split('/').pop() || 'downloaded_file';
      const downloadPath = `${FileSystem.documentDirectory}${fileName}`;

      const downloadResult = await FileSystem.downloadAsync(
        urlResult.data.url,
        downloadPath
      );

      return {
        success: true,
        data: {
          uri: downloadResult.uri,
          fileName,
          material,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to download material',
      };
    }
  }

  /**
   * Pick file from device (helper method)
   */
  async pickFile(): Promise<ServiceResponse> {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (result.canceled) {
        return {
          success: false,
          error: 'File selection cancelled',
        };
      }

      return {
        success: true,
        data: result.assets[0],
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Failed to pick file',
      };
    }
  }

  /**
   * Get materials by topic
   */
  async getMaterialsByTopic(topic: string): Promise<ServiceResponse> {
    return this.getMaterials({ topic, is_active: true });
  }

  /**
   * Search materials
   */
  async searchMaterials(searchTerm: string): Promise<ServiceResponse> {
    try {
      const { data, error } = await supabase
        .from(TABLES.MATERIALS)
        .select('*')
        .eq('is_active', true)
        .or(`title.ilike.%${searchTerm}%,description.ilike.%${searchTerm}%,topic.ilike.%${searchTerm}%`)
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
        error: error.message || 'Failed to search materials',
      };
    }
  }
}

export default new MaterialsService();
