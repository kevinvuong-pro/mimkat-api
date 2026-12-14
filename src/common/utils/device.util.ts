import { isIP } from 'net';
import { Request } from 'express';
import { UAParser } from 'ua-parser-js';

export interface DeviceInfo {
  ipAddress: string;
  userAgent: string;
  deviceName: string;
  deviceType: string;
}

const pickFirstHeader = (value: string | string[] | undefined): string | undefined => {
  if (Array.isArray(value)) return value[0];
  return typeof value === 'string' ? value : undefined;
};

export class DeviceUtil {
  static extractDeviceInfo(req: Request): DeviceInfo {
    const ipAddress = this.getIpAddress(req);
    const rawUserAgent = pickFirstHeader(req.headers['user-agent']) || 'Unknown';
    const userAgent = rawUserAgent.slice(0, 512);

    const deviceType = this.getDeviceType(userAgent);
    const rawModelHeader = pickFirstHeader(req.headers['x-device-model']);
    const rawDeviceName = rawModelHeader?.trim() || this.getDeviceName(userAgent);
    const deviceName = rawDeviceName.replace(/[\r\n\t]+/g, ' ').slice(0, 100);
    return {
      ipAddress,
      userAgent,
      deviceName,
      deviceType,
    };
  }

  private static getIpAddress(req: Request): string {
    // Rely on Express's req.ip (respecting configured trust proxy) instead of
    // blindly trusting client-spoofable X-Forwarded-For / X-Real-IP headers.
    const candidate = (req.ip || req.socket?.remoteAddress || '').trim();
    const normalized = candidate.startsWith('::ffff:') ? candidate.slice(7) : candidate;
    return isIP(normalized) ? normalized : 'Unknown';
  }

  private static getDeviceType(userAgent: string): string {
    const ua = userAgent.toLowerCase();

    // Mobile detection
    const mobileKeywords = [
      'ipad',
      'ipod',
      'webos',
      'iphone',
      'mobile',
      'android',
      'blackberry',
      'windows phone',
    ];
    if (mobileKeywords.some((keyword) => ua.includes(keyword))) return 'mobile';

    // Desktop apps detection (Electron, etc.)
    if (ua.includes('electron') || ua.includes('desktop')) return 'desktop';

    // Default to web
    return 'web';
  }

  private static getDeviceName(userAgent: string): string {
    const parsed = UAParser(userAgent);

    if (parsed.device.model) return parsed.device.model;
    if (parsed.device.vendor) return `${parsed.device.vendor} Device`;

    const ua = userAgent.toLowerCase();

    // iOS devices
    if (ua.includes('ipad')) return 'iPad';
    if (ua.includes('ipod')) return 'iPod';
    if (ua.includes('iphone')) return 'iPhone';

    // Android
    if (ua.includes('android')) {
      // Try to extract device model
      const androidMatch = userAgent.match(/Android.*?;\s*([^)]+)/);

      if (androidMatch && androidMatch[1]) return androidMatch[1].trim();

      return 'Android Device';
    }

    // Desktop OS
    if (ua.includes('linux')) return 'Linux PC';
    if (ua.includes('windows')) return 'Windows PC';
    if (ua.includes('macintosh') || ua.includes('mac os x')) return 'Mac';

    // Browsers
    if (ua.includes('edge')) return 'Edge Browser';
    if (ua.includes('firefox')) return 'Firefox Browser';
    if (ua.includes('chrome') && !ua.includes('edge')) return 'Chrome Browser';
    if (ua.includes('safari') && !ua.includes('chrome')) return 'Safari Browser';

    // Fallback to generic name based on device type when specific device/browser cannot be detected
    return userAgent;
  }
}
