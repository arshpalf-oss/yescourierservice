import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all disabled:pointer-events-none disabled:opacity-55", {
  variants: {
    variant: {
      default: "bg-teal-600 text-white shadow-sm hover:bg-teal-700 active:translate-y-px",
      secondary: "bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-100 hover:bg-teal-100",
      outline: "border border-slate-300 bg-white text-ink shadow-sm hover:border-teal-500 hover:text-teal-700",
      ghost: "text-slate-600 hover:bg-slate-100 hover:text-ink",
      danger: "bg-red-600 text-white hover:bg-red-700",
      saffron: "bg-saffron-500 text-ink shadow-sm hover:bg-saffron-600 hover:text-white",
      dark: "bg-ink text-white hover:bg-teal-900",
    },
    size: { default: "", sm: "min-h-9 rounded-lg px-3 py-1.5 text-xs", lg: "min-h-12 rounded-2xl px-6 py-3 text-base", icon: "h-11 w-11 p-0" },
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
