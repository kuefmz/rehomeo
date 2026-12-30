const config = PropertiesService.getScriptProperties();
const SPREADSHEET_ID = config.getProperty("SPREADSHEET_ID");
const QUOTE_TAB = "Quote Requests";
const REHOMEO_INBOX = config.getProperty("REHOMEO_INBOX") || "";
// Optional "Send mail as" address of the script owner's Gmail account.
const REHOMEO_SENDER = (config.getProperty("REHOMEO_SENDER") || "").trim();
const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const EMAIL_STATUS_COLUMN = 11;

// Run once in the editor to verify the spreadsheet, inbox setting and permissions.
function checkRehomeoSetup() {
  const sheet = quoteSheet_();
  root_();
  if (sheet.getLastColumn() === 11)
    sheet.getRange(1, 12).setValue("Photo folder");
  check_(sheet.getRange(1, 12).getValue() === "Photo folder");
  if (
    !ScriptApp.getProjectTriggers().some(
      (t) => t.getHandlerFunction() === "cleanupPhotos",
    )
  )
    ScriptApp.newTrigger("cleanupPhotos").timeBased().everyDays(1).create();
  notificationInbox_();
  MailApp.getRemainingDailyQuota();
  if (REHOMEO_SENDER && !GmailApp.getAliases().includes(REHOMEO_SENDER))
    throw new Error(
      "REHOMEO_SENDER is not a confirmed Send mail as address in Gmail.",
    );
  console.log("Rehomeo spreadsheet and email settings are ready.");
}

function doGet() {
  return json_({ ok: true, service: "rehomeo-quotes", photos: 1 });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (typeof raw !== "string" || raw.length > 801000) {
      return json_({ ok: false, error: "invalid-request" });
    }

    const body = JSON.parse(raw);
    if (body.type === "photo") return upload_(body);
    check_(raw.length <= 32000);
    const photos = body.type === "photo-quote";
    if (photos) validateId_(body);
    const metadata = body && body.metadata;
    if (
      !metadata ||
      (!photos && body.type !== "form") ||
      metadata.source !== "rehomeo.ch" ||
      metadata.inquiryIntent !== "quote-request" ||
      metadata.privacyPolicyAccepted !== true
    ) {
      return json_({ ok: false, error: "invalid-request" });
    }

    const name = text_(body.name, 120);
    const email = text_(body.email, 254);
    const phone = text_(body.phone, 80);
    const service = text_(body.need, 200);
    const details = text_(body.message, 10000);
    if (!name || !EMAIL_PATTERN.test(email) || !service || !details) {
      return json_({ ok: false, error: "missing-or-invalid-details" });
    }

    const recipient = notificationInbox_();
    const sheet = quoteSheet_();
    const reference = "RH-" + (photos ? body.requestId : Utilities.getUuid());
    const row = [
      new Date(),
      reference,
      name,
      email,
      phone,
      service,
      details,
      text_(metadata.language, 16),
      text_(metadata.pageUrl, 500),
      text_(metadata.privacyPolicyVersion, 120),
      "Pending",
    ];
    let notification = [
      "New Rehomeo quote request",
      "",
      "Reference: " + reference,
      "Name: " + name,
      "Email: " + email,
      ...(phone ? ["Phone: " + phone] : []),
      "Service: " + service,
      "",
      details,
    ].join("\n");

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (photos) {
        check_(sheet.getRange(1, 12).getValue() === "Photo folder");
        const folder = staging_(root_(), body, false);
        const previous = find_(sheet, reference);
        if (previous) {
          const values = sheet
            .getRange(previous.getRow(), 1, 1, 12)
            .getValues()[0];
          check_(
            values[11] === folder.getUrl() &&
              values[3] === sheetValue_(email) &&
              values[6] === sheetValue_(details),
          );
          return json_({
            ok: true,
            reference,
            photoCount: body.total,
            emailSent: values[10] === "Sent",
          });
        }
        const files = folder.getFiles();
        const slots = new Set();
        while (files.hasNext()) {
          const file = files.next();
          private_(file);
          const match = /^(\d+)-[a-f0-9]{64}\.jpg$/.exec(file.getName());
          check_(
            match &&
              +match[1] < body.total &&
              !slots.has(+match[1]) &&
              file.getSize() > 0,
          );
          slots.add(+match[1]);
        }
        check_(slots.size === body.total);
        row.push(folder.getUrl());
        notification +=
          "\n\nPhotos: " + body.total + "\nPrivate folder: " + folder.getUrl();
        folder.setName(day_(row[0]) + " " + reference);
      }
      sheet.appendRow(row.map(sheetValue_));
      const status = sheet.getRange(sheet.getLastRow(), EMAIL_STATUS_COLUMN);
      SpreadsheetApp.flush();

      let emailSent = false;
      try {
        const subject = "Rehomeo quote request — " + reference;
        const options = { replyTo: email, name: "Rehomeo" };
        // MailApp cannot change the sender, so an alias needs GmailApp.
        if (REHOMEO_SENDER)
          GmailApp.sendEmail(recipient, subject, notification, {
            ...options,
            from: REHOMEO_SENDER,
          });
        else
          MailApp.sendEmail({
            to: recipient,
            subject,
            body: notification,
            ...options,
          });
        emailSent = true;
      } catch (error) {
        console.error("Rehomeo notification failed for " + reference);
      }

      // An email failure must not prompt the visitor to resubmit a saved quote.
      try {
        status.setValue(emailSent ? "Sent" : "Email failed");
        SpreadsheetApp.flush();
      } catch (error) {
        console.error(
          "Rehomeo email status could not be updated for " + reference,
        );
      }
      return json_({
        ok: true,
        reference: reference,
        emailSent: emailSent,
        photoCount: photos ? body.total : undefined,
      });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error("Rehomeo quote could not be accepted.");
    return json_({ ok: false, error: "submission-failed" });
  }
}

function notificationInbox_() {
  const recipient = REHOMEO_INBOX.trim();
  if (!EMAIL_PATTERN.test(recipient)) {
    throw new Error(
      "Set REHOMEO_INBOX to the address that should receive quotes.",
    );
  }
  return recipient;
}

function quoteSheet_() {
  const sheet =
    SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(QUOTE_TAB);
  if (
    !sheet ||
    sheet.getRange(1, EMAIL_STATUS_COLUMN).getValue() !== "Email status"
  ) {
    throw new Error(
      "The Quote Requests tab or Email status header is missing.",
    );
  }
  return sheet;
}

function text_(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function sheetValue_(value) {
  // Store posted text as literal data, including phone numbers and formula-like input.
  return typeof value === "string" && /^[=+\-@]/.test(value)
    ? "'" + value
    : value;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function check_(condition) {
  if (!condition) throw Error("Upload validation failed");
}
function day_(date) {
  return Utilities.formatDate(date, "Europe/Zurich", "yyyy-MM-dd");
}
function private_(item) {
  check_(
    item.getSharingAccess() === DriveApp.Access.PRIVATE &&
      !item.getEditors().length &&
      !item.getViewers().length &&
      !item.isTrashed(),
  );
  return item;
}
function root_() {
  const folder = private_(
    DriveApp.getFolderById(config.getProperty("UPLOAD_FOLDER_ID")),
  );
  check_(folder.getName() === "Rehomeo – Customer Uploads");
  return folder;
}
function validateId_(b) {
  check_(
    typeof b.requestId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        b.requestId,
      ),
  );
  check_(Number.isInteger(b.total) && b.total >= 1 && b.total <= 20);
}
function find_(sheet, reference) {
  return sheet
    .getRange("B:B")
    .createTextFinder(reference)
    .matchEntireCell(true)
    .findNext();
}
function staging_(root, b, create) {
  const key = "RH-" + b.requestId;
  const id = config.getProperty(key);
  let folder;
  if (id) {
    folder = private_(DriveApp.getFolderById(id));
    check_(
      folder.getParents().next().getId() === root.getId() &&
        folder.getDescription() === String(b.total),
    );
  } else {
    check_(create && b.index === 0);
    folder = root.createFolder("Pending " + key);
    folder.setDescription(String(b.total));
    config.setProperty(key, folder.getId());
  }
  return private_(folder);
}

// Accept only bounded baseline JPEG scans from the canvas. Discard APP and comment
// segments (including GPS/EXIF) and reject trailing data or secondary images.
function jpeg_(data) {
  check_(
    typeof data === "string" &&
      data.length <= 800000 &&
      data.length % 4 === 0 &&
      !/[^A-Za-z0-9+/=]/.test(data),
  );
  const bytes = Utilities.base64Decode(data);
  const u = (i) => bytes[i] & 255;
  const word = (i) => u(i) * 256 + u(i + 1);
  const n = bytes.length;
  check_(
    n >= 100 && n <= 600000 && word(0) === 0xffd8 && word(n - 2) === 0xffd9,
  );
  let out = bytes.slice(0, 2),
    frame = false,
    quant = false,
    huffman = false;
  for (let i = 2; i < n - 2;) {
    check_(u(i) === 255);
    const marker = u(i + 1),
      length = word(i + 2),
      end = i + 2 + length;
    check_(length >= 2 && end <= n - 2);
    if (marker === 0xda) {
      check_(
        frame && quant && huffman && length === 6 + 2 * u(i + 4) && end < n - 2,
      );
      for (let j = end; j < n - 2; j++) if (u(j) === 255) check_(u(++j) === 0);
      return out.concat(bytes.slice(i));
    }
    if (marker === 0xc0) {
      check_(!frame && u(i + 4) === 8 && length === 8 + 3 * u(i + 9));
      for (const d of [word(i + 5), word(i + 7)]) check_(d > 0 && d <= 2048);
      frame = true;
    } else if (marker === 0xdb) quant = true;
    else if (marker === 0xc4) huffman = true;
    else {
      check_(marker === 0xfe || (marker >= 0xe0 && marker <= 0xef));
      i = end;
      continue;
    }
    out = out.concat(bytes.slice(i, end));
    i = end;
  }
  throw Error("Missing scan");
}
function upload_(b) {
  validateId_(b);
  check_(Number.isInteger(b.index) && b.index >= 0 && b.index < b.total);
  const bytes = jpeg_(b.data);
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    .map((v) => ("0" + (v & 255).toString(16)).slice(-2))
    .join("");
  const name = b.index + "-" + hash + ".jpg";
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const reference = "RH-" + b.requestId;
    const saved = find_(quoteSheet_(), reference);
    const today = day_(new Date());
    const used =
      config.getProperty("quotaDay") === today
        ? Number(config.getProperty("quotaCount"))
        : 0;
    if (!config.getProperty(reference)) check_(!saved && used < 100);
    const folder = staging_(root_(), b, !saved);
    const files = folder.getFiles();
    let found = false;
    while (files.hasNext()) {
      const file = files.next();
      if (file.getName().startsWith(b.index + "-")) {
        check_(
          private_(file).getName() === name && file.getSize() === bytes.length,
        );
        found = true;
      }
    }
    if (!found) {
      check_(!saved && used < 100);
      config.setProperties({ quotaDay: today, quotaCount: String(used + 1) });
      const file = private_(
        folder.createFile(Utilities.newBlob(bytes, "image/jpeg", name)),
      );
      check_(file.getSize() === bytes.length);
    }
    return json_({ ok: true, index: b.index, reference });
  } finally {
    lock.releaseLock();
  }
}

// Restrict cleanup to tracked, direct children of this deployment's private root.
function cleanupPhotos() {
  const root = root_(),
    sheet = quoteSheet_();
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const folder = folders.next();
    const match = /^(?:Pending|\d{4}-\d{2}-\d{2}) (RH-[a-f0-9-]{36})$/.exec(
      folder.getName(),
    );
    if (!match || Date.now() - folder.getDateCreated().getTime() < 86400000)
      continue;
    const key = match[1];
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (config.getProperty(key) !== folder.getId()) continue;
      const row = find_(sheet, key);
      if (
        row &&
        Date.now() - sheet.getRange(row.getRow(), 1).getValue().getTime() <
          30 * 86400000
      )
        continue;
      folder.setTrashed(true);
      config.deleteProperty(key);
    } finally {
      lock.releaseLock();
    }
  }
}
