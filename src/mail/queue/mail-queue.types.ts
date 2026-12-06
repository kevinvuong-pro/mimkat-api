export interface SendVerificationEmailJobData {
  email: string;
  token: string;
  frontendUrl: string;
}

export interface SendPasswordResetEmailJobData {
  email: string;
  token: string;
  frontendUrl: string;
}

export type MailJobData = SendVerificationEmailJobData | SendPasswordResetEmailJobData;
