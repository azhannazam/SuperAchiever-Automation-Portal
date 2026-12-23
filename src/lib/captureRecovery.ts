// Side-effect module: must be the FIRST import in main.tsx (runs before the Supabase
// client reads and clears the reset link from the URL).
import { captureRecoveryFromUrl } from "./recovery";

captureRecoveryFromUrl();
