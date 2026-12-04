import { useSyncExternalStore } from 'react';
import { onUserIdleChange, userIdleSnapshot } from '@/lib/userIdle';

/** True while nobody has touched this tab for 10 minutes (lib/userIdle). */
export const useUserIdle = (): boolean => useSyncExternalStore(onUserIdleChange, userIdleSnapshot);
