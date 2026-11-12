export interface Mailer {
  sendPasswordResetCode(email: string, code: string): Promise<void>;
}
