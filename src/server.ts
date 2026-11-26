import { env } from "./config/env.js";
import { createApp } from "./app.js";

createApp().listen(env.PORT, () => {
  console.log(`API listening on :${env.PORT}`);
});
