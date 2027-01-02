'use client';

import React, { useEffect, useState } from 'react';

export function getCurrentYear(now?: Date): number | null {
  try {
    const year = (now ?? new Date()).getFullYear();
    return Number.isFinite(year) ? year : null;
  } catch {
    return null;
  }
}

// The server markup and the first client render are identical (an empty,
// width-reserved slot). The year is set after mount to avoid a hydration mismatch.
export function FooterYear() {
  const [year, setYear] = useState<number | null>(null);

  useEffect(() => {
    setYear(getCurrentYear());
  }, []);

  if (year === null) {
    return <span className="inline-block min-w-[4ch]" data-testid="footer-year" />;
  }
  return <span data-testid="footer-year">{year} </span>;
}
