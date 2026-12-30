import vm from "node:vm";
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";

function iterator<T>(items: T[]) {
  let i = 0;
  return { hasNext: () => i < items.length, next: () => items[i++] };
}
export function google(extra: Record<string, string> = {}) {
  const props: Record<string, string> = {
    ...extra,
    UPLOAD_FOLDER_ID: "root",
    REHOMEO_INBOX: "admin@example.invalid",
  };
  const rows: unknown[][] = [
    Array(10).fill("").concat("Email status", "Photo folder"),
  ];
  const mail: { body: string; from?: string; replyTo?: string }[] = [];
  const files: { getName: () => string; bytes: number[] }[] = [];
  const sheet = {
    appendRow: (r: unknown[]) => rows.push(r),
    getLastRow: () => rows.length,
    getRange: (row: number, col: number) => ({
      getValue: () => rows[row - 1][col - 1],
      getValues: () => [rows[row - 1]],
      setValue: (v: string) => (rows[row - 1][col - 1] = v),
      createTextFinder: (ref: string) => ({
        matchEntireCell: () => ({
          findNext: () => {
            const i = rows.findIndex((r) => r[1] === ref);
            return i < 0 ? null : { getRow: () => i + 1 };
          },
        }),
      }),
    }),
  };
  const access = {
    getSharingAccess: () => "private",
    getEditors: () => [],
    getViewers: () => [],
    isTrashed: () => false,
  };
  let description = "",
    name = "";
  let trashed = false;
  const folder = {
    ...access,
    getId: () => "folder",
    getParents: () => iterator([{ getId: () => "root" }]),
    getFiles: () => iterator(files),
    setDescription: (s: string) => (description = s),
    getDescription: () => description,
    getUrl: () => "https://drive.example/private",
    setName: (n: string) => (name = n),
    getName: () => name,
    getDateCreated: () => new Date(0),
    setTrashed: (value: boolean) => (trashed = value),
    createFile: (f: { name: string; bytes: number[] }) => {
      const file = {
        ...access,
        getName: () => f.name,
        getSize: () => f.bytes.length,
        bytes: f.bytes,
      };
      files.push(file);
      return file;
    },
  };
  const root = {
    ...access,
    getName: () => "Rehomeo – Customer Uploads",
    getId: () => "root",
    createFolder: (n: string) => {
      name = n;
      return folder;
    },
    getFolders: () => iterator([folder]),
  };
  const ctx = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        deleteProperty: (k: string) => delete props[k],
        getProperty: (k: string) => props[k],
        setProperty: (k: string, v: string) => (props[k] = v),
        setProperties: (obj: object) => Object.assign(props, obj),
      }),
    },
    Utilities: {
      formatDate: () => "2026-12-14",
      getUuid: randomUUID,
      base64Decode: (s: string) =>
        Array.from(new Int8Array(Buffer.from(s, "base64"))),
      DigestAlgorithm: { SHA_256: "sha256" },
      computeDigest: (a: string, b: number[]) =>
        Array.from(createHash(a).update(Buffer.from(b)).digest()),
      newBlob: (bytes: number[], _: string, name: string) => ({ bytes, name }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    DriveApp: {
      Access: { PRIVATE: "private" },
      getFolderById: (id: string) => (id === "root" ? root : folder),
    },
    SpreadsheetApp: {
      openById: () => ({ getSheetByName: () => sheet }),
      flush() {},
    },
    MailApp: { sendEmail: (m: { body: string }) => mail.push(m) },
    GmailApp: {
      sendEmail: (to: string, subject: string, body: string, o: object) =>
        mail.push({ body, ...o }),
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (s: string) => ({ setMimeType: () => JSON.parse(s) }),
    },
  });
  vm.runInContext(fs.readFileSync("apps-script/Rehomeo.gs", "utf8"), ctx);
  return {
    rows,
    files,
    mail,
    root,
    props,
    cleanup: () => {
      ctx.cleanupPhotos();
      return trashed;
    },
    post: (body: object) =>
      ctx.doPost({ postData: { contents: JSON.stringify(body) } }),
  };
}
