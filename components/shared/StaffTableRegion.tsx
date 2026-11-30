import type { ReactNode } from 'react';

export default function StaffTableRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="w-full min-w-0 overflow-x-auto rounded-xl border border-primary-200 bg-white [&>div]:overflow-visible focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-700"
    >
      {children}
    </div>
  );
}
