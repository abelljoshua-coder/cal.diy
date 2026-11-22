import type SendmailTransport from "nodemailer/lib/sendmail-transport";
import type SMTPConnection from "nodemailer/lib/smtp-connection";

import { isENVDev } from "@calcom/lib/env";

import { getAdditionalEmailHeaders } from "./getAdditionalEmailHeaders";

function detectTransport(): SendmailTransport.Options | SMTPConnection.Options | string | object {
  if (process.env.RESEND_API_KEY) {
    // Use Resend HTTP API instead of SMTP to bypass Railway's outbound SMTP port block (25, 465, 587).
    // Railway Hobby/Developer plans block all SMTP ports at the network level; port 443 (HTTPS) is not blocked.
    const resendApiKey = process.env.RESEND_API_KEY;
    return {
      name: "ResendHttpTransport",
      version: "1.0.0",
      send(mail: any, callback: (err: Error | null, info?: object) => void) {
        mail.normalize(async (err: Error | null, data: any) => {
          if (err) return callback(err);
          try {
            const response = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${resendApiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: data.from,
                to: Array.isArray(data.to) ? data.to : [data.to],
                subject: data.subject,
                html: data.html,
                text: data.text,
              }),
            });
            if (!response.ok) {
              const errorBody = await response.text();
              return callback(new Error(`Resend API error ${response.status}: ${errorBody}`));
            }
            const result = (await response.json()) as { id: string };
            callback(null, { messageId: result.id, response: JSON.stringify(result) });
          } catch (fetchErr) {
            callback(fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr)));
          }
        });
      },
    };
  }

  if (process.env.EMAIL_SERVER) {
    return process.env.EMAIL_SERVER;
  }

  if (process.env.EMAIL_SERVER_HOST) {
    const port = parseInt(process.env.EMAIL_SERVER_PORT || "");
    const auth =
      process.env.EMAIL_SERVER_USER && process.env.EMAIL_SERVER_PASSWORD
        ? {
            user: process.env.EMAIL_SERVER_USER,
            pass: process.env.EMAIL_SERVER_PASSWORD,
          }
        : undefined;

    const transport = {
      host: process.env.EMAIL_SERVER_HOST,
      port,
      auth,
      secure: port === 465,
      tls: {
        rejectUnauthorized: !isENVDev,
      },
    };

    return transport;
  }

  return {
    sendmail: true,
    newline: "unix",
    path: "/usr/sbin/sendmail",
  };
}

export const serverConfig = {
  transport: detectTransport(),
  from: process.env.EMAIL_FROM,
  headers: getAdditionalEmailHeaders()[process.env.EMAIL_SERVER_HOST || ""] || undefined,
};
