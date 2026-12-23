import { cn } from "@/lib/utils";
import { Card, CardContent } from "./card";
import { cva, type VariantProps } from "class-variance-authority";

const statCardVariants = cva(
  "relative h-full overflow-hidden rounded-2xl transition-all duration-300 hover:shadow-medium",
  {
    variants: {
      variant: {
        default: "bg-card shadow-soft",
        primary: "gradient-primary text-primary-foreground",
        success: "gradient-success text-success-foreground",
        warning: "gradient-warning text-warning-foreground",
        accent: "bg-accent text-accent-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface StatCardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof statCardVariants> {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: {
    value: number;
    isPositive: boolean;
  };
}

export function StatCard({
  className,
  variant,
  title,
  value,
  subtitle,
  icon,
  trend,
  ...props
}: StatCardProps) {
  const isColoredVariant = variant && variant !== "default";

  return (
    <Card className={cn(statCardVariants({ variant }), className)} {...props}>
      <CardContent className="p-4 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1 sm:space-y-2">
            <p className={cn(
              "text-xs font-medium sm:text-sm",
              isColoredVariant ? "opacity-90" : "text-muted-foreground"
            )}>
              {title}
            </p>
            <p className="break-words text-xl font-bold tracking-tight sm:text-3xl">{value}</p>
            {subtitle && (
              <p className={cn(
                "text-xs",
                isColoredVariant ? "opacity-75" : "text-muted-foreground"
              )}>
                {subtitle}
              </p>
            )}
            {trend && (
              <div className={cn(
                "flex items-center gap-1 text-xs font-medium",
                trend.isPositive ? "text-success" : "text-destructive",
                isColoredVariant && "opacity-90"
              )}>
                {trend.isPositive ? "↑" : "↓"} {Math.abs(trend.value)}%
              </div>
            )}
          </div>
          {icon && (
            // Two cards share a row on phones, so the icon only shows from sm up.
            <div className={cn(
              "hidden shrink-0 rounded-xl p-3 sm:block",
              isColoredVariant ? "bg-white/10" : "bg-primary/5"
            )}>
              {icon}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
