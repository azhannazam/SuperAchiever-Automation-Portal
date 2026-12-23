import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one page title block used across the portal: icon, title, short description and
 * optional actions. On phones the actions drop below the title and wrap; from `sm` up
 * they sit on the right.
 */
export function PageHeader({
  title, description, icon: Icon, actions, className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {Icon && <Icon className="h-6 w-6 shrink-0 text-primary sm:h-7 sm:w-7" aria-hidden />}
          <span className="min-w-0 break-words">{title}</span>
        </h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">{actions}</div>}
    </div>
  );
}
