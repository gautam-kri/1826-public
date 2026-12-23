import { z } from "zod";

const day = z.iso.date();

/**
 * What a line about fun turns into, as he saw it before saying yes:
 * shared by the log route, which checks it again, and the Fun tab, which shows it.
 */
export const funPlanSchema = z.object({
  main: z
    .object({
      title: z.string().trim().min(1).max(160),
      startDay: day.nullable(),
      endDay: day.nullable(),
      description: z.string().trim().max(1000),
      existingId: z.uuid().nullable(),
    })
    .nullable(),
  away: z.boolean(),
  friendTrip: z.boolean(),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        existingId: z.uuid().nullable(),
        existingTitle: z.string().nullable(),
        doneOn: day.nullable(),
      }),
    )
    .max(25),
});

export type FunPlan = z.infer<typeof funPlanSchema>;
