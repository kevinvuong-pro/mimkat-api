import { InternalServerErrorException } from '@nestjs/common';

import { replaceEntityAvatar } from '@/genealogies/avatar-upload.util';

describe('avatar-upload.util', () => {
  const mockLogger = { error: jest.fn() };
  const mockFile = { buffer: Buffer.from('img') } as Express.Multer.File;

  it('throws InternalServerErrorException when storage or imageProcessing is missing', async () => {
    await expect(
      replaceEntityAvatar(
        { logger: mockLogger as never },
        {
          file: mockFile,
          persist: jest.fn(),
          previousAvatar: null,
          errorLabel: 'person avatar',
          storageKey: 'genealogies/persons/p1.webp',
        },
      ),
    ).rejects.toThrow(InternalServerErrorException);
  });

  it('rolls back newly uploaded file when persist throws', async () => {
    const deleteSpy = jest.fn().mockResolvedValue(undefined);
    const deps = {
      logger: mockLogger as never,
      storage: {
        delete: deleteSpy,
        upload: jest.fn().mockResolvedValue('genealogies/persons/new.webp'),
      } as never,
      imageProcessing: {
        processImage: jest
          .fn()
          .mockResolvedValue({ mimetype: 'image/webp', buffer: Buffer.from('webp') }),
      } as never,
    };

    await expect(
      replaceEntityAvatar(deps, {
        file: mockFile,
        errorLabel: 'person avatar',
        storageKey: 'genealogies/persons/new.webp',
        previousAvatar: 'genealogies/persons/old.webp',
        persist: jest.fn().mockRejectedValue(new Error('DB write failed')),
      }),
    ).rejects.toThrow('DB write failed');

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledWith('genealogies/persons/new.webp');
  });

  it('deletes previous non-HTTP storage key after successful persist', async () => {
    const deleteSpy = jest.fn().mockResolvedValue(undefined);
    const deps = {
      logger: mockLogger as never,
      storage: {
        delete: deleteSpy,
        upload: jest.fn().mockResolvedValue('genealogies/avatars/new.webp'),
      } as never,
      imageProcessing: {
        processImage: jest
          .fn()
          .mockResolvedValue({ mimetype: 'image/webp', buffer: Buffer.from('webp') }),
      } as never,
    };

    await replaceEntityAvatar(deps, {
      file: mockFile,
      errorLabel: 'genealogy avatar',
      storageKey: 'genealogies/avatars/new.webp',
      previousAvatar: 'genealogies/avatars/old.webp',
      persist: jest.fn().mockResolvedValue(undefined),
    });

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledWith('genealogies/avatars/old.webp');
  });
});
