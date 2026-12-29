/** Mark only this fetch call. Never inspect URLs or forward telemetry hints to the server. */
export const allowMissing = new WeakSet<RequestInit>();
