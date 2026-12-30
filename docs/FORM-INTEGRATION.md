# Rehomeo quote integration

The static site posts to Rehomeo’s dedicated Google Apps Script web app:

`https://script.google.com/macros/s/AKfycbwj_Z8xyMb80sv1VJCthS5O7OIlg69rxc4N87tSWMcP2QsJSSBhqILqAkfMOvdWVUu4Qg/exec`

The browser posts JSON as `text/plain;charset=utf-8` with `type: "form"`, contact information, the requested service, the collection details in `message`, and source and privacy metadata. The endpoint stores the quote in the Rehomeo spreadsheet and sends a notification to the configured inbox. If the email fails, the saved quote remains available in the spreadsheet with its email status.

The browser uses readable CORS responses and confirms delivery to the intake system only after an HTTP success and a JSON response with `ok: true`. The separate `emailSent` flag reports whether the notification was sent. An unclear response does not trigger an automatic retry.

The optional Node adapter uses the same endpoint through its existing environment settings. No endpoint secret or server is required for the static site. Unit and browser tests mock delivery.

## Photo rollout

Merging to main publishes the static site. Keep the PR unmerged until staging passes. The script is based on the saved Rehomeo quote handler. Compare it with the editor copy first and preserve any independent customizations and the existing notification address. Only the static form implements the photo protocol. Legacy form submissions still work without Drive.

### Configure a separate version

1. Sign in as the owner of the restricted spreadsheet and upload folder. Open the existing Rehomeo Apps Script project (for a bound script, open the sheet and choose Extensions → Apps Script). In Deploy → Manage deployments identify the web app matching the production URL above. Record its deployment ID and version. Back up the editor source and existing trigger settings. Leave this deployment untouched. If the production project has unrelated handlers, use a separate script project for staging.
2. For isolated testing use an empty private spreadsheet with a tab named `Quote Requests`. Copy **only** the production header A1:K1 into it. Use a separate unshared My Drive folder named `Rehomeo – Customer Uploads` for staging. Do not copy customer rows. Use a new standalone Apps Script project at [script.google.com](https://script.google.com/home) for these staging properties so they never affect production.
3. Replace the starter Code.gs with the [complete script](../apps-script/Rehomeo.gs). Save. In Project Settings → Script properties → Add script property set `SPREADSHEET_ID` to the test sheet ID between /d/ and /edit, `UPLOAD_FOLDER_ID` to the staging folder ID after /folders/, and `REHOMEO_INBOX` to a monitored test inbox. Use IDs only. Keep these settings out of Git. Use the V8 runtime.
4. In Editor select `checkRehomeoSetup` → Run. Authorize the requested access as the owner. Check the execution log, column L (`Photo folder`) and the single daily `cleanupPhotos` trigger under Triggers. The script checks K1 and refuses a conflicting column L. Never grant public Drive access. A restricted folder link works only for the owner.
5. Deploy → New deployment → Select type → Web app. Execute as **Me**, access **Anyone** for the anonymous form. Deploy and copy the new /exec URL. Only the submission handler is public. If anonymous web apps are disabled by the account, stop the rollout.

### Exercise the staging endpoint

Use Node 24 in a clean checkout of this branch. Replace the URL argument with the new staging URL. The helper rejects the production URL, verifies the photo service and updates only the local build.

```sh
npm ci
npm run build
node scripts/stage-photos.mjs 'https://script.google.com/macros/s/STAGING_DEPLOYMENT_ID/exec'
npm run serve
```

Open [the local form](http://localhost:4321/en/request-a-quote/). Confirm the staging deployment ID in the built QuoteForm JS before using synthetic data. Never publish this local dist. Test both services and all languages. Use a unique test description for each run.

- Submit without files. Expect the existing 11 cells, empty L and usual notification.
- Submit one JPEG, then a mix of PNG, WEBP, large JPEG and iPhone HEIC. Test a physical phone camera and gallery, removal, desktop drop, 20 files, a 21st file, a PDF and a file over 20 MB. Check orientation and readable furniture detail.
- Check B against the Zurich date and RH reference in the folder name. Open L as owner. Count the JPEGs, verify GPS is absent and check restricted sharing on both folder and file. Open both links signed out and confirm access is denied. Match the notification reference, link and count. K should be Sent. Check the actual inbox separately.
- Throttle the network and interrupt a photo before final submission. No row should be appended. Reconnect and resend the unchanged request in the same tab. Expect exactly one row, folder and notification. Monitor Apps Script Executions for exceptions. Verify the daily trigger and monitor cleanup failures. Archive the staging web deployment after testing.

### Promote and roll back

1. After staging passes, use the production project with the same tested code, replacing the old quote handler once. Set the three properties to the production sheet ID, the dedicated private production folder ID and the original notification inbox. Save, run `checkRehomeoSetup` and check the trigger and L1. Confirm that only the intended A–K headers are present before setup.
2. Deploy → Manage deployments → select the **existing** production web app → Edit → Version → New version → Deploy. The /exec URL stays the same. Check that GET now returns `{"ok":true,"service":"rehomeo-quotes","photos":1}`. Run a labelled synthetic smoke test with the owner’s inbox before merging. Rebuild from clean source for production. The GitHub Pages workflow builds from main.
3. If needed, revert the frontend first, then edit the same deployment back to its recorded version. Keep column L, script properties, uploaded folders and the cleanup trigger. Never delete a saved quote on a mail error. Check Pending and Email failed rows manually.

### Send notifications from another address

By default notifications come from the Google account that owns the script. To use another address, it must first be a confirmed "Send mail as" address in that Gmail account.

1. In Apps Script, replace the code with the [complete script](../apps-script/Rehomeo.gs) and save. In Project Settings → Script properties add `REHOMEO_SENDER` with the address. Keep it out of Git.
2. Run `checkRehomeoSetup` and accept the new Gmail permission. It stops with an error if the address is not confirmed in Gmail.
3. Deploy → Manage deployments → existing web app → Edit → New version → Deploy. Remove the property to go back to the account's own address.

### Limits and data lifecycle

Only compressed JPEGs reach Apps Script. The browser accepts 20 originals of up to 20 MB each, rescales to at most 2048 px on the longest edge and caps each output at 600,000 bytes. The script checks baseline JPEG structure and dimensions and strips application and comment segments. It does not fully decode JPEG pixels. Photos are uploaded one at a time with a UUID, fixed count and index. The server checks hashes on retries under a script lock. It accepts a photo quote only after verifying all slots. No photo or Drive URL is returned to visitors. Photos remain in page memory until success or navigation. An unchanged retry reuses the same request ID. Editing the request or starting a fresh session can create a separate request.

The deployment permits 100 newly stored photos per Zurich day (up to 60 MB). This shared limit can be exhausted by anonymous users. Monitor quotas, storage and execution failures. The daily job moves tracked incomplete folders to trash after 24 hours and submitted folders after 30 days. Trash remains recoverable until permanent deletion. The script leaves the sheet and email history intact. Review these defaults and the remaining operator details in the draft privacy notice before launch.
