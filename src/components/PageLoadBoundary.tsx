import { Component, type ReactNode } from "react";
import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Catches a page that failed to load (offline, or the site was updated while this tab
 * was open) and offers a reload instead of leaving a blank screen.
 */
export class PageLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Page failed to load", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-sm space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
          <WifiOff className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
          <h1 className="text-lg font-semibold">This page couldn't load</h1>
          <p className="text-sm text-muted-foreground">
            {offline
              ? "You seem to be offline. Reconnect, then reload."
              : "The portal may have just been updated. Reloading usually fixes it."}
          </p>
          <Button className="h-11 w-full gap-2" onClick={() => { sessionStorage.removeItem("sa-chunk-reload"); window.location.reload(); }}>
            <RefreshCw className="h-4 w-4" /> Reload
          </Button>
        </div>
      </div>
    );
  }
}
