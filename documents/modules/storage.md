# Storage Module

Module quản lý lưu trữ file trên cloud storage (AWS S3 hoặc S3-compatible services).

## Tổng quan

Storage Module cung cấp một abstraction layer để upload và delete files trên cloud storage. Module được thiết kế theo pattern Strategy, cho phép dễ dàng thay đổi storage provider trong tương lai (S3, MinIO, DigitalOcean Spaces, etc.).

## Kiến trúc

```
src/storage/
├── providers/
│   ├── s3.service.ts             # S3 implementation
│   └── cloudinary.service.ts     # Cloudinary implementation
├── storage.interface.ts          # Shared provider interface
├── storage.service.ts            # Facade selecting provider via STORAGE_PROVIDER
└── storage.module.ts             # Module definition (exports StorageService)
```

## Provider Selection (`STORAGE_PROVIDER` & `STORAGE_FOLDER`)

`StorageService` chọn provider khi khởi tạo dựa trên biến môi trường `STORAGE_PROVIDER` (`s3` hoặc `cloudinary`, mặc định là `s3`). Chỉ provider đang được chọn mới được khởi tạo.

- `STORAGE_FOLDER` (tùy chọn): tiền tố thư mục gốc dùng chung cho mọi provider (ví dụ `general`, `gia-pha`). `StorageService` tự chuẩn hóa bỏ dấu `/` đầu/cuối, chặn `..` và ghép vào key khi `upload()` (ví dụ `avatars/user-123.webp` → `general/avatars/user-123.webp`).
- `upload()` trả về full key (đã gồm `STORAGE_FOLDER` nếu có) để lưu DB, nên khi đổi `STORAGE_FOLDER` sau này, ảnh cũ vẫn dựng đúng URL và `delete(oldKey)` vẫn xóa đúng file.

### Cloudinary Environment Variables

```env
STORAGE_PROVIDER="cloudinary"
CLOUDINARY_API_KEY="your-api-key"
CLOUDINARY_API_SECRET="your-api-secret"
CLOUDINARY_CLOUD_NAME="your-cloud-name"
```

- Khi dùng Cloudinary, `upload()` trả về `public_id` kèm phần mở rộng (ví dụ `general/avatars/user-123.webp` nếu `STORAGE_FOLDER="general"`, hoặc `avatars/user-123.webp` nếu để trống).
- `buildAvatarUrl()` tự động dựng URL `https://res.cloudinary.com/<cloud_name>/image/upload/<key>` khi `STORAGE_PROVIDER="cloudinary"`.
- `healthCheck()` gọi `cloudinary.api.ping()` (cache 15s, timeout 3s).

## Storage Service (`S3Service`)

`S3Service` là provider trực tiếp thực hiện các thao tác lưu trữ trên AWS S3 hoặc S3-compatible services.

### Methods

#### `initialize(): Promise<void>`

Khởi tạo kết nối với S3 bucket.

**Lưu ý:** `S3Service` triển khai `OnModuleInit` và `OnModuleDestroy`, nên `initialize()` được NestJS tự động gọi khi module khởi tạo và `s3Client.destroy()` được gọi khi tắt ứng dụng.

#### `healthCheck(): Promise<void>`

Kiểm tra khả năng kết nối tới bucket storage (gọi `HeadBucketCommand`). Được dùng bởi `GET /health`.

#### `upload(file: Buffer, key: string, mimetype: string): Promise<string>`

Upload file lên storage.

**Parameters:**

- `file: Buffer` - File content dưới dạng buffer
- `key: string` - Storage key (path) của file (ví dụ: `general/avatars/user-id.webp`)
- `mimetype: string` - MIME type của file (ví dụ: `image/webp`, `image/jpeg`)

**Returns:** `Promise<string>` - Raw storage key nguyên bản (giữ nguyên key đã truyền vào `PutObjectCommand` để `delete(key)` khớp chính xác)

**Throws:**

- `Error` nếu key rỗng hoặc chứa path traversal (`..`)
- `Error` nếu upload thất bại

**Example:**

```typescript
const storageKey = await this.storage.upload(
  fileBuffer,
  'general/avatars/user-123.webp',
  'image/webp',
);
// Returns: "general/avatars/user-123.webp"
```

#### `delete(key: string): Promise<void>`

Xóa file khỏi storage.

**Parameters:**

- `key: string` - Storage key của file cần xóa

**Returns:** `Promise<void>`

**Lưu ý:**

- Method này không throw error nếu file không tồn tại
- Chỉ log warning nếu delete thất bại

**Example:**

```typescript
await this.storage.delete('general/avatars/user-123.webp');
```

## S3 Service

Implementation cụ thể cho AWS S3 và S3-compatible services.

### Environment Variables

```env
S3_REGION="ap-southeast-1"
S3_ACCESS_KEY_ID="your-access-key"
S3_SECRET_ACCESS_KEY="your-secret-key"
S3_BUCKET_NAME="gia-pha-storage"
S3_ENDPOINT="https://oss.s3.gia-pha.vn"
```

**Required variables:**

- `S3_REGION` - S3 region (ví dụ: `ap-southeast-1`, `us-east-1`, hoặc `auto` cho Cloudflare R2)
- `S3_ACCESS_KEY_ID` - Access key ID
- `S3_SECRET_ACCESS_KEY` - Secret access key
- `S3_BUCKET_NAME` - Tên bucket
- `S3_ENDPOINT` - S3 endpoint URL

### Constructor

S3Service tự động validate tất cả environment variables khi khởi tạo:

```typescript
constructor(private configService: ConfigService)
```

**Throws:**

- `Error` nếu thiếu bất kỳ environment variable nào
- `Error` nếu thiếu credentials

### Initialization

```typescript
async initialize(): Promise<void>
```

Kiểm tra bucket có tồn tại và accessible không.

**Behavior:**

- Nếu gặp lỗi kết nối hoặc bucket chưa sẵn sàng khi khởi động (`NoSuchBucket`, `Forbidden`, lỗi mạng...), `S3Service` ghi log cảnh báo (`warn`) và cho phép ứng dụng tiếp tục khởi động; trạng thái kết nối sẽ được kiểm tra lại qua `healthCheck()` (`GET /health`).

### Upload Method

```typescript
async upload(file: Buffer, key: string, mimetype: string): Promise<string>
```

Upload file lên S3 bucket.

**Validation:**

- Key không được rỗng
- Key không được chứa `..` (path traversal protection)

**Returns:**

- Raw storage key nguyên bản (không phải full URL và không URI-encode, để `delete(key)` khớp nguyên bản với `PutObjectCommand` Key)

**Example:**

```typescript
await s3Service.upload(buffer, 'general/avatars/user-123.webp', 'image/webp');
// Returns: "general/avatars/user-123.webp"
```

**Error Handling:**

- Log chi tiết error ở server-side với key, bucket name, region, và stack trace; stack trace không được trả về API response
- Throw error ra ngoài để caller xử lý

### Delete Method

```typescript
async delete(key: string): Promise<void>
```

Xóa file khỏi S3 bucket.

**Behavior:**

- Không throw error nếu file không tồn tại
- Chỉ log warning nếu delete thất bại

**Example:**

```typescript
await s3Service.delete('general/avatars/user-123.webp');
```

## Configuration

### Path Style

Service sử dụng `forcePathStyle: true` để support S3-compatible services như MinIO, DigitalOcean Spaces.

```typescript
this.s3Client = new S3Client({
  region: this.region,
  endpoint,
  credentials: {
    accessKeyId,
    secretAccessKey,
  },
  forcePathStyle: true, // Support for S3-compatible services
});
```

### Bucket Structure

Recommended folder structure:

```
bucket-name/
├── general/
│   ├── avatars/
│   │   ├── user-id-1.webp
│   │   ├── user-id-2.webp
│   │   └── ...
│   └── uploads/
│       └── ...
└── temp/
    └── ...
```

**Lưu ý:** Tất cả avatars đều có extension `.webp` vì image processing module convert tất cả ảnh (bao gồm GIF) sang WebP.

## Usage

### Import Module

```typescript
import { StorageModule } from '@/storage/storage.module';

@Module({
  imports: [StorageModule],
  // ...
})
export class YourModule {}
```

### Inject Service

```typescript
import { StorageService } from '@/storage/storage.service';

@Injectable()
export class YourService {
  constructor(private storage: StorageService) {}

  async uploadFile(file: Express.Multer.File) {
    const key = `uploads/${Date.now()}-${file.originalname}`;
    const storageKey = await this.storage.upload(file.buffer, key, file.mimetype);

    // Build full URL
    const fullUrl = `${this.endpoint}/${this.bucketName}/${storageKey}`;
    return fullUrl;
  }

  async deleteFile(key: string) {
    await this.storage.delete(key);
  }
}
```

## Security

### Key Validation

Service tự động validate storage key để prevent path traversal attacks:

```typescript
if (!key || key.trim() === '') {
  throw new Error('Storage key cannot be empty');
}

if (key.includes('..')) {
  throw new Error('Storage key cannot contain path traversal');
}
```

### Credentials

- Không bao giờ hardcode credentials trong code
- Sử dụng environment variables
- Không commit credentials vào Git
- Sử dụng IAM roles khi deploy trên AWS

## Error Handling

### Upload Errors

```typescript
try {
  const key = await storage.upload(buffer, key, mimetype);
} catch (error) {
  // Handle upload error
  console.error('Failed to upload:', error.message);
}
```

### Delete Errors

Delete method không throw error, chỉ log warning:

```typescript
await storage.delete(key); // Safe to call, won't throw
```

## Best Practices

### 1. Sử dụng meaningful keys

```typescript
// Good (StorageService tự ghép STORAGE_FOLDER nếu có)
const key = `avatars/${userId}.webp`;
const key = `posts/${postId}/images/${imageId}.jpg`;

// Bad
const key = `${Math.random()}.jpg`;
const key = `file.jpg`;
```

### 2. Include file extension trong key

Vì tất cả ảnh đều được convert sang WebP, luôn dùng extension `.webp`:

```typescript
// Tất cả ảnh đều là WebP sau khi xử lý
const key = `avatars/${userId}.webp`;

// Hoặc nếu xử lý ảnh đã processed
const extension = 'webp'; // Always webp from image processing
const key = `avatars/${userId}.${extension}`;
```

### 3. Cleanup old files

Xóa file cũ khi upload file mới:

```typescript
// Upload new file
const newKey = await storage.upload(newFile, key, mimetype);

// Delete old file
if (oldKey && oldKey !== newKey) {
  await storage.delete(oldKey);
}
```

### 4. Handle upload failures

```typescript
try {
  const key = await storage.upload(buffer, key, mimetype);
  // Update database with new key
  await db.update({ avatar: key });
} catch (error) {
  // Rollback or retry
  throw new BadRequestException('Failed to upload file');
}
```

### 5. Rollback on database errors

```typescript
let uploadedKey: string;

try {
  // Upload file first
  uploadedKey = await storage.upload(buffer, key, mimetype);

  // Update database
  await db.update({ avatar: uploadedKey });
} catch (error) {
  // Rollback: delete uploaded file
  if (uploadedKey) {
    await storage.delete(uploadedKey);
  }
  throw error;
}
```

## Testing

### Mock Storage Service

```typescript
const mockStorage = {
  upload: jest.fn().mockResolvedValue('mock-key.webp'),
  delete: jest.fn().mockResolvedValue(undefined),
  initialize: jest.fn().mockResolvedValue(undefined),
};

// In test
const result = await service.uploadAvatar(userId, file);
expect(mockStorage.upload).toHaveBeenCalledWith(
  expect.any(Buffer),
  'avatars/user-123.webp',
  'image/webp',
);
```

## Troubleshooting

### 1. Bucket not accessible

**Error:** Log `Failed to access S3 bucket "<bucketName>"` kèm lỗi gốc từ AWS SDK (`NotFound` / `404` hoặc `AccessDenied` / `403`)

**Solutions:**

- Kiểm tra bucket name đúng chưa
- Verify AWS credentials có quyền truy cập bucket
- Check IAM permissions: `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`
- Kiểm tra bucket policy và CORS config

### 2. Connection timeout

**Error:** Connection timeout khi upload

**Solutions:**

- Check network connectivity
- Verify endpoint URL đúng
- Check firewall/security groups
- Tăng timeout trong S3Client config (nếu cần)

### 3. Path traversal error

**Error:** `Storage key cannot contain path traversal`

**Solutions:**

- Đừng sử dụng `..` trong key
- Sanitize user input trước khi dùng làm key
- Use safe path building methods

### 4. Invalid credentials

**Error:** `S3 credentials are required`

**Solutions:**

- Check `.env` file có đầy đủ credentials không
- Restart application sau khi update `.env`
- Verify credentials format (không có spaces, quotes)

## Future Enhancements

### CDN Integration

Thêm CDN URL cho faster delivery:

```typescript
buildPublicUrl(key: string): string {
  const cdnUrl = this.configService.get('CDN_URL');
  if (cdnUrl) {
    return `${cdnUrl}/${key}`;
  }
  return `${this.endpoint}/${this.bucketName}/${key}`;
}
```

## Related Documentation

- [Image Processing Module](./image-processing.md) - Xử lý ảnh trước khi upload
- [Update Avatar API](../apis/users/update-avatar.md) - API sử dụng storage module
- [Environment Variables](../setup/environment-variables.md) - Cấu hình AWS S3 & Cloudinary
