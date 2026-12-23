import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Compass, LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-muted p-4"
      style={{ paddingTop: "max(1rem, env(safe-area-inset-top))", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
    >
      <Card className="w-full max-w-md rounded-2xl">
        <CardContent className="space-y-4 p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
            <Compass className="h-7 w-7 text-primary" aria-hidden />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Error 404</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Page not found</h1>
            <p className="break-words text-sm text-muted-foreground">
              There's no page at <span className="font-mono">{location.pathname}</span>. It may have moved, or the link is mistyped.
            </p>
          </div>
          <Button asChild className="h-11 w-full gap-2">
            <Link to="/dashboard"><LayoutDashboard className="h-4 w-4" />Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default NotFound;
