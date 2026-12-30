/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

// One line that opens into its details, and stays as the user left it while
// what is inside changes.
export function FoldRow({
  className,
  startOpen = false,
  summary,
  children,
}: {
  className: string;
  startOpen?: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details className={className} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
