import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

export function getAuthBaseUrl() {
  const configured =
    process.env.AUTH_URL ??
    process.env.NEXTAUTH_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined);
  if (!configured) {
    throw new Error("Set AUTH_URL to the public base URL of this app.");
  }
  return new URL(configured);
}

export async function sendAccountEmail(to: string, subject: string, html: string) {
  const from = process.env.EMAIL_FROM;
  if (!resend || !from) {
    throw new Error("Email is not configured. Set RESEND_API_KEY and EMAIL_FROM.");
  }

  const { error } = await resend.emails.send({ from, to, subject, html });
  if (error) throw new Error(`Could not send account email: ${error.message}`);
}
