import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface LogoProps {
  href?: string;
  light?: boolean;
  shortName?: string;
  name?: string;
  className?: string;
  priority?: boolean;
}

export function Logo({ href = "/", light = false, name = "Yes Courier Service", className, priority = true }: LogoProps) {
  return <Link href={href} className={cn("group inline-flex shrink-0 items-center rounded-xl bg-white", light && "p-1.5 shadow-sm", className)} aria-label={`${name} home`}>
    <Image
      src="/images/ycs-logo.webp"
      alt=""
      width={491}
      height={156}
      priority={priority}
      sizes="(max-width: 640px) 180px, 220px"
      className="h-11 w-auto transition-transform duration-200 ease-fluent group-hover:scale-[1.02] sm:h-12"
    />
  </Link>;
}
