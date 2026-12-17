import { CONFIG } from 'src/global-config';

import { hasAllPermissions } from '../permissions';
import { useAuthContext } from './use-auth-context';

export function useHasPermissions(...permissions: string[]) {
  const { user } = useAuthContext();
  return CONFIG.auth.skip || hasAllPermissions(permissions, user?.permissions);
}
