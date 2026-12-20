import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";

export const SESSION_COOKIE_NAME = "session_id";

const sessionIdSchema = z.uuid();

declare global {
  namespace Express {
    interface Request {
      sessionId?: string;
    }
  }
}

export function readSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;

  for (const part of cookieHeader.split(";")) {
    const pair = part.trim();
    const separator = pair.indexOf("=");
    if (separator === -1) continue;
    const name = pair.slice(0, separator);
    if (name === SESSION_COOKIE_NAME) {
      return pair.slice(separator + 1);
    }
  }

  return undefined;
}

export function setSessionCookie(res: Response, sessionId: string): void {
  res.cookie(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
  });
}

export async function sessionMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const raw = readSessionCookie(req.headers.cookie);
  const parsed = sessionIdSchema.safeParse(raw);
  if (!parsed.success) {
    next();
    return;
  }

  const session = await prisma.session.findUnique({
    where: { id: parsed.data },
  });
  if (session) {
    req.sessionId = session.id;
  }

  next();
}
