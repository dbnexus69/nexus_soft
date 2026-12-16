import nodemailer from "nodemailer";

const isDev = process.env.NODE_ENV === "development";

export const transporter = nodemailer.createTransport({
  host: isDev ? "127.0.0.1" : process.env.SMTP_HOST,
  port: isDev ? 54325 : Number(process.env.SMTP_PORT),
  secure: false,
  auth: isDev
    ? undefined
    : { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
});
