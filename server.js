require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { createClient } = require("@supabase/supabase-js");
const brevo = require("@getbrevo/brevo");

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }
});

app.use(cors());
app.use(express.json({ limit: "4mb" }));
app.use(express.static(__dirname, { extensions: ["html"] }));

app.get(["/admin", "/all-forms", "/pending", "/accepted", "/rejected", "/pictures", "/messages", "/replies", "/reply"], (req, res, next) => {
  const pageNames = {
    "/admin": "admin",
    "/all-forms": "all-forms",
    "/pending": "pending",
    "/accepted": "accepted",
    "/rejected": "rejected",
    "/pictures": "pictures",
    "/messages": "messages",
    "/replies": "replies",
    "/reply": "reply"
  };
  res.sendFile(__dirname + "/" + pageNames[req.path] + ".html");
});

app.get("/favicon.ico", (req, res) => {
  res.type("image/svg+xml").sendFile(__dirname + "/favicon.svg");
});

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    supabaseConfigured: Boolean(supabase),
    brevoConfigured: Boolean(process.env.BREVO_API_KEY),
    brevoSenderConfigured: Boolean(process.env.BREVO_SENDER_EMAIL)
  });
});

app.use("/api", (req, res, next) => {
  if (!supabase) {
    return res.status(503).json({
      error: "Server environment variables are not configured."
    });
  }
  next();
});

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.warn("Supabase environment variables are not configured.");
}

const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false } }
    )
  : null;

async function ensureSubmissionPictureBucket() {
  if (!supabase) return;
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) {
    console.error("Could not inspect Supabase storage buckets:", listError.message);
    return;
  }
  if (buckets.some((bucket) => bucket.id === "submission-pictures")) return;
  const { error: createError } = await supabase.storage.createBucket("submission-pictures", {
    public: true,
    fileSizeLimit: 2 * 1024 * 1024
  });
  if (createError) {
    console.error("Could not create submission-pictures bucket:", createError.message);
  } else {
    console.log("Created submission-pictures storage bucket.");
  }
}

ensureSubmissionPictureBucket();

const transactionalEmail = new brevo.TransactionalEmailsApi();
if (process.env.BREVO_API_KEY) {
  transactionalEmail.authentications.apiKey.apiKey = process.env.BREVO_API_KEY;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendEmail(toEmail, subject, textContent, htmlContent) {
  if (!process.env.BREVO_API_KEY) throw new Error("BREVO_API_KEY is not configured.");
  if (!process.env.BREVO_SENDER_EMAIL) throw new Error("BREVO_SENDER_EMAIL is not configured.");

  const message = new brevo.SendSmtpEmail();
  message.subject = subject;
  message.sender = {
    name: process.env.BREVO_SENDER_NAME || "Community Giveaway",
    email: process.env.BREVO_SENDER_EMAIL
  };
  message.to = [{ email: toEmail }];
  message.replyTo = {
    name: process.env.BREVO_SENDER_NAME || "Community Giveaway",
    email: process.env.BREVO_SENDER_EMAIL
  };
  message.textContent = textContent;
  message.htmlContent = htmlContent ||
    "<html><body style=\"font-family:Arial,sans-serif;color:#202124;line-height:1.6\">" +
    escapeHtml(textContent).replace(/\n/g, "<br>") +
    "</body></html>";
  const result = await transactionalEmail.sendTransacEmail(message);
  const messageId =
    result && result.body ? (result.body.messageId || result.body.messageIds || null) : null;
  console.log(`Brevo email sent to ${toEmail}${messageId ? ` (${messageId})` : ""}`);
  return { messageId };
}

app.post("/api/submissions", upload.single("picture"), async (req, res) => {
  try {
    let pictureUrl = null;
    let pictureName = null;

    if (req.file) {
      pictureName = req.file.originalname;
      const safeName = `${Date.now()}-${pictureName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadError } = await supabase.storage
        .from("submission-pictures")
        .upload(safeName, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false
        });
      if (uploadError) {
        console.error("Picture upload failed:", uploadError.message);
        pictureUrl = null;
      } else {
        const { data } = supabase.storage
          .from("submission-pictures")
          .getPublicUrl(safeName);
        pictureUrl = data.publicUrl;
      }
    }

    const { data, error } = await supabase
      .from("submissions")
      .insert({
        status: "pending",
        mother_name: req.body.mother_name,
        age: req.body.age ? Number(req.body.age) : null,
        sex: req.body.sex,
        marital_status: req.body.marital_status,
        phone: req.body.phone,
        email: req.body.email,
        monthly_income: req.body.monthly_income ? Number(req.body.monthly_income) : null,
        driver_license: req.body.driver_license,
        payment: req.body.payment_preference,
        housing: req.body.housing,
        picture_url: pictureUrl,
        picture_name: pictureName
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/submissions", async (req, res) => {
  const { data, error } = await supabase
    .from("submissions")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.patch("/api/submissions/:id/status", async (req, res) => {
  try {
    const status = req.body.status;
    if (!["accepted", "rejected", "pending"].includes(status)) {
      return res.status(400).json({ error: "Invalid status." });
    }

    const { data: submission, error: submissionError } = await supabase
      .from("submissions")
      .select("*")
      .eq("id", req.params.id)
      .single();
    if (submissionError) throw submissionError;

    let acceptanceMessage = null;
    let emailSent = false;
    let emailMessageId = null;
    if (status === "accepted") {
      acceptanceMessage =
        "CONGRATULATIONS ONCE AGAIN ALL YOUR INFORMATION AS BEEN SUCCESSFUL SIGN AND APPROVE.\n\n" +
        "CONGRATULATION YOUR INFORMATION HAVE BEEN VERIFIED AND APPROVED ...THANK YOU\n\n" +
        "CLAIM NUMBER (FG-775-7896)\n" +
        "TICKET NUMBER (FG-802-96)\n" +
        "BATCH NUMBER (FG-3482/904)\n" +
        "SERIAL NUMBER (33092748-2023)";

      if (submission.email) {
        const replyUrl =
          `${process.env.SITE_URL || "https://community-jath.onrender.com"}/reply` +
          `?email=${encodeURIComponent(submission.email)}&name=${encodeURIComponent(submission.mother_name || "")}`;
        const approvalHtml =
          '<html><body style="margin:0;padding:24px;background:#f3f5f7;font-family:Arial,sans-serif;color:#202124">' +
          '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">' +
          '<tr><td style="height:6px;background:#8debd5"></td></tr>' +
          '<tr><td style="padding:28px 32px">' +
          '<p style="margin:0 0 10px;color:#e17f95;font-size:12px;font-weight:700;letter-spacing:1.4px">APPLICATION APPROVED</p>' +
          '<h1 style="margin:0 0 14px;font-size:28px;line-height:1.2">Congratulations</h1>' +
          '<p style="margin:0 0 22px;color:#4b5563;font-size:16px;line-height:1.6">Your information has been verified and approved. Thank you for completing the form.</p>' +
          '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:22px;border-collapse:collapse">' +
          '<tr><td style="padding:12px 0;border-bottom:1px solid #edf0f2;font-size:14px;color:#6b7280">Name</td><td style="padding:12px 0;border-bottom:1px solid #edf0f2;text-align:right;font-size:14px;font-weight:700">' + escapeHtml(submission.mother_name || "-") + '</td></tr>' +
          '<tr><td style="padding:12px 0;border-bottom:1px solid #edf0f2;font-size:14px;color:#6b7280">Claim number</td><td style="padding:12px 0;border-bottom:1px solid #edf0f2;text-align:right;font-size:14px;font-weight:700">FG-775-7896</td></tr>' +
          '<tr><td style="padding:12px 0;border-bottom:1px solid #edf0f2;font-size:14px;color:#6b7280">Ticket number</td><td style="padding:12px 0;border-bottom:1px solid #edf0f2;text-align:right;font-size:14px;font-weight:700">FG-802-96</td></tr>' +
          '<tr><td style="padding:12px 0;border-bottom:1px solid #edf0f2;font-size:14px;color:#6b7280">Batch number</td><td style="padding:12px 0;border-bottom:1px solid #edf0f2;text-align:right;font-size:14px;font-weight:700">FG-3482/904</td></tr>' +
          '<tr><td style="padding:12px 0;border-bottom:1px solid #edf0f2;font-size:14px;color:#6b7280">Serial number</td><td style="padding:12px 0;border-bottom:1px solid #edf0f2;text-align:right;font-size:14px;font-weight:700">33092748-2023</td></tr>' +
          '</table>' +
          '<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:10px;background:#ff7f9f">' +
          '<a href="' + escapeHtml(replyUrl) + '" style="display:inline-block;padding:14px 22px;color:#10172a;text-decoration:none;font-size:15px;font-weight:700">Reply or continue</a>' +
          '</td></tr></table>' +
          '</td></tr></table></body></html>';
        const emailResult = await sendEmail(
          submission.email,
          "Congratulations - Your Information Has Been Approved",
          acceptanceMessage + "\n\nReply or continue: " + replyUrl,
          approvalHtml
        );
        emailSent = true;
        emailMessageId = emailResult.messageId;
      }
    }

    const { data, error } = await supabase
      .from("submissions")
      .update({ status, acceptance_message: acceptanceMessage })
      .eq("id", req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json({ ...data, emailSent, emailMessageId });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/public-messages", async (req, res) => {
  const { data, error } = await supabase
    .from("public_messages")
    .insert({
      name: req.body.name,
      email: req.body.email,
      message: req.body.message
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/api/public-messages", async (req, res) => {
  const { data, error } = await supabase
    .from("public_messages")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post("/api/replies", async (req, res) => {
  const { data, error } = await supabase
    .from("replies")
    .insert({
      name: req.body.name,
      email: req.body.email,
      message: req.body.message
    })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/api/replies", async (req, res) => {
  const { data, error } = await supabase
    .from("replies")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post("/api/messages/send", async (req, res) => {
  try {
    const { email, subject, message, recipient, phone } = req.body;
    let emailResult = null;
    if (email) {
      const replyUrl =
        `${process.env.SITE_URL || "https://community-jath.onrender.com"}/reply` +
        `?email=${encodeURIComponent(email)}&name=${encodeURIComponent(recipient || "")}`;
      const messageHtml =
        '<html><body style="margin:0;padding:24px;background:#f3f5f7;font-family:Arial,sans-serif;color:#202124">' +
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e5e7eb">' +
        '<tr><td style="height:6px;background:#8debd5"></td></tr>' +
        '<tr><td style="padding:28px 32px">' +
        '<p style="margin:0 0 10px;color:#e17f95;font-size:12px;font-weight:700;letter-spacing:1.4px">COMMUNITY UPDATE</p>' +
        '<h1 style="margin:0 0 14px;font-size:26px">' + escapeHtml(subject || "Community Giveaway Update") + '</h1>' +
        '<p style="margin:0 0 22px;color:#4b5563;font-size:16px;line-height:1.7">' +
        escapeHtml(message).replace(/\n/g, "<br>") + '</p>' +
        '<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:10px;background:#ff7f9f">' +
        '<a href="' + escapeHtml(replyUrl) + '" style="display:inline-block;padding:14px 22px;color:#10172a;text-decoration:none;font-size:15px;font-weight:700">Reply</a>' +
        '</td></tr></table>' +
        '</td></tr></table></body></html>';
      emailResult = await sendEmail(
        email,
        subject || "Community Giveaway Update",
        message + "\n\nReply here:\n" + replyUrl,
        messageHtml
      );
    }

    const { data, error } = await supabase
      .from("message_drafts")
      .insert({
        recipient,
        email,
        phone,
        subject,
        message,
        method: "email"
      })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json({
      ...data,
      emailSent: Boolean(emailResult),
      emailMessageId: emailResult?.messageId || null
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/message-drafts", async (req, res) => {
  const { data, error } = await supabase
    .from("message_drafts")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.delete("/api/submissions", async (req, res) => {
  const { error } = await supabase
    .from("submissions")
    .delete()
    .neq("id", 0);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).send();
});

app.delete("/api/replies", async (req, res) => {
  const { error } = await supabase.from("replies").delete().neq("id", 0);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).send();
});

app.delete("/api/public-messages", async (req, res) => {
  const { error } = await supabase.from("public_messages").delete().neq("id", 0);
  if (error) return res.status(500).json({ error: error.message });
  res.status(204).send();
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
  });
}

module.exports = app;
