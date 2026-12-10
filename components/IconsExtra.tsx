/**
 * Segunda mitad del catálogo editorial de íconos SVG de Saldado (re-exportado por `Icons.tsx`).
 */
import type { SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };

export function svgBaseProps(size: number, props: SVGProps<SVGSVGElement>) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };
}

export function PlugIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M12 22v-5" />
      <path d="M9 8V2" />
      <path d="M15 8V2" />
      <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
    </svg>
  );
}

export function SlidersIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <line x1="4" x2="4" y1="21" y2="14" />
      <line x1="4" x2="4" y1="10" y2="3" />
      <line x1="12" x2="12" y1="21" y2="12" />
      <line x1="12" x2="12" y1="8" y2="3" />
      <line x1="20" x2="20" y1="21" y2="16" />
      <line x1="20" x2="20" y1="12" y2="3" />
      <line x1="2" x2="6" y1="14" y2="14" />
      <line x1="10" x2="14" y1="8" y2="8" />
      <line x1="18" x2="22" y1="16" y2="16" />
    </svg>
  );
}

export function SearchIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

export function XIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function EditIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function QrCodeIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <rect width="5" height="5" x="3" y="3" rx="1" />
      <rect width="5" height="5" x="16" y="3" rx="1" />
      <rect width="5" height="5" x="3" y="16" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3" />
      <path d="M21 21v.01" />
      <path d="M12 7v3a2 2 0 0 1-2 2H7" />
      <path d="M3 12h.01" />
      <path d="M12 3h.01" />
      <path d="M12 16v.01" />
      <path d="M16 12h1" />
      <path d="M21 12v.01" />
      <path d="M12 21v-1" />
    </svg>
  );
}

export function CameraIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

export function TrendingUpIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </svg>
  );
}

export function PiggyBankIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z" />
      <path d="M2 9v1c0 1.1.9 2 2 2h1" />
      <path d="M16 11h.01" />
    </svg>
  );
}

export function BellIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function LinkIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function WhatsAppIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
      <path d="M9.5 9.2c.2-.3.5-.3.7 0l.8 1.2c.1.2.1.5-.1.7l-.4.4c.4.8 1.1 1.5 1.9 1.9l.4-.4c.2-.2.5-.2.7-.1l1.2.8c.3.2.3.5 0 .7l-.5.6c-.4.4-1 .5-1.6.3-1.9-.6-3.5-2.2-4.1-4.1-.2-.6-.1-1.2.3-1.6Z" />
    </svg>
  );
}

export function HelpCircleIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...svgBaseProps(size, props)}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.1 9a2.9 2.9 0 0 1 5.6 1c0 1.9-2.7 2.1-2.7 4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

export function SaldadoCheckLogo({ size = 26, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <rect x="1" y="1" width="26" height="26" rx="6" fill="#E5B93C" />
      <path
        d="M8.5 14.3 12.2 18 19.6 10.2"
        stroke="#14120B"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SaldadoLogo({ size = 28, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="saldado-gold-grad" x1="9" y1="8" x2="27" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5DF8E" />
          <stop offset="52%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#9E7B1C" />
        </linearGradient>
      </defs>
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="9"
        fill="#14161A"
        stroke="rgba(212, 175, 55, 0.35)"
        strokeWidth="1.25"
      />
      <path d="M27.2 9.4A5.4 5.4 0 0 1 29.4 13.6" stroke="#D4AF37" strokeOpacity="0.5" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M8.8 26.6A5.4 5.4 0 0 1 6.6 22.4" stroke="#22C55E" strokeOpacity="0.55" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d="M24 11.4C24 9.5 21.7 8.4 18.1 8.4C14.1 8.4 11.6 10.3 11.6 13C11.6 16.1 14.8 17 18.4 17.8"
        stroke="url(#saldado-gold-grad)"
        strokeWidth="3.1"
        strokeLinecap="round"
      />
      <path
        d="M17.6 18.2C21.2 19 24.4 19.9 24.4 23C24.4 25.7 21.9 27.6 17.9 27.6C14.8 27.6 12.6 26.7 11.9 25.1"
        stroke="url(#saldado-gold-grad)"
        strokeWidth="3.1"
        strokeLinecap="round"
      />
      <circle cx="11.6" cy="24.8" r="2.2" fill="#22C55E" />
    </svg>
  );
}
