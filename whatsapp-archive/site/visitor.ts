/** Set by Sites after sign-in. Absent for anyone who is not signed in. */
const EMAIL_HEADER = 'oai-authenticated-user-email';

const emailOf = (request: Request) =>
  request.headers.get(EMAIL_HEADER)?.trim().toLowerCase() ?? '';

export const isSignedIn = (request: Request) => emailOf(request) !== '';

/** `uploaderEmails` is a comma-separated list. Empty means nobody. */
export function canImport(request: Request, uploaderEmails: string): boolean {
  const email = emailOf(request);
  return (
    email !== '' &&
    uploaderEmails
      .split(',')
      .some((allowed) => allowed.trim().toLowerCase() === email)
  );
}
