import "./lib/captureRecovery"; // keep first: remembers a password-reset link before Supabase clears it
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { registerServiceWorker, reloadOnStaleChunk } from "./lib/pwa";

reloadOnStaleChunk();
registerServiceWorker();

createRoot(document.getElementById("root")!).render(<App />);
