import "./lib/captureRecovery"; // keep first: remembers a password-reset link before Supabase clears it
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
