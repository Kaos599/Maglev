import React, { Activity, useState, type ReactNode } from 'react';
import { useIsFocused } from 'expo-router';

/**
 * For a tab that is built before it is opened (PrepareTabs) and stays live afterwards. Until the first time it is in
 * front, React keeps the screen hidden and runs none of its effects, so its first-open work and entrance animation
 * happen when a person opens it. After that it is never hidden again, unlike a tab with `activityEnabled`.
 */
export function UntilOpened({ children }: { children: ReactNode }) {
  const focused = useIsFocused();
  const [opened, setOpened] = useState(focused);
  if (focused && !opened) setOpened(true);
  return <Activity mode={opened || focused ? 'visible' : 'hidden'}>{children}</Activity>;
}
