import type { EvaluatedConstraint } from "../constraints/index.js";
import { prisma } from "./prisma.js";

export async function updateTripConstraintStatuses(
  tripId: string,
  evaluated: EvaluatedConstraint[],
  feasible: boolean,
): Promise<EvaluatedConstraint[]> {
  const rows = await prisma.tripConstraint.findMany({
    where: { tripId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const unused = [...rows];
  const updates: Array<{ id: string; status: EvaluatedConstraint["status"] }> =
    [];

  for (const constraint of evaluated) {
    const index = unused.findIndex(
      (row) =>
        row.type === constraint.type &&
        row.strength === constraint.strength &&
        row.valueText === constraint.valueText,
    );
    if (index === -1) {
      throw new Error("Saved constraint rows did not match the evaluated plan");
    }
    const [row] = unused.splice(index, 1);
    updates.push({ id: row!.id, status: constraint.status });
  }

  if (unused.length > 0) {
    throw new Error("Saved constraint rows did not match the evaluated plan");
  }

  await prisma.$transaction([
    ...updates.map((update) =>
      prisma.tripConstraint.update({
        where: { id: update.id },
        data: { status: update.status },
      }),
    ),
    prisma.trip.update({
      where: { id: tripId },
      data: { feasible },
    }),
  ]);

  return evaluated;
}
