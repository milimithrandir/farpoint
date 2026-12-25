import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="4 9 56 48" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M8 47 26 17l13 22 6-10 11 18H8Z"
        stroke="currentColor"
        fill="none"
        strokeLinejoin="round"
        strokeWidth="5"
      />
      <circle cx="45" cy="17" r="5" fill="currentColor" />
    </svg>
  );
}
