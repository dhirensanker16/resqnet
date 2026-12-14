import React from 'react'

interface ResqnetLogoProps {
  size?: number
}

export const ResqnetLogo: React.FC<ResqnetLogoProps> = ({ size = 32 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="RESQNET Logo"
  >
    <rect width="36" height="36" rx="9" fill="#0B162C" stroke="#1E3A5F" strokeWidth="1.5" />
    <path
      d="M18 5.5L28 9.75V17.4C28 23.6 23.7 28.95 18 30.5C12.3 28.95 8 23.6 8 17.4V9.75L18 5.5Z"
      fill="#0F2342"
      stroke="#06B6D4"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M11.5 18.2H14.5L16.3 13.8L19.4 22.2L21.3 18.2H24.5"
      stroke="#38BDF8"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)
