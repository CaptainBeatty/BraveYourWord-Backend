require("dotenv").config();
const nodemailer = require("nodemailer");

async function testMail() {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: process.env.EMAIL_USER,
      subject: "Test",
      text: "Hello depuis Nodemailer",
    });
    console.log("✅ Mail envoyé");
  } catch (err) {
    console.error("❌ Erreur:", err);
  }
}

testMail();
