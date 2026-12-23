import { prisma } from "./prisma.js";

export async function updateTripFeasible(
  tripId: string,
  feasible: boolean,
): Promise<void> {
  await prisma.trip.update({
    where: { id: tripId },
    data: { feasible },
  });
}
