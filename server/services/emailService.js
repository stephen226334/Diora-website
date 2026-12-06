import nodemailer from 'nodemailer';
import { formatINR } from '../utils/helpers.js';
import { escapeHtml } from '../utils/validation.js';

let transporter = null;

const getTransporter = () => {
  if (transporter) return transporter;
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    transporter = nodemailer.createTransport({
      service: process.env.EMAIL_SERVICE || 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }
  return transporter;
};

const wrapLuxuryTemplate = (title, bodyHtml) => `
  <div style="background:#F7F2E9;padding:32px 16px;font-family:Georgia,serif;color:#29251F;">
    <div style="max-width:580px;margin:0 auto;background:#FFFDF9;border:1px solid #EAE0D2;padding:40px 32px;">
      <div style="text-align:center;border-bottom:1px solid #EAE0D2;padding-bottom:20px;margin-bottom:28px;">
        <div style="letter-spacing:0.35em;font-size:24px;color:#29251F;">DIORA</div>
        <div style="font-size:11px;letter-spacing:0.2em;color:#898174;margin-top:6px;font-family:sans-serif;text-transform:uppercase;">
          Handcrafted Jewellery Atelier
        </div>
      </div>
      <h2 style="font-weight:400;font-size:22px;margin:0 0 16px;color:#29251F;">${escapeHtml(title)}</h2>
      <div style="font-family:sans-serif;font-size:14px;line-height:1.7;color:#4a443c;">
        ${bodyHtml}
      </div>
      <div style="margin-top:32px;padding-top:20px;border-top:1px solid #EAE0D2;font-family:sans-serif;font-size:12px;color:#898174;text-align:center;">
        DIORA Atelier &bull; Handcrafted in Small Batches, India<br/>
        Need assistance? Reply to ${escapeHtml(process.env.EMAIL_FROM || 'atelier@diora.luxury')}
      </div>
    </div>
  </div>
`;

export const sendEmail = async ({ to, subject, title, html }) => {
  const mailer = getTransporter();
  const fullHtml = wrapLuxuryTemplate(title || subject, html);

  if (!mailer) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[DIORA Email Preview] Subject: ${subject}`);
    }
    return { simulated: true };
  }

  try {
    const info = await mailer.sendMail({
      from: process.env.EMAIL_FROM || `DIORA Atelier <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html: fullHtml,
    });
    return info;
  } catch (err) {
    console.warn('[DIORA Email Warning]', err.message);
    return { error: err.message };
  }
};

export const sendOrderConfirmationEmail = async (user, order, payment) => {
  const itemRows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #EAE0D2;">${escapeHtml(i.name)} &times; ${Number(i.quantity)}</td><td style="padding:8px 0;border-bottom:1px solid #EAE0D2;text-align:right;">${escapeHtml(formatINR(i.lineTotal))}</td></tr>`
    )
    .join('');

  return sendEmail({
    to: user.email,
    subject: `Order Confirmed – ${order.orderNumber} | DIORA`,
    title: 'Thank You for Your DIORA Order',
    html: `
      <p>Dear ${escapeHtml(user.name)},</p>
      <p>Your handcrafted order <strong>${escapeHtml(order.orderNumber)}</strong> has been confirmed and received by our atelier.</p>
      <p><strong>Payment Reference:</strong> ${escapeHtml(payment?.transactionId || 'Pending')} (${escapeHtml(order.paymentMethod)})</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;">${itemRows}</table>
      <p style="font-size:16px;"><strong>Total: ${escapeHtml(formatINR(order.totalAmount))}</strong></p>
      <p>We will notify you as soon as your pieces are quality-checked, wrapped in velvet, and dispatched.</p>
    `,
  });
};

export const sendPasswordResetEmail = async (user, resetUrl) =>
  sendEmail({
    to: user.email,
    subject: 'Reset Your DIORA Password',
    title: 'Password Reset Request',
    html: `
      <p>Dear ${escapeHtml(user.name)},</p>
      <p>We received a request to reset your DIORA account password. Click the button below within the next 30 minutes:</p>
      <p style="margin:24px 0;"><a href="${escapeHtml(resetUrl)}" style="background:#29251F;color:#FFFDF9;padding:12px 24px;text-decoration:none;letter-spacing:0.12em;font-size:12px;text-transform:uppercase;">Reset Password</a></p>
      <p>If you did not request this, you can safely ignore this email.</p>
    `,
  });

export const sendCustomOrderUpdateEmail = async (customOrder) =>
  sendEmail({
    to: customOrder.email,
    subject: `Bespoke Request ${customOrder.requestNumber} – ${customOrder.status} | DIORA`,
    title: `Bespoke Update: ${customOrder.status}`,
    html: `
      <p>Dear ${escapeHtml(customOrder.customerName)},</p>
      <p>Your bespoke design request <strong>${escapeHtml(customOrder.requestNumber)}</strong> (${escapeHtml(customOrder.category)}) is now <strong>${escapeHtml(customOrder.status)}</strong>.</p>
      ${
        customOrder.quotation?.amount
          ? `<p><strong>Atelier Quotation:</strong> ${escapeHtml(formatINR(customOrder.quotation.amount))} (Est. ${Number(customOrder.quotation.estimatedDays || 10)} days)</p>`
          : ''
      }
      <p>Sign in to your DIORA Account Dashboard to inspect design notes, approve quotations, or message our designer directly.</p>
    `,
  });
