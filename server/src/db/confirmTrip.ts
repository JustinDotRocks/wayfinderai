import { prisma } from "./prisma.js";

export type ConfirmTripResult =
  | "confirmed"
  | "already_confirmed"
  | "not_found"
  | "not_confirmable";

export async function confirmTripForSession(
  sessionId: string,
  tripId: string,
): Promise<ConfirmTripResult> {
  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findFirst({
      where: { id: tripId, sessionId },
    });
    if (!trip) {
      return "not_found";
    }
    if (trip.status === "confirmed") {
      return "already_confirmed";
    }
    if (trip.status !== "draft" || trip.feasible === false) {
      return "not_confirmable";
    }

    const updated = await tx.trip.updateMany({
      where: { id: tripId, sessionId, status: "draft" },
      data: { status: "confirmed" },
    });
    if (updated.count === 0) {
      const latest = await tx.trip.findFirst({
        where: { id: tripId, sessionId },
      });
      if (latest?.status === "confirmed") {
        return "already_confirmed";
      }
      return "not_confirmable";
    }

    await tx.tripEvent.create({
      data: {
        tripId,
        type: "confirmed",
        detailJson: { from: "draft" },
      },
    });
    return "confirmed";
  });
}
