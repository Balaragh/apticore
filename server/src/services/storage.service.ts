import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { env, isProd, isTest } from '../config/env';

export interface StorageFile {
  buffer: Buffer;
  mimeType?: string;
  contentLength?: number;
}

export interface StorageUploadResult {
  storageKey: string;
  size: number;
  bucket?: string;
  provider: 'local' | 's3' | 'test-mock';
}

export interface IResumeStorageProvider {
  readonly name: 'local' | 's3' | 'test-mock';
  upload(storageKey: string, buffer: Buffer, mimeType: string): Promise<StorageUploadResult>;
  download(storageKey: string): Promise<StorageFile>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

// ─── 1. Local Filesystem Storage Provider ─────────────────────────────────────
export class LocalStorageProvider implements IResumeStorageProvider {
  readonly name = 'local' as const;
  private baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(process.cwd(), baseDir || env.UPLOAD_DIR);
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  private resolvePath(storageKey: string): string {
    // Prevent path traversal
    const normalizedKey = storageKey.replace(/^[/\\]+/, '');
    const resolvedPath = path.resolve(this.baseDir, normalizedKey);
    const basePrefix = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;

    if (resolvedPath !== this.baseDir && !resolvedPath.startsWith(basePrefix)) {
      throw new Error('SECURITY_ERROR: Path traversal detected in storage key');
    }

    return resolvedPath;
  }

  async upload(storageKey: string, buffer: Buffer, _mimeType: string): Promise<StorageUploadResult> {
    const targetPath = this.resolvePath(storageKey);
    const dir = path.dirname(targetPath);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(targetPath, buffer);

    return {
      storageKey,
      size: buffer.length,
      provider: 'local',
    };
  }

  async download(storageKey: string): Promise<StorageFile> {
    const targetPath = this.resolvePath(storageKey);

    if (!fs.existsSync(targetPath)) {
      // Legacy fallback check: if key was filename only without 'resumes/...' prefix
      const legacyPath = path.resolve(this.baseDir, path.basename(storageKey));
      if (fs.existsSync(legacyPath)) {
        const buffer = fs.readFileSync(legacyPath);
        return { buffer, contentLength: buffer.length };
      }
      throw new Error('FILE_NOT_FOUND: Resume document not found in local storage');
    }

    const buffer = fs.readFileSync(targetPath);
    return {
      buffer,
      contentLength: buffer.length,
    };
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolvePath(storageKey);
    if (fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch (err: any) {
        if (err.code !== 'ENOENT') {
          throw new Error(`STORAGE_DELETE_ERROR: Failed to delete local file: ${err.message}`);
        }
      }
    } else {
      // Legacy fallback
      const legacyPath = path.resolve(this.baseDir, path.basename(storageKey));
      if (fs.existsSync(legacyPath)) {
        try {
          fs.unlinkSync(legacyPath);
        } catch (err: any) {
          if (err.code !== 'ENOENT') {
            throw new Error(`STORAGE_DELETE_ERROR: Failed to delete local file: ${err.message}`);
          }
        }
      }
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      const targetPath = this.resolvePath(storageKey);
      if (fs.existsSync(targetPath)) return true;
      const legacyPath = path.resolve(this.baseDir, path.basename(storageKey));
      return fs.existsSync(legacyPath);
    } catch {
      return false;
    }
  }
}

// ─── 2. Amazon S3 / S3-Compatible Storage Provider ────────────────────────────
export class S3StorageProvider implements IResumeStorageProvider {
  readonly name = 's3' as const;
  private client: S3Client;
  private bucket: string;

  constructor(options?: { bucket?: string; client?: S3Client }) {
    this.bucket = options?.bucket ?? (env.S3_BUCKET_NAME || '');

    if (options?.client) {
      this.client = options.client;
      return;
    }

    const clientConfig: any = {
      region: env.AWS_REGION || 'us-east-1',
    };

    if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
      clientConfig.credentials = {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      };
    }

    if (env.S3_ENDPOINT && env.S3_ENDPOINT.trim()) {
      clientConfig.endpoint = env.S3_ENDPOINT.trim();
    }

    if (env.S3_FORCE_PATH_STYLE) {
      clientConfig.forcePathStyle = true;
    }

    this.client = new S3Client(clientConfig);
  }

  async upload(storageKey: string, buffer: Buffer, mimeType: string): Promise<StorageUploadResult> {
    if (!this.bucket) {
      throw new Error('S3_CONFIG_ERROR: S3_BUCKET_NAME is not configured');
    }

    const params: any = {
      Bucket: this.bucket,
      Key: storageKey,
      Body: buffer,
      ContentType: mimeType || 'application/octet-stream',
    };

    // Apply Server-Side Encryption (AES256) when on standard AWS S3
    if (!env.S3_ENDPOINT) {
      params.ServerSideEncryption = 'AES256';
    }

    try {
      await this.client.send(new PutObjectCommand(params));
    } catch (error: any) {
      console.error('S3StorageProvider upload command failed:', error.message);
      throw new Error(`STORAGE_UPLOAD_ERROR: S3 upload failed: ${error.message}`);
    }

    return {
      storageKey,
      size: buffer.length,
      bucket: this.bucket,
      provider: 's3',
    };
  }

  async download(storageKey: string): Promise<StorageFile> {
    if (!this.bucket) {
      throw new Error('S3_CONFIG_ERROR: S3_BUCKET_NAME is not configured');
    }

    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      });

      const response = await this.client.send(command);

      if (!response.Body) {
        throw new Error('FILE_EMPTY: S3 response body is empty');
      }

      // Transform SdkStream to Buffer
      let buffer: Buffer;
      if (typeof (response.Body as any).transformToByteArray === 'function') {
        const byteArray = await (response.Body as any).transformToByteArray();
        buffer = Buffer.from(byteArray);
      } else if (Buffer.isBuffer(response.Body)) {
        buffer = response.Body;
      } else {
        const chunks: Uint8Array[] = [];
        for await (const chunk of response.Body as any) {
          chunks.push(chunk);
        }
        buffer = Buffer.concat(chunks);
      }

      return {
        buffer,
        mimeType: response.ContentType,
        contentLength: response.ContentLength || buffer.length,
      };
    } catch (error: any) {
      if (
        error.name === 'NoSuchKey' ||
        error.$metadata?.httpStatusCode === 404 ||
        error.message?.includes('NoSuchKey')
      ) {
        throw new Error('FILE_NOT_FOUND: Resume document not found in S3 bucket');
      }
      if (error.message?.startsWith('FILE_NOT_FOUND') || error.message?.startsWith('FILE_EMPTY')) {
        throw error;
      }
      console.error('S3StorageProvider download command failed:', error.message);
      throw new Error(`STORAGE_DOWNLOAD_ERROR: S3 download failed: ${error.message}`);
    }
  }

  async delete(storageKey: string): Promise<void> {
    if (!this.bucket) {
      throw new Error('S3_CONFIG_ERROR: S3_BUCKET_NAME is not configured');
    }

    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      });

      await this.client.send(command);
    } catch (error: any) {
      // In AWS S3, deleting a non-existent object returns 204 or NoSuchKey. If NoSuchKey or 404, consider already deleted.
      if (
        error.name === 'NoSuchKey' ||
        error.$metadata?.httpStatusCode === 404 ||
        error.message?.includes('NoSuchKey')
      ) {
        return;
      }
      console.error('S3StorageProvider delete command failed:', error.message);
      throw new Error(`STORAGE_DELETE_ERROR: S3 delete failed: ${error.message}`);
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    if (!this.bucket) return false;

    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      });
      await this.client.send(command);
      return true;
    } catch (error: any) {
      if (
        error.name === 'NotFound' ||
        error.name === 'NoSuchKey' ||
        error.$metadata?.httpStatusCode === 404
      ) {
        return false;
      }
      return false;
    }
  }
}

// ─── 3. In-Memory Mock Storage Provider (Automated Testing) ─────────────────
export class TestMockStorageProvider implements IResumeStorageProvider {
  readonly name = 'test-mock' as const;
  public storage = new Map<string, { buffer: Buffer; mimeType: string; size: number }>();
  public shouldFailUpload = false;
  public shouldFailDownload = false;
  public shouldFailDelete = false;

  async upload(storageKey: string, buffer: Buffer, mimeType: string): Promise<StorageUploadResult> {
    if (this.shouldFailUpload) {
      throw new Error('STORAGE_OUTAGE: Mock storage upload outage simulated');
    }
    this.storage.set(storageKey, {
      buffer,
      mimeType,
      size: buffer.length,
    });

    return {
      storageKey,
      size: buffer.length,
      bucket: 'test-mock-bucket',
      provider: 'test-mock',
    };
  }

  async download(storageKey: string): Promise<StorageFile> {
    if (this.shouldFailDownload) {
      throw new Error('STORAGE_OUTAGE: Mock storage download outage simulated');
    }
    const item = this.storage.get(storageKey);
    if (!item) {
      throw new Error('FILE_NOT_FOUND: Resume document not found in test mock storage');
    }
    return {
      buffer: item.buffer,
      mimeType: item.mimeType,
      contentLength: item.size,
    };
  }

  async delete(storageKey: string): Promise<void> {
    if (this.shouldFailDelete) {
      throw new Error('STORAGE_OUTAGE: Mock storage delete outage simulated');
    }
    this.storage.delete(storageKey);
  }

  async exists(storageKey: string): Promise<boolean> {
    return this.storage.has(storageKey);
  }

  clear(): void {
    this.storage.clear();
    this.shouldFailUpload = false;
    this.shouldFailDownload = false;
    this.shouldFailDelete = false;
  }
}

// ─── 4. Singleton Service Facade ─────────────────────────────────────────────
export class ResumeStorageService {
  private static testProvider: IResumeStorageProvider | null = null;
  private static activeProvider: IResumeStorageProvider | null = null;

  /**
   * Generates a logically scoped, collision-resistant storage key.
   * e.g. resumes/64b5f8c0.../e5f3...-1718000000000.pdf
   */
  static generateStorageKey(userId: string, originalFilename: string): string {
    const allowedExts = new Set(['.pdf', '.docx']);
    const rawExt = path.extname(originalFilename || '').toLowerCase();
    const ext = allowedExts.has(rawExt) ? rawExt : '.pdf';
    const uniqueId = crypto.randomUUID();
    const timestamp = Date.now();
    return `resumes/${userId}/${uniqueId}-${timestamp}${ext}`;
  }

  /**
   * Returns the configured storage provider.
   */
  static getProvider(): IResumeStorageProvider {
    if (this.testProvider) {
      return this.testProvider;
    }

    if (!this.activeProvider) {
      if (env.RESUME_STORAGE_PROVIDER === 's3') {
        this.activeProvider = new S3StorageProvider();
      } else {
        this.activeProvider = new LocalStorageProvider();
      }
    }

    return this.activeProvider;
  }

  /**
   * Injects or clears a mock provider during testing.
   */
  static setProviderForTesting(provider: IResumeStorageProvider | null): void {
    this.testProvider = provider;
  }

  /**
   * Resets both test and active providers for clean testing states.
   */
  static resetProviderForTesting(): void {
    this.testProvider = null;
    this.activeProvider = null;
  }

  /**
   * Uploads resume buffer to active persistent storage.
   */
  static async upload(
    storageKey: string,
    buffer: Buffer,
    mimeType: string
  ): Promise<StorageUploadResult> {
    return this.getProvider().upload(storageKey, buffer, mimeType);
  }

  /**
   * Downloads resume file from active persistent storage.
   */
  static async download(storageKey: string): Promise<StorageFile> {
    return this.getProvider().download(storageKey);
  }

  /**
   * Deletes resume file from active persistent storage.
   */
  static async delete(storageKey: string): Promise<void> {
    return this.getProvider().delete(storageKey);
  }

  /**
   * Checks if resume file exists in active persistent storage.
   */
  static async exists(storageKey: string): Promise<boolean> {
    return this.getProvider().exists(storageKey);
  }

  /**
   * Returns name of current active provider ('local' | 's3' | 'test-mock').
   */
  static getProviderName(): 'local' | 's3' | 'test-mock' {
    return this.getProvider().name;
  }
}
