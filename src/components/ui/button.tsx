import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva("button-control inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 ease-fluent active:translate-y-px disabled:pointer-events-none disabled:opacity-55", {
  variants: {
    variant: {
      default: "bg-accent-600 text-white shadow-sm hover:bg-accent-700 hover:shadow-md",
      secondary: "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-100 hover:bg-brand-100",
      outline: "border border-slate-300 bg-white text-ink shadow-sm hover:border-accent-500 hover:text-accent-700",
      ghost: "text-slate-600 hover:bg-slate-100 hover:text-ink",
      danger: "bg-red-700 text-white shadow-sm hover:bg-red-800",
      accent: "bg-accent-500 text-white shadow-sm hover:bg-accent-600",
      dark: "bg-ink text-white shadow-sm hover:bg-brand-800",
    },
    size: {
      default: "",
      sm: "min-h-9 rounded-lg px-3 py-1.5 text-xs",
      lg: "min-h-12 rounded-2xl px-6 py-3 text-base",
      icon: "h-11 min-h-0 w-11 p-0",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { loading?: boolean; }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
    {loading && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}{children}
  </button>
));
Button.displayName = "Button";
