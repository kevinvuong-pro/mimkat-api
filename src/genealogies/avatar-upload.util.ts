import type { ConfigService } from '@nestjs/config';
import { type Logger, InternalServerErrorException } from '@nestjs/common';

import type { StorageService } from '@/storage/storage.service';
import { resolveAvatarFromConfig } from '@/common/utils/avatar.util';
import type { ImageProcessingService } from '@/image-processing/image-processing.service';

export interface AvatarUploadDeps {
  logger: Logger;
  config?: ConfigService;
  storage?: StorageService;
  imageProcessing?: ImageProcessingService;
}

export async function uploadPublicWebpAvatar(
  deps: AvatarUploadDeps,
  file: Express.Multer.File,
  storageKey: string,
  errorLabel: string,
): Promise<string> {
  if (!deps.storage || !deps.imageProcessing) {
    throw new InternalServerErrorException('Avatar storage service is not configured');
  }

  const processedImage = await deps.imageProcessing.processImage(file);

  return deps.storage
    .upload(processedImage.buffer, storageKey, processedImage.mimetype, {
      visibility: 'public',
    })
    .catch((error: unknown) => {
      deps.logger.error(
        `Failed to upload ${errorLabel} to storage`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException(`Failed to upload ${errorLabel}`);
    });
}

export async function replaceEntityAvatar(
  deps: AvatarUploadDeps,
  options: {
    errorLabel: string;
    storageKey: string;
    file: Express.Multer.File;
    previousAvatar: null | string;
    persist: (avatarKey: string) => Promise<void>;
  },
): Promise<{ avatar: null | string }> {
  const avatarKey = await uploadPublicWebpAvatar(
    deps,
    options.file,
    options.storageKey,
    options.errorLabel,
  );

  try {
    await options.persist(avatarKey);
  } catch (error) {
    await deps.storage!.delete(avatarKey);
    throw error;
  }

  if (
    options.previousAvatar &&
    !/^https?:\/\//.test(options.previousAvatar) &&
    options.previousAvatar !== avatarKey
  ) {
    await deps.storage!.delete(options.previousAvatar);
  }

  return {
    avatar: resolveAvatarFromConfig(avatarKey, deps.config),
  };
}
