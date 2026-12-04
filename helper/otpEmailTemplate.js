// HTML + plain-text email for OTP verification codes.
// Table layout and inline styles only, so it looks the same in all mail clients.
// No images, so nothing is blocked or left broken in the inbox.
const SITE_URL = "https://astria.fyi";
const FONT = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;";

const buildOtpEmail = ({ otp, minutes = 10, supportEmail = "support@astria.fyi" }) => {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Your Astria verification code</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f7;${FONT}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your Astria verification code expires in ${minutes} minutes.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e6e6ec;border-radius:8px;">
        <tr><td style="padding:32px 32px 8px;">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#1f2937;">Verification code</h1>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#4b5563;">Enter this code to verify your identity:</p>
        </td></tr>
        <tr><td style="padding:16px 32px;">
          <div style="background:#f7f5fc;border-radius:6px;padding:18px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:#1f2937;">${otp}</div>
        </td></tr>
        <tr><td style="padding:8px 32px 32px;">
          <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4b5563;">This code expires in ${minutes} minutes. Do not share it with anyone.</p>
          <p style="margin:0;font-size:14px;line-height:1.6;color:#6b7280;">If you did not request this code, you can safely ignore this email.</p>
        </td></tr>
        <tr><td style="padding:20px 32px;border-top:1px solid #eeeef2;font-size:12px;line-height:1.7;color:#9ca3af;">
          Need help? <a href="mailto:${supportEmail}" style="color:#6d28d9;text-decoration:none;">${supportEmail}</a><br>
          &copy; ${new Date().getFullYear()} Astria &middot; <a href="${SITE_URL}" style="color:#9ca3af;">astria.fyi</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `Astria verification code: ${otp}\n\nThis code expires in ${minutes} minutes. Do not share it with anyone.\nIf you did not request it, you can safely ignore this email.\n\nNeed help? ${supportEmail}`;

  return { html, text };
};

module.exports = { buildOtpEmail };
