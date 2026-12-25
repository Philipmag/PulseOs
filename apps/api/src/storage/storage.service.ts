import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Uploaded files. Kept in DATA_DIR on one server, or in any S3-compatible
 * bucket once S3 credentials are set. Run the worker on another machine and you
 * need the bucket, because both must see the same files.
 */
@Injectable()
export class StorageService {
  private readonly s3: S3Client | null;
  private readonly bucket: string;
  private readonly folder: string;

  constructor(config: ConfigService) {
    const accessKeyId = config.get<string>("AWS_ACCESS_KEY_ID");
    this.bucket = config.get<string>("S3_BUCKET") || "pulseos-assets";
    this.folder = resolve(config.get<string>("DATA_DIR") || "data");
    this.s3 = accessKeyId
      ? new S3Client({
          region: config.get<string>("S3_REGION") || "auto",
          endpoint: config.get<string>("S3_ENDPOINT") || undefined,
          forcePathStyle: true, // required for MinIO / R2
          credentials: { accessKeyId, secretAccessKey: config.get<string>("AWS_SECRET_ACCESS_KEY") ?? "" },
        })
      : null;
  }

  async put(key: string, body: Buffer, contentType?: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
      return;
    }
    const path = resolve(this.folder, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async get(key: string): Promise<Buffer> {
    if (!this.s3) return readFile(resolve(this.folder, key));
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error(`Empty object at ${key}`);
    return Buffer.from(bytes);
  }

  /** Deleting something already gone is not an error. */
  async delete(key: string): Promise<void> {
    if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    else await rm(resolve(this.folder, key), { force: true });
  }
}
