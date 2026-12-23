import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  build: {
    rollupOptions: {
      output: {
        // Only the libraries themselves go in these files; small shared helpers stay with
        // the code that uses them, so the first page doesn't pull in charts or animation.
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          const pkg = id.split("node_modules/").pop()!.split("/").slice(0, id.includes("node_modules/@") ? 2 : 1).join("/");
          if (["react", "react-dom", "react-router", "react-router-dom", "scheduler", "@remix-run/router", "clsx", "tailwind-merge"].includes(pkg)) return "react";
          if (pkg.startsWith("@supabase/")) return "supabase";
          if (pkg === "recharts" || pkg.startsWith("d3-") || pkg === "victory-vendor") return "charts";
          if (pkg === "framer-motion" || pkg.startsWith("motion-")) return "motion";
          if (pkg === "xlsx") return "xlsx";
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));