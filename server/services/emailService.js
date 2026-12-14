const nodemailer = require("nodemailer");
const { randomInt } = require("node:crypto");

const senderAddress = () => process.env.SMTP_USER || "managenorthbridge@gmail.com";
const serviceNames = {
  show: "Show booking",
  meet: "Meet & greet",
  fan: "Fan card",
  foundation: "Foundation donation"
};
const paymentNames = {
  bank: "Bank transfer",
  card: "Credit or debit card",
  crypto: "Cryptocurrency"
};
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const pendingOtpSessions = new Map();

let transporter;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
}

function buildEmail(request, status) {
  const artist = String(request.personName).replace(/[\r\n]+/g, " ").slice(0, 120);
  const safeArtist = escapeHtml(artist);
  const customerName = String(request.customerName).replace(/[\r\n]+/g, " ").slice(0, 120);
  const safeCustomer = escapeHtml(customerName);
  const titleText = serviceNames[request.service] || request.service;
  const title = escapeHtml(titleText);
  const reference = escapeHtml(request.reference);
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(request.amount);
  const paymentMethod = escapeHtml(paymentNames[request.paymentMethod] || "Payment");
  const statusContent = {
    Pending: {
      subject: `Request received: ${artist}`,
      heading: `Your request for ${artist} is pending`,
      message: request.paymentMethod === "crypto"
        ? `Your request and transaction reference for ${artist} are with our management team for review. We will email you when the payment is verified.`
        : "Your request is with our management team. We will email you with the next steps for payment and availability."
    },
    Confirmed: {
      subject: `Confirmed: ${artist}`,
      heading: `It's confirmed, ${customerName}.`,
      message: `Management has confirmed your ${titleText.toLowerCase()} request for ${artist}. Keep this email as your confirmation.`
    },
    Rejected: {
      subject: `An update about ${artist}`,
      heading: `An update on your request`,
      message: `We're sorry, but management could not confirm your ${titleText.toLowerCase()} request for ${artist}. Please reply to this email if you need help.`
    }
  }[status];
  const subject = `Northbridge · ${statusContent.subject.replace(/[\r\n]+/g, " ").slice(0, 160)}`;
  const message = escapeHtml(statusContent.message);
  const text = [
    `Hello ${customerName},`,
    "",
    statusContent.message,
    "",
    `${serviceNames[request.service] || request.service}: ${artist}`,
    `Amount: ${amount}`,
    `Payment method: ${paymentNames[request.paymentMethod] || "Not specified"}`,
    `Reference: ${request.reference}`,
    "",
    "Northbridge Artist Management"
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 12px;background:#f3f1ea;color:#1d201b;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;">
      <tr>
        <td style="padding:28px 34px;border-bottom:1px solid #e4e2d9;">
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr>
              <td style="width:42px;height:42px;border:1px solid #1d201b;border-radius:50%;text-align:center;vertical-align:middle;font-size:23px;font-weight:bold;">N<span style="color:#819e46;">·</span></td>
              <td style="padding-left:12px;font-size:12px;font-weight:bold;letter-spacing:2px;">NORTHBRIDGE<br><span style="font-size:9px;font-weight:normal;letter-spacing:1.6px;">ARTIST MANAGEMENT</span></td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:34px;">
          <p style="margin:0 0 12px;color:#73756d;font-size:10px;font-weight:bold;letter-spacing:1.6px;text-transform:uppercase;">${escapeHtml(status)} · ${reference}</p>
          <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:32px;font-weight:normal;line-height:1.2;">${escapeHtml(statusContent.heading)}</h1>
          <p style="margin:0 0 26px;color:#565950;font-size:14px;line-height:1.7;">Hello ${safeCustomer},<br>${message}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f1ea;">
            <tr><td style="padding:12px 16px;color:#73756d;font-size:11px;">Artist</td><td style="padding:12px 16px;text-align:right;font-size:12px;font-weight:bold;">${safeArtist}</td></tr>
            <tr><td style="padding:12px 16px;border-top:1px solid #e4e2d9;color:#73756d;font-size:11px;">Experience</td><td style="padding:12px 16px;border-top:1px solid #e4e2d9;text-align:right;font-size:12px;">${title}</td></tr>
            <tr><td style="padding:12px 16px;border-top:1px solid #e4e2d9;color:#73756d;font-size:11px;">Amount</td><td style="padding:12px 16px;border-top:1px solid #e4e2d9;text-align:right;font-size:13px;font-weight:bold;">${escapeHtml(amount)}</td></tr>
            <tr><td style="padding:12px 16px;border-top:1px solid #e4e2d9;color:#73756d;font-size:11px;">Payment</td><td style="padding:12px 16px;border-top:1px solid #e4e2d9;text-align:right;font-size:12px;">${paymentMethod}</td></tr>
            <tr><td style="padding:12px 16px;border-top:1px solid #e4e2d9;color:#73756d;font-size:11px;">Reference</td><td style="padding:12px 16px;border-top:1px solid #e4e2d9;text-align:right;font-family:monospace;font-size:12px;">${reference}</td></tr>
          </table>
          <p style="margin:24px 0 0;color:#73756d;font-size:11px;line-height:1.6;">Questions? Reply to this email and our management team will help.</p>
        </td>
      </tr>
      <tr><td style="padding:18px 34px;background:#1d201b;color:#ffffff;font-size:10px;letter-spacing:.5px;">NORTHBRIDGE ARTIST MANAGEMENT · Independent voices. Shared moments.</td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

function getTransporter() {
  const user = senderAddress();
  const password = String(process.env.SMTP_APP_PASSWORD || "").replace(/\s/g, "");
  if (!password) throw new Error("Gmail SMTP app password is not configured.");
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 465,
      secure: process.env.SMTP_SECURE !== "false",
      auth: { user, pass: password }
    });
  }
  return transporter;
}

async function sendNotification(request, status) {
  const content = buildEmail(request, status);
  await getTransporter().sendMail({
    from: { name: "Northbridge Artist Management", address: senderAddress() },
    to: request.email,
    replyTo: process.env.MANAGEMENT_EMAIL || senderAddress(),
    ...content
  });
}

function generateOtp() {
  return String(randomInt(100000, 1000000)); // 6-digit OTP
}

async function sendAdminOtp(email, sessionId) {
  const otp = generateOtp();
  const expiresAt = Date.now() + OTP_TTL_MS;
  pendingOtpSessions.set(sessionId, { otp, expiresAt });

  const subject = "Northbridge · Admin sign-in verification";
  const text = [
    `Hello,`,
    ``,
    `You are signing in to the Northbridge management workspace.`,
    ``,
    `Your verification code is: ${otp}`,
    ``,
    `This code expires in 10 minutes.`,
    ``,
    `If you did not request this sign-in, you can safely ignore this email.`,
    ``,
    "Northbridge Artist Management"
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 12px;background:#f3f1ea;color:#1d201b;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;">
      <tr>
        <td style="padding:28px 34px;border-bottom:1px solid #e4e2d9;">
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr>
              <td style="width:42px;height:42px;border:1px solid #1d201b;border-radius:50%;text-align:center;vertical-align:middle;font-size:23px;font-weight:bold;">N<span style="color:#819e46;">·</span></td>
              <td style="padding-left:12px;font-size:12px;font-weight:bold;letter-spacing:2px;">NORTHBRIDGE<br><span style="font-size:9px;font-weight:normal;letter-spacing:1.6px;">ARTIST MANAGEMENT</span></td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:34px;">
          <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:normal;line-height:1.2;">Admin sign-in verification</h1>
          <p style="margin:0 0 26px;color:#565950;font-size:14px;line-height:1.7;">You are signing in to the management workspace.</p>
          <p style="margin:0 0 26px;color:#565950;font-size:14px;line-height:1.7;">Your verification code is:</p>
          <p style="margin:0 0 26px;text-align:center;">
            <span style="font-size:28px;font-weight:bold;color:#1d201b;background:#f3f1ea;padding:16px 24px;border-radius:6px;display:inline-block;">
              ${otp}
            </span>
          </p>
          <p style="margin:0 0 26px;color:#73756d;font-size:12px;line-height:1.6;">This code expires in 10 minutes. If you did not request this sign-in, you can safely ignore this email.</p>
        </td>
      </tr>
      <tr><td style="padding:18px 34px;background:#1d201b;color:#ffffff;font-size:10px;letter-spacing:.5px;">NORTHBRIDGE ARTIST MANAGEMENT · Independent voices. Shared moments.</td></tr>
    </table>
  </body>
</html>`;

  await getTransporter().sendMail({
    from: { name: "Northbridge Admin", address: senderAddress() },
    to: email,
    subject,
    text,
    html
  });
}

function verifyOtp(sessionId, otp) {
  const record = pendingOtpSessions.get(sessionId);
  if (!record) return false;
  if (Date.now() > record.expiresAt) {
    pendingOtpSessions.delete(sessionId);
    return false;
  }
  const isValid = record.otp === otp;
  if (isValid) pendingOtpSessions.delete(sessionId);
  return isValid;
}

function clearAdminOtp(sessionId) {
  pendingOtpSessions.delete(sessionId);
}

module.exports = { buildEmail, sendNotification, sendAdminOtp, verifyOtp, clearAdminOtp };
