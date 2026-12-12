/** An error that is safe to show to the user, with the HTTP status to send. */
export class HttpError extends Error {
  constructor(status, message, detail = '', code = '', extra = null) {
    super(message);
    this.status = status;
    this.detail = detail; // logged on the server, never sent to the browser
    this.code = code; // a short name for the failure, sent next to the message so the browser can show its own text for it
    this.extra = extra; // more fields for the browser, such as { retryAfter: seconds }
  }
}
