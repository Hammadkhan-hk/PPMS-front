// The welcome email, sent from the Gmail account named in the function's secrets.
import nodemailer from 'npm:nodemailer@10.6.7';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** False until both Gmail secrets are saved in Supabase. */
export const canSend = () => !!Deno.env.get('GMAIL_USER') && !!Deno.env.get('GMAIL_APP_PASSWORD');

export async function sendWelcome(to: string, name: string, organization: string, link: string, days: number) {
  const user = Deno.env.get('GMAIL_USER')!.trim();
  // Google shows the app password in groups of four, and the spaces are not part of it.
  const pass = Deno.env.get('GMAIL_APP_PASSWORD')!.replace(/\s/g, '');
  const app = new URL(link).origin;
  const lines = [
    `Hello ${name},`,
    `An account was made for you in PPMS, the petrol pump management system, for ${organization}.`,
    `Choose your password to start. This private link works once, within ${days} days:`,
  ];
  const after = [`After that, sign in at ${app} with this email address: ${to}`, 'Do not share this email. If you did not expect it, you can ignore it.'];
  const paragraph = (text: string) => `<p style="margin:0 0 16px">${escape(text)}</p>`;
  // Port 465, because Supabase closes the other mail ports.
  const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
  try {
    await mail.sendMail({
      from: { name: 'PPMS', address: user },
      to: { name, address: to },
      subject: 'Your PPMS account is ready',
      text: [...lines, link, ...after].join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#142C30;max-width:520px">${lines.map(paragraph).join('')}
<p style="margin:0 0 24px"><a href="${escape(link)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#142C30;color:#ffffff;text-decoration:none;font-weight:bold">Choose my password</a></p>
<p style="margin:0 0 16px;font-size:14px">If the button does not open, copy this address into your browser:<br><span style="word-break:break-all">${escape(link)}</span></p>${after.map(paragraph).join('')}</div>`,
    });
  } finally {
    mail.close();
  }
}
