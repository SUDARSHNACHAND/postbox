import { createApp } from "./app.js";
import { getStore } from "./storage.js";

const PORT = Number(process.env.PORT || 3001);
const app = createApp();

getStore()
  .init()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Post Box server listening on http://localhost:${PORT} (storage: ${getStore().kind})`);
      if (!process.env.DATABASE_URL) {
        console.log("Local mode: using persistent server/data/store.json (starts 100% empty).");
      }
      if (!process.env.ADMIN_PASSWORD) {
        console.log("Default Admin Password (first run): postbox2027");
      }
    });
  })
  .catch((err) => {
    console.error("Failed to initialize storage:", err);
    process.exit(1);
  });
