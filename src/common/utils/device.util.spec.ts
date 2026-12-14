import { Request } from 'express';

import { DeviceUtil } from './device.util';

describe('DeviceUtil', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('extracts device information without making a geolocation request', () => {
    const request = {
      socket: { remoteAddress: '203.0.113.1' },
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0',
      },
    } as Request;
    const fetch = jest.spyOn(global, 'fetch');

    expect(DeviceUtil.extractDeviceInfo(request)).toMatchObject({
      ipAddress: '203.0.113.1',
      deviceName: expect.any(String),
      deviceType: expect.any(String),
      userAgent: request.headers['user-agent'],
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('handles duplicate array HTTP headers safely without throwing TypeError', () => {
    const request = {
      socket: { remoteAddress: '203.0.113.1' },
      headers: {
        'x-device-model': ['MacBook Pro', 'Spoofed'],
        'user-agent': ['Mozilla/5.0 Chrome/120.0', 'Extra UA'],
      },
    } as unknown as Request;

    expect(DeviceUtil.extractDeviceInfo(request)).toEqual({
      deviceType: 'web',
      ipAddress: '203.0.113.1',
      deviceName: 'MacBook Pro',
      userAgent: 'Mozilla/5.0 Chrome/120.0',
    });
  });
});
