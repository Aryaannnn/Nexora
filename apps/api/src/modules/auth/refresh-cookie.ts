import type { CookieOptions, Request, Response } from 'express';

const NAME = 'refresh_token';

/** Reads and writes the one cookie this API uses. */
export function createRefreshCookie(secure: boolean) {
  const options: CookieOptions = {
    httpOnly: true, // Scripts on the page cannot read it.
    sameSite: 'strict', // Other websites cannot make the browser send it.
    path: '/api/v1/auth', // Not sent with ordinary requests, which do not need it.
    secure, // HTTPS only. Off in development, where there is no HTTPS.
  };

  return {
    // The value contains only letters, digits, ".", "-" and "_", so needs no decoding.
    read: (req: Request): string | undefined =>
      new RegExp(`(?:^|; )${NAME}=([^;]*)`).exec(req.headers.cookie ?? '')?.[1],

    write: (res: Response, refreshToken: string, expiresAt: Date): void => {
      res.cookie(NAME, refreshToken, { ...options, expires: expiresAt });
    },

    clear: (res: Response): void => {
      res.clearCookie(NAME, options);
    },
  };
}
