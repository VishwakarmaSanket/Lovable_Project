export default function BrandLogo({ size = 26 }) {
  const gradId = `lv-grad-${size}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4B73FF" />
          <stop offset="38%" stopColor="#FF66F4" />
          <stop offset="68%" stopColor="#FF0178" />
          <stop offset="100%" stopColor="#FE7B02" />
        </linearGradient>
      </defs>
      <path
        d="M9.6 5.5C12.3 5.5 14.6 7 16 9.3C17.4 7 19.7 5.5 22.4 5.5C26.3 5.5 29.2 8.5 29.2 12.6C29.2 18.8 22.5 23.6 16.9 27.1C16.35 27.44 15.65 27.44 15.1 27.1C9.5 23.6 2.8 18.8 2.8 12.6C2.8 8.5 5.7 5.5 9.6 5.5Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  )
}
