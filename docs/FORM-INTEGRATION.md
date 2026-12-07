# Rehomeo quote integration

The static site posts to Rehomeo’s dedicated Google Apps Script web app:

`https://script.google.com/macros/s/AKfycbwj_Z8xyMb80sv1VJCthS5O7OIlg69rxc4N87tSWMcP2QsJSSBhqILqAkfMOvdWVUu4Qg/exec`

The browser posts JSON as `text/plain;charset=utf-8` with `type: "form"`, contact information, the requested service, the collection details in `message`, and source and privacy metadata. The endpoint stores the quote in the Rehomeo spreadsheet and sends a notification to the configured inbox. If the email fails, the saved quote remains available in the spreadsheet with its email status.

The browser uses readable CORS responses and confirms delivery to the intake system only after an HTTP success and a JSON response with `ok: true`. The separate `emailSent` flag reports whether the notification was sent. An unclear response does not trigger an automatic retry.

The optional Node adapter uses the same endpoint through its existing environment settings. No endpoint secret or server is required for the static site. Unit and browser tests mock delivery.
