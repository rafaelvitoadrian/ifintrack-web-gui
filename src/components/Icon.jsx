import React from "react";

const paths = {
  eye: (
    <>
      <path d="M2 12q10-16 20 0-10 16-20 0Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <path d="M3 3l18 18M9 5q7-3 13 7l-3 4M6 7l-4 5q6 10 14 7m-7-9a3 3 0 0 0 4 4" />
  ),
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h1m-1 9h1" />
    </>
  ),
  dashboard: (
    <>
      <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
      <path d="M9 21v-8h6v8" />
    </>
  ),
  akun: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="3" />
      <path d="M3 9h18M16 13h5M7 5V3h11M16 15h1" />
    </>
  ),
  transaksi: <path d="M7 3v17m-4-4 4 4 4-4M17 21V4m-4 4 4-4 4 4" />,
  anggaran: (
    <>
      <path d="M11 4a8.5 8.5 0 1 0 9 9h-9Z" />
      <path d="M15 3a8 8 0 0 1 6 6h-6Z" />
    </>
  ),
  report: <path d="M4 20h16M6 16v-4m6 4V8m6 8V4M4 8l6-4 5 1 5-3" />,
  kategori: (
    <>
      <path d="M3 3h8l10 10-8 8L3 11Z" />
      <circle cx="7" cy="7" r="1" />
    </>
  ),
  dailyschedule: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 11h18m-13 4h2m4 0h2" />
    </>
  ),
  pengaturan: (
    <>
      <path d="m9 4 1-2h4l1 2 3 2 3 1v4l-2 1-1 4v3l-4 2-2-2-4-1-2 1-3-3 1-2-1-4-2-2 2-3h3Z" />
      <circle cx="12" cy="11" r="3" />
    </>
  ),
  ai: (
    <path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4ZM20 2v4m-2-2h4" />
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="m16 16 5 5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  previous: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  down: <path d="m7 10 5 5 5-5" />,
  minus: <path d="M5 12h14" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  logout: <path d="M10 3H4v18h6M9 12h12m-5-5 5 5-5 5" />,
  refresh: <path d="M20 10a8 8 0 1 0-2 8M20 3v7h-7" />,
  up: <path d="M12 20V4m-6 6 6-6 6 6" />,
  expense: <path d="M12 4v16m-6-6 6 6 6-6" />,
  insight: (
    <>
      <path d="M9 18h6m-5 3h4M8 14a6 6 0 1 1 8 0l-1 2H9Z" />
    </>
  ),
  shield: (
    <>
      <path d="m12 2 8 3v6c0 5-8 11-8 11S4 16 4 11V5Z" />
      <path d="m8 11 3 3 5-5" />
    </>
  ),
  fileupload: <path d="M14 2H5v20h14V7Zm0 0v6h5M12 18v-7m-3 3 3-3 3 3" />,
  integrasi: <path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4" />,
  audit: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 3" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21v-3a7 7 0 0 1 14 0v3m1-17a4 4 0 0 1 0 8m2 3c3 1 3 3 3 6" />
    </>
  ),
  apidocs: <path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18" />,
  userroles: (
    <>
      <path d="m12 2 8 3v6c0 5-8 11-8 11S4 16 4 11V5Z" />
      <path d="m8 11 3 3 5-5" />
    </>
  ),
};
export function Icon({ name, size = 20, ...props }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name] || paths.akun}
    </svg>
  );
}
export function BrandMark() {
  return (
    <svg
      className="fin-brand-mark"
      width="36"
      height="38"
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="31" cy="17" r="10" fill="var(--brand-gold)" />
      <path
        d="M12 78C-1 47 19 31 40 36C43 54 30 72 12 78Z"
        fill="var(--logo-primary)"
      />
      <path
        d="M44 58C41 23 62 6 84 5C95 32 66 40 44 58Z"
        fill="var(--logo-secondary)"
      />
      <path
        d="M13 83C34 72 43 57 64 49C78 77 58 96 27 94C22 93 17 89 13 83Z"
        fill="var(--logo-primary)"
      />
      <path
        d="M70 70C80 58 81 48 80 37M72 43L80 37L89 41"
        stroke="var(--brand-gold)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="fin-brand">
      <BrandMark />
      <span>
        IFINTRACK<small>Catat · Kelola · Wujudkan</small>
      </span>
    </div>
  );
}
