import { logger, task } from "@trigger.dev/sdk";

// The first kitchen job: proves the kitchen is open and taking orders.
export const helloKitchen = task({
  id: "hello-kitchen",
  maxDuration: 60,
  run: async (payload: { name?: string }) => {
    const who = payload?.name?.trim() || "Meravo";
    logger.log("Kitchen received an order", { who });
    return { message: `Hello, ${who}! The kitchen is open.`, at: new Date().toISOString() };
  },
});
