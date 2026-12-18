import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => <input ref={ref} className={cn("field-input", className)} {...props} />);
Input.displayName = "Input";
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => <textarea ref={ref} className={cn("field-input min-h-28 resize-y", className)} {...props} />);
Textarea.displayName = "Textarea";
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...props }, ref) => <select ref={ref} className={cn("field-input", className)} {...props} />);
Select.displayName = "Select";

export function Field({ label, htmlFor, hint, error, required, children, className }: { label: string; htmlFor: string; hint?: string; error?: string; required?: boolean; children: React.ReactNode; className?: string }) {
  return <div className={className}>
    <label htmlFor={htmlFor} className="field-label">{label}{required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}</label>
    {children}
    {hint && !error && <p id={`${htmlFor}-hint`} className="field-hint">{hint}</p>}
    {error && <p id={`${htmlFor}-error`} role="alert" className="mt-1 text-xs font-medium text-red-700">{error}</p>}
  </div>;
}
