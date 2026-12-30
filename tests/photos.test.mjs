import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { google } from "./google.ts";
const data = readFileSync("tests/fixtures/metadata.jpg", "base64");
const id = randomUUID();
const upload = { type: "photo", requestId: id, total: 1, index: 0, data };
const quote = {
  type: "photo-quote",
  requestId: id,
  total: 1,
  name: "Test",
  email: "test@example.invalid",
  need: "Clearance",
  message: "Table",
  metadata: {
    source: "rehomeo.ch",
    inquiryIntent: "quote-request",
    privacyPolicyAccepted: true,
  },
};
test("legacy delivery needs no Drive and keeps the original 11 cells", () => {
  const g = google();
  g.root.getSharingAccess = () => "public";
  assert.ok(g.post({ ...quote, type: "form" }).ok);
  assert.equal(g.rows[1].length, 11);
  assert.equal(g.files.length, 0);
  assert.equal(g.mail.length, 1);
  assert.equal(g.post(upload).ok, false);
});
test("notification uses the configured sender and still replies to the customer", () => {
  const g = google({ REHOMEO_SENDER: "sender@example.invalid" });
  assert.equal(g.post({ ...quote, type: "form" }).emailSent, true);
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].from, "sender@example.invalid");
  assert.equal(g.mail[0].replyTo, quote.email);
});
test("strip EXIF, reject incomplete quotes and replay safely", () => {
  const g = google();
  assert.equal(g.post(quote).ok, false);
  assert.ok(g.post(upload).ok);
  assert.ok(g.post(upload).ok);
  assert.equal(g.files.length, 1);
  assert.equal(Buffer.from(g.files[0].bytes).includes("Exif"), false);
  assert.equal(g.post({ ...quote, total: 2 }).ok, false);
  assert.equal(g.rows.length, 1);
  assert.ok(g.post(quote).ok);
  assert.ok(g.post(quote).ok);
  assert.equal(g.rows.length, 2);
  assert.equal(g.mail.length, 1);
  assert.equal(g.cleanup(), false);
  g.rows[1][0] = new Date(Date.now() - 31 * 86400000);
  assert.ok(g.cleanup());
});
test("limits, corrupted content, private root, abandoned upload expiry", () => {
  const g = google();
  for (const bad of [
    { total: 21 },
    { index: 1 },
    { requestId: "bad" },
    { data: "A".repeat(800004) },
    { data: "AA==" },
    { data: Buffer.from("invalid").toString("base64") },
  ]) {
    assert.equal(g.post({ ...upload, ...bad }).ok, false);
  }
  g.props.quotaDay = "2026-12-14";
  g.props.quotaCount = "100";
  assert.equal(g.post(upload).ok, false);
  assert.equal(g.files.length, 0);
  g.props.quotaCount = "0";
  assert.ok(g.post(upload).ok);
  assert.ok(g.cleanup());
});
