// Single-setting locks for the controls: the app provides its lock state
// here, so any control given a `lock` key (lib/randomizer/settingLocks.js)
// can show its padlock and switch itself off while locked.

import { createContext, useContext } from "react";

export const SettingLocksContext = createContext({ isLocked: () => false, toggleLock: () => {} });

// [locked, toggle] for one lock key; not locked when there's no key.
export function useSettingLock(lockKey) {
  const { isLocked, toggleLock } = useContext(SettingLocksContext);
  if (!lockKey) return [false, () => {}];
  return [isLocked(lockKey), () => toggleLock(lockKey)];
}
