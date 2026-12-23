import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { setSessionCookie } from "../middleware/session.js";

export const sessionRouter = Router();

sessionRouter.post("/api/session", async (req, res) => {
  if (req.sessionId) {
    await prisma.session.update({
      where: { id: req.sessionId },
      data: { lastSeenAt: new Date() },
    });
    setSessionCookie(res, req.sessionId);
    res.status(200).json({ status: "ok" });
    return;
  }

  const session = await prisma.session.create({ data: {} });
  setSessionCookie(res, session.id);
  res.status(200).json({ status: "ok" });
});
