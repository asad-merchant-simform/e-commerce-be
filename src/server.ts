import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { simulator } from "./modules/simulator/simulator.js";

const server = createApp().listen(env.PORT, () => {
  console.log(`API listening on :${env.PORT}`);
});

// Let the simulator flush buffered events before the process goes away.
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    setTimeout(() => process.exit(0), 3000).unref(); // don't hang on keep-alive connections
    void simulator.stop().finally(() => server.close(() => process.exit(0)));
  });
}
