import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import { ConfigService } from '@nestjs/config';
import { Logger, Injectable, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService) {
    const rawPort = this.configService.get<number | string>('MAIL_PORT');
    const parsedPort = rawPort !== undefined && rawPort !== '' ? Number(rawPort) : 587;
    const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
    const secureEnv = this.configService.get<string>('MAIL_SECURE');
    const secure = secureEnv !== undefined ? secureEnv === 'true' : port === 465;
    const mailUser = this.configService.get<string>('MAIL_USER');
    const mailPassword = this.configService.get<string>('MAIL_PASSWORD');

    this.transporter = nodemailer.createTransport({
      // Use TLS/SSL: true for port 465 (implicit TLS), false for port 587/25 (STARTTLS)
      port,
      secure,
      socketTimeout: 15_000,
      greetingTimeout: 10_000,
      connectionTimeout: 10_000,
      host: this.configService.get<string>('MAIL_HOST'),
      ...(mailUser || mailPassword
        ? {
            auth: {
              user: mailUser,
              pass: mailPassword,
            },
          }
        : {}),
    });
  }

  onModuleDestroy() {
    this.transporter.close();
  }

  async sendVerificationEmail(email: string, token: string, frontendUrl: string) {
    const baseUrl = frontendUrl.replace(/\/+$/, '');
    const verificationUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(token)}`;

    await this.sendTemplatedEmail(
      email,
      'Verify Your Email Address',
      this.getVerificationEmailTemplate(verificationUrl),
      'Failed to send verification email',
    );
  }

  async sendPasswordResetEmail(email: string, token: string, frontendUrl: string) {
    const baseUrl = frontendUrl.replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

    await this.sendTemplatedEmail(
      email,
      'Reset Your Password',
      this.getPasswordResetEmailTemplate(resetUrl),
      'Failed to send password reset email',
    );
  }

  private async sendTemplatedEmail(
    to: string,
    subject: string,
    html: string,
    errorMessage: string,
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        to,
        html,
        subject,
        from: this.configService.get<string>('MAIL_FROM'),
      });
    } catch (error) {
      this.logger.error(errorMessage, error instanceof Error ? error.stack : String(error));
      throw new Error(errorMessage);
    }
  }

  private buildEmailTemplate(options: {
    url: string;
    title: string;
    heading: string;
    extraCss?: string;
    introHtml: string;
    buttonText: string;
    accentColor: string;
    warningHtml: string;
    extraBodyHtml?: string;
    warningBgColor: string;
    accentHoverColor: string;
  }): string {
    return `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${options.title}</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            line-height: 1.6;
            color: #333;
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
          }
          .container {
            background-color: #f9f9f9;
            border-radius: 8px;
            padding: 30px;
            border: 1px solid #e0e0e0;
          }
          .header {
            text-align: center;
            margin-bottom: 30px;
          }
          .header h1 {
            color: ${options.accentColor};
            margin: 0;
          }
          .content {
            background-color: white;
            padding: 25px;
            border-radius: 6px;
          }
          .button {
            display: inline-block;
            padding: 12px 30px;
            background-color: ${options.accentColor};
            color: white !important;
            text-decoration: none;
            border-radius: 5px;
            font-weight: 600;
            margin: 20px 0;
          }
          .button:hover {
            background-color: ${options.accentHoverColor};
          }
          .footer {
            text-align: center;
            margin-top: 30px;
            font-size: 12px;
            color: #666;
          }
          .warning {
            background-color: ${options.warningBgColor};
            border-left: 4px solid ${options.accentColor};
            padding: 12px;
            margin-top: 20px;
            font-size: 14px;
          }
          ${options.extraCss ?? ''}
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>${options.heading}</h1>
          </div>
          <div class="content">
            <p>Hi there,</p>
            ${options.introHtml}
            <p style="text-align: center;">
              <a href="${options.url}" class="button">${options.buttonText}</a>
            </p>
            <p>Or copy and paste this link into your browser:</p>
            <p style="word-break: break-all; color: ${options.accentColor}; font-size: 14px;">${options.url}</p>
            ${options.extraBodyHtml ?? ''}
            <div class="warning">
              ${options.warningHtml}
            </div>
          </div>
          <div class="footer">
            <p>This is an automated email, please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getVerificationEmailTemplate(verificationUrl: string): string {
    return this.buildEmailTemplate({
      url: verificationUrl,
      accentColor: '#2563eb',
      warningBgColor: '#fef3c7',
      title: 'Verify Your Email',
      accentHoverColor: '#1d4ed8',
      heading: 'Email Verification',
      buttonText: 'Verify Email Address',
      introHtml:
        '<p>Thank you for registering! Please verify your email address to complete your registration and access all features.</p>',
      warningHtml:
        "<strong>Note:</strong> This verification link will expire in 48 hours. If you didn't request this email, please ignore it.",
    });
  }

  private getPasswordResetEmailTemplate(resetUrl: string): string {
    return this.buildEmailTemplate({
      url: resetUrl,
      accentColor: '#dc2626',
      warningBgColor: '#fee2e2',
      accentHoverColor: '#b91c1c',
      buttonText: 'Reset Password',
      title: 'Reset Your Password',
      heading: 'Password Reset Request',
      introHtml:
        '<p>We received a request to reset your password. Click the button below to set a new password:</p>',
      extraCss: `
        .info {
          background-color: #dbeafe;
          border-left: 4px solid #2563eb;
          padding: 12px;
          margin-top: 20px;
          font-size: 14px;
        }
      `,
      warningHtml:
        "<strong>Important:</strong> This reset link will expire in 1 hour for security reasons. If you didn't request this password reset, please ignore this email and your password will remain unchanged.",
      extraBodyHtml: `
        <div class="info">
          <strong>Security Tips:</strong>
          <ul style="margin: 10px 0 0 0; padding-left: 20px;">
            <li>Choose a strong password with at least 8 characters</li>
            <li>Include uppercase, lowercase letters and numbers</li>
            <li>Don't reuse passwords from other accounts</li>
          </ul>
        </div>
      `,
    });
  }
}
